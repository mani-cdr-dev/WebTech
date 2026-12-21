import { getSupabaseClient, getSupabaseConfig } from './supabase.js';
import {
  clearGuestState,
  clearThemePrefDirty,
  clearXpSpendDirty,
  hasMeaningfulProgress,
  isThemePrefDirty,
  isXpSpendDirty,
  loadGuestState,
  loadState,
  mergeStates,
  migrateState,
  readThemePref,
  registerSyncHandler,
  replaceStateFromCloud,
  setActiveUserId,
  writeThemePref
} from './state.js';

let syncTimer = null;
let activeSyncUserId = null;
let pendingState = null;
let isDirty = false;
let hydratedOk = false;
let lastSyncedSnapshot = null;
let unregisterSync = null;
let lifecycleBound = false;
let flushChain = Promise.resolve({ ok: true });

let syncStatus = {
  state: 'idle', // 'idle' | 'syncing' | 'synced' | 'error'
  error: null,
  lastSyncedAt: null
};
const statusListeners = new Set();

function emitSyncStatus(patch) {
  syncStatus = { ...syncStatus, ...patch };
  const snap = { ...syncStatus };
  for (const fn of statusListeners) fn(snap);
}

export function getSyncStatus() {
  return { ...syncStatus };
}

export function onSyncStatusChange(fn) {
  statusListeners.add(fn);
  fn({ ...syncStatus });
  return () => statusListeners.delete(fn);
}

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

export async function pushCloudProgress(userId, state, { keepalive = false } = {}) {
  const supabase = getSupabaseClient();
  if (!supabase || !userId) return { ok: false, error: null };
  const payload = stateToDbRow(userId, state);

  // Use keepalive fetch during pagehide/tab close so navigation never aborts the DB write
  if (keepalive && typeof fetch === 'function') {
    try {
      const { url, anonKey } = getSupabaseConfig();
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (url && anonKey && token) {
        const res = await fetch(`${url}/rest/v1/student_progress?on_conflict=user_id`, {
          method: 'POST',
          keepalive: true,
          headers: {
            'Content-Type': 'application/json',
            apikey: anonKey,
            Authorization: `Bearer ${token}`,
            Prefer: 'resolution=merge-duplicates,return=minimal'
          },
          body: JSON.stringify(payload)
        });
        if (res.ok) return { ok: true, error: null };
      }
    } catch {
      // Fall back to standard Supabase upsert below
    }
  }

  const { error } = await supabase
    .from('student_progress')
    .upsert(payload, { onConflict: 'user_id' });
  if (error) return { ok: false, error };
  return { ok: true, error: null };
}

export function flushPendingCloudSync({ keepalive = false, forceFromLocal = false } = {}) {
  if (syncTimer) {
    clearTimeout(syncTimer);
    syncTimer = null;
  }

  flushChain = flushChain.then(async () => {
    const uid = activeSyncUserId;
    if (!uid) return { ok: true };

    if (!hydratedOk) {
      // Initial cloud read failed earlier; try re-hydrating before any write so we never overwrite cloud progress
      const retry = await hydrateAndStartCloudSync(uid);
      if (!retry.ok) return { ok: false, error: retry.error || new Error('Cloud hydration failed.') };
    }

    let stateToFlush = pendingState;
    if (!stateToFlush && (isDirty || forceFromLocal)) {
      const current = loadState();
      if (isDirty || JSON.stringify(current) !== lastSyncedSnapshot) {
        stateToFlush = current;
      }
    }
    if (!stateToFlush) return { ok: true };

    const targetSnapshot = JSON.stringify(migrateState(stateToFlush));
    if (!isDirty && targetSnapshot === lastSyncedSnapshot) {
      pendingState = null;
      return { ok: true };
    }

    pendingState = null;
    emitSyncStatus({ state: 'syncing', error: null });
    const res = await pushCloudProgress(uid, stateToFlush, { keepalive });
    if (res.ok) {
      lastSyncedSnapshot = targetSnapshot;
      if (!pendingState) {
        isDirty = false;
        clearThemePrefDirty();
        clearXpSpendDirty(uid);
      }
      emitSyncStatus({ state: 'synced', error: null, lastSyncedAt: new Date().toISOString() });
      return { ok: true };
    }

    // Preserve unsaved state so next flush/retry pushes it
    if (!pendingState) pendingState = stateToFlush;
    isDirty = true;
    const msg = res.error?.message || 'Failed to save progress to Supabase.';
    console.error('[webTcinema] Cloud progress save failed:', res.error);
    emitSyncStatus({ state: 'error', error: msg });
    return { ok: false, error: res.error };
  });

  return flushChain;
}

