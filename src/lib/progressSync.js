import { getSupabaseClient } from './supabase.js';
import {
  clearGuestState,
  hasMeaningfulProgress,
  loadGuestState,
  loadState,
  mergeStates,
  migrateState,
  registerSyncHandler,
  replaceStateFromCloud,
  setActiveUserId
} from './state.js';

let syncTimer = null;
let activeSyncUserId = null;
let pendingState = null;
let unregisterSync = null;
let lifecycleBound = false;

export function dbRowToState(row) {
  if (!row || typeof row !== 'object') return null;
  return migrateState({
    version: row.version ?? 1,
    xp: row.xp ?? 0,
    streak: row.streak ?? 0,
    lastActiveDate: row.last_active_date ?? null,
    soundEnabled: Boolean(row.sound_enabled),
    theme: row.theme === 'light' ? 'light' : 'dark',
    badges: Array.isArray(row.badges) ? row.badges : [],
    stats: row.stats || {},
    modules: row.modules || {}
  });
}

export function stateToDbRow(userId, rawState) {
  const s = migrateState(rawState);
  return {
    user_id: userId,
    version: s.version,
    xp: s.xp,
    streak: s.streak,
    last_active_date: s.lastActiveDate,
    sound_enabled: s.soundEnabled,
    theme: s.theme,
    badges: s.badges,
    stats: s.stats,
    modules: s.modules,
    client_updated_at: new Date().toISOString()
  };
}

export async function fetchCloudProgress(userId) {
  const supabase = getSupabaseClient();
  if (!supabase || !userId) return { data: null, error: null };
  const { data, error } = await supabase
    .from('student_progress')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) return { data: null, error };
  return { data: dbRowToState(data), error: null };
}

export async function pushCloudProgress(userId, state) {
  const supabase = getSupabaseClient();
  if (!supabase || !userId) return { ok: false, error: null };
  const payload = stateToDbRow(userId, state);
  const { error } = await supabase
    .from('student_progress')
    .upsert(payload, { onConflict: 'user_id' });
  if (error) return { ok: false, error };
  return { ok: true, error: null };
}

export async function flushPendingCloudSync() {
  if (syncTimer) {
    clearTimeout(syncTimer);
    syncTimer = null;
  }
  if (!activeSyncUserId || !pendingState) return { ok: true };
  const stateToFlush = pendingState;
  pendingState = null;
  return pushCloudProgress(activeSyncUserId, stateToFlush);
}

function bindLifecycleFlush() {
  if (lifecycleBound || typeof window === 'undefined') return;
  lifecycleBound = true;
  window.addEventListener('pagehide', () => {
    void flushPendingCloudSync();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      void flushPendingCloudSync();
    }
  });
}

export function startCloudSync(userId) {
  stopCloudSync();
  if (!userId) return;
  activeSyncUserId = userId;
  bindLifecycleFlush();
  unregisterSync = registerSyncHandler((nextState) => {
    pendingState = nextState;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      void flushPendingCloudSync();
    }, 550);
  });
}

export function stopCloudSync() {
  if (syncTimer) {
    clearTimeout(syncTimer);
    syncTimer = null;
  }
  if (unregisterSync) {
    unregisterSync();
    unregisterSync = null;
  }
  activeSyncUserId = null;
  pendingState = null;
}

/**
 * Switches localStorage scope to `userId`, merges local/guest progress with Supabase,
 * and starts automatic cloud sync.
 */
export async function hydrateAndStartCloudSync(userId) {
  if (!userId) return { ok: false, changed: false };
  const prevSnapshot = JSON.stringify(loadState());

  setActiveUserId(userId);
  const localScoped = loadState();
  const guestState = loadGuestState();
  const combinedLocal = hasMeaningfulProgress(guestState)
    ? mergeStates(guestState, localScoped)
    : localScoped;

  const { data: remoteState, error } = await fetchCloudProgress(userId);
  if (error) {
    // Still enable sync so future progress retries cleanly
    if (hasMeaningfulProgress(combinedLocal)) replaceStateFromCloud(combinedLocal);
    startCloudSync(userId);
    return { ok: false, error, changed: JSON.stringify(loadState()) !== prevSnapshot };
  }

  const finalState = remoteState
    ? (hasMeaningfulProgress(combinedLocal) ? mergeStates(combinedLocal, remoteState) : remoteState)
    : combinedLocal;

  replaceStateFromCloud(finalState);
  if (hasMeaningfulProgress(guestState)) {
    clearGuestState();
  }

  if (!remoteState || JSON.stringify(finalState) !== JSON.stringify(remoteState)) {
    await pushCloudProgress(userId, finalState);
  }

  startCloudSync(userId);
  return {
    ok: true,
    state: finalState,
    changed: JSON.stringify(finalState) !== prevSnapshot
  };
}