function bindLifecycleFlush() {
  if (lifecycleBound || typeof window === 'undefined') return;
  lifecycleBound = true;
  window.addEventListener('pagehide', () => {
    void flushPendingCloudSync({ keepalive: true });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      void flushPendingCloudSync({ keepalive: true });
    }
  });
}

export function startCloudSync(userId, { preserveStatus = false } = {}) {
  stopCloudSync({ preserveStatus });
  if (!userId) return;
  activeSyncUserId = userId;
  bindLifecycleFlush();
  unregisterSync = registerSyncHandler((nextState, opts = {}) => {
    pendingState = nextState;
    isDirty = true;
    emitSyncStatus({ state: 'syncing', error: null });
    if (syncTimer) clearTimeout(syncTimer);
    if (opts.immediate) {
      syncTimer = null;
      void flushPendingCloudSync({ keepalive: true });
      return;
    }
    syncTimer = setTimeout(() => {
      void flushPendingCloudSync();
    }, 150);
  });
}

export function stopCloudSync({ preserveStatus = false } = {}) {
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
  isDirty = false;
  hydratedOk = false;
  lastSyncedSnapshot = null;
  if (!preserveStatus) {
    emitSyncStatus({ state: 'idle', error: null, lastSyncedAt: null });
  }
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

  emitSyncStatus({ state: 'syncing', error: null });
  const { data: remoteState, error } = await fetchCloudProgress(userId);
  if (error) {
    if (hasMeaningfulProgress(combinedLocal)) replaceStateFromCloud(combinedLocal);
    console.error('[webTcinema] Failed to load cloud progress:', error);
    // Register sync handler so changes stay dirty & retry hydration before writing
    startCloudSync(userId, { preserveStatus: true });
    hydratedOk = false;
    emitSyncStatus({ state: 'error', error: error.message || 'Could not load cloud progress.' });
    return { ok: false, error, changed: JSON.stringify(loadState()) !== prevSnapshot };
  }

  hydratedOk = true;
  const hadDirtyXp = isXpSpendDirty(userId);
  const remoteSnapshot = remoteState ? JSON.stringify(remoteState) : null;
  const baseFinal = remoteState
    ? (hasMeaningfulProgress(combinedLocal) || hadDirtyXp ? mergeStates(combinedLocal, remoteState) : { ...remoteState })
    : { ...combinedLocal };
  const finalState = migrateState(baseFinal);
  if (hadDirtyXp && remoteState) {
    const localSpent = Number(combinedLocal.stats?.hintXpSpent) || 0;
    const remoteSpent = Number(remoteState.stats?.hintXpSpent) || 0;
    if (localSpent >= remoteSpent) {
      finalState.xp = combinedLocal.xp;
    }
  }

  if (isThemePrefDirty()) {
    const localPref = readThemePref();
    if (localPref) finalState.theme = localPref;
  } else if (remoteState?.theme) {
    writeThemePref(finalState.theme, { dirty: false });
  }

  replaceStateFromCloud(finalState);
  if (hasMeaningfulProgress(guestState)) {
    clearGuestState();
  }

  const finalSnapshot = JSON.stringify(finalState);
  if (!remoteState || finalSnapshot !== remoteSnapshot) {
    const pushRes = await pushCloudProgress(userId, finalState);
    if (!pushRes.ok) {
      console.error('[webTcinema] Initial cloud sync failed:', pushRes.error);
      startCloudSync(userId, { preserveStatus: true });
      hydratedOk = true;
      isDirty = true;
      pendingState = finalState;
      emitSyncStatus({ state: 'error', error: pushRes.error?.message || 'Could not save progress to Supabase.' });
      return {
        ok: false,
        error: pushRes.error,
        state: finalState,
        changed: finalSnapshot !== prevSnapshot
      };
    }
    clearThemePrefDirty();
    clearXpSpendDirty(userId);
  } else {
    clearThemePrefDirty();
    clearXpSpendDirty(userId);
  }

  startCloudSync(userId);
  lastSyncedSnapshot = finalSnapshot;
  isDirty = false;
  emitSyncStatus({ state: 'synced', error: null, lastSyncedAt: new Date().toISOString() });

  return {
    ok: true,
    state: finalState,
    changed: finalSnapshot !== prevSnapshot
  };
}
