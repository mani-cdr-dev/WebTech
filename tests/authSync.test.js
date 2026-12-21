import { beforeEach, describe, expect, it } from 'vitest';
import {
  awardXP,
  clearUserLocalCache,
  defaultState,
  loadState,
  mergeStates,
  recordJsSolve,
  recordSceneCompletion,
  resetAllProgress,
  saveState,
  setActiveUserId,
  spendHintXP,
  toggleTheme
} from '../src/lib/state.js';
import {
  dbRowToState,
  flushPendingCloudSync,
  getSyncStatus,
  hydrateAndStartCloudSync,
  stateToDbRow,
  stopCloudSync
} from '../src/lib/progressSync.js';
import {
  getAuthState,
  initAuth,
  resetAuthForTests,
  selectUserRole,
  signOut,
  verifyWithStudentId
} from '../src/lib/auth.js';
import { setSupabaseClientForTests } from '../src/lib/supabase.js';

function createMockSupabase({
  session = null,
  rpcHandler = async () => ({ data: { verified: false, reason: 'student_id_required' }, error: null }),
  progressRow = null
} = {}) {
  let currentSession = session;
  let storedProgress = progressRow;
  const authListeners = new Set();

  return {
    auth: {
      async getSession() {
        return { data: { session: currentSession }, error: null };
      },
      onAuthStateChange(cb) {
        authListeners.add(cb);
        return { data: { subscription: { unsubscribe: () => authListeners.delete(cb) } } };
      },
      async signOut() {
        currentSession = null;
        return { error: null };
      }
    },
    async rpc(fnName, args) {
      return rpcHandler(fnName, args);
    },
    from(table) {
      if (table !== 'student_progress') throw new Error(`Unexpected table: ${table}`);
      return {
        select() {
          return {
            eq() {
              return {
                async maybeSingle() {
                  return { data: storedProgress, error: null };
                }
              };
            }
          };
        },
        async upsert(payload) {
          storedProgress = { ...payload };
          return { error: null };
        }
      };
    },
    getStoredProgress() {
      return storedProgress;
    }
  };
}

describe('Supabase Sync & User-Scoped State', () => {
  beforeEach(() => {
    localStorage.clear();
    stopCloudSync();
    clearUserLocalCache();
    resetAuthForTests();
    setSupabaseClientForTests(undefined);
  });

  it('isolates localStorage per active user ID and clears on sign-out', () => {
    const s1 = defaultState();
    s1.xp = 120;
    setActiveUserId('user-1');
    saveState(s1);

    setActiveUserId('user-2');
    expect(loadState().xp).toBe(0);

    setActiveUserId('user-1');
    expect(loadState().xp).toBe(120);

    clearUserLocalCache('user-1');
    setActiveUserId('user-1');
    expect(loadState().xp).toBe(0);
  });

  it('merges local and remote progress without losing badges, stars, or solvedIds', () => {
    const local = defaultState();
    local.xp = 90;
    local.streak = 2;
    local.lastActiveDate = '2026-12-20';
    local.badges = ['first-take', 'tag-titan'];
    local.modules.html.stars = { 0: 3, 1: 1 };
    local.modules.jsScope.solvedIds = ['sc-1', 'sc-2'];

    const remote = defaultState();
    remote.xp = 150;
    remote.streak = 4;
    remote.lastActiveDate = '2026-12-21';
    remote.badges = ['first-take', 'style-star'];
    remote.modules.html.stars = { 0: 2, 1: 3, 2: 2 };
    remote.modules.jsScope.solvedIds = ['sc-2', 'sc-3'];

    const merged = mergeStates(local, remote);
    expect(merged.xp).toBe(150);
    expect(merged.streak).toBe(4);
    expect(merged.lastActiveDate).toBe('2026-12-21');
    expect(merged.badges).toEqual(['first-take', 'tag-titan', 'style-star']);
    expect(merged.modules.html.stars).toEqual({ 0: 3, 1: 3, 2: 2 });
    expect(merged.modules.jsScope.solvedIds).toEqual(['sc-1', 'sc-2', 'sc-3']);
    expect(merged.stats.scopeSolved).toBe(3);
  });

  it('maps between state.js schema and student_progress DB row', () => {
    const state = defaultState();
    state.xp = 310;
    state.theme = 'light';
    state.badges = ['premiere'];
    const row = stateToDbRow('uid-123', state);
    expect(row.user_id).toBe('uid-123');
    expect(row.xp).toBe(310);
    expect(row.theme).toBe('light');

    const roundTrip = dbRowToState(row);
    expect(roundTrip.xp).toBe(310);
    expect(roundTrip.theme).toBe('light');
    expect(roundTrip.badges).toEqual(['premiere']);
  });

  it('hydrates cloud progress and merges unauthenticated guest progress on login', async () => {
    const guest = defaultState();
    guest.xp = 45;
    guest.badges = ['first-take'];
    saveState(guest);

    const mock = createMockSupabase({
      progressRow: stateToDbRow('uid-abc', {
        ...defaultState(),
        xp: 100,
        badges: ['tag-titan']
      })
    });
    setSupabaseClientForTests(mock);

    const res = await hydrateAndStartCloudSync('uid-abc');
    expect(res.ok).toBe(true);
    expect(loadState().xp).toBe(100);
    expect(loadState().badges).toEqual(['first-take', 'tag-titan']);
    expect(mock.getStoredProgress().badges).toEqual(['first-take', 'tag-titan']);
  });

  it('verifies student via Student ID RPC and clears session on signOut', async () => {
    const mock = createMockSupabase({
      session: { user: { id: 'uid-99', email: 'student@gmail.com' } },
      rpcHandler: async (_fn, args) => {
        if (!args.p_student_id) {
          return { data: { verified: false, reason: 'student_id_required' }, error: null };
        }
        if (args.p_student_id === 'N210006') {
          return {
            data: {
              verified: true,
              profile: { id: 'uid-99', student_id: 'N210006', full_name: 'Farhana Begum', is_verified: true }
            },
            error: null
          };
        }
        return { data: { verified: false, reason: 'not_found' }, error: null };
      }
    });
    setSupabaseClientForTests(mock);

    const initial = await initAuth();
    expect(initial.verified).toBe(false);
    expect(initial.reason).toBe('student_id_required');

    const bad = await verifyWithStudentId('UNKNOWN');
    expect(bad.verified).toBe(false);
    expect(bad.error).toContain('not found');

    const ok = await verifyWithStudentId('N210006');
    expect(ok.verified).toBe(true);
    expect(ok.profile.student_id).toBe('N210006');

    await signOut();
    expect(getAuthState().verified).toBe(false);
    expect(getAuthState().user).toBeNull();
    resetAllProgress();
  });

  it('persists earned XP across sign-out and sign-in on a fresh device', async () => {
    let dbRow = null;
    const sessionUser = { id: 'uid-n230308', email: 'n230308@rguktn.ac.in' };
    let activeSession = { user: sessionUser };

    const mock = {
      auth: {
        async getSession() {
          return { data: { session: activeSession }, error: null };
        },
        onAuthStateChange() {
          return { data: { subscription: { unsubscribe() {} } } };
        },
        async signOut() {
          activeSession = null;
          return { error: null };
        }
      },
      async rpc() {
        return {
          data: {
            verified: true,
            profile: { id: 'uid-n230308', student_id: 'N230308', is_verified: true }
          },
          error: null
        };
      },
      from() {
        return {
          select() {
            return {
              eq() {
                return {
                  async maybeSingle() {
                    return { data: dbRow, error: null };
                  }
                };
              }
            };
          },
          async upsert(payload) {
            dbRow = { ...payload };
            return { error: null };
          }
        };
      }
    };

    setSupabaseClientForTests(mock);
    await initAuth();

    // Student earns XP, finishes a scene, and solves a JS challenge
    awardXP({ firstTake: true });
    recordSceneCompletion('html', 0, 1, 3);
    recordJsSolve('jsScope', 'scope-01');

    // Sign out (flushes pending sync and clears localStorage)
    await signOut();
    expect(dbRow).not.toBeNull();
    expect(dbRow.xp).toBe(20);
    expect(dbRow.modules.html.stars['0']).toBe(3);
    expect(dbRow.modules.jsScope.solvedIds).toContain('scope-01');

    // Simulate signing in on a brand-new device (empty localStorage)
    localStorage.clear();
    resetAuthForTests();
    activeSession = { user: sessionUser };

    const reauth = await initAuth();
    expect(reauth.verified).toBe(true);
    const restored = loadState();
    expect(restored.xp).toBe(20);
    expect(restored.modules.html.stars['0']).toBe(3);
    expect(restored.modules.jsScope.solvedIds).toContain('scope-01');
  });

  it('retains dirty progress and retries when an upsert temporarily fails', async () => {
    let failWrites = true;
    let dbRow = null;
    const mock = createMockSupabase({
      session: { user: { id: 'uid-retry', email: 'n230308@rguktn.ac.in' } },
      rpcHandler: async () => ({
        data: { verified: true, profile: { id: 'uid-retry', student_id: 'N230308', is_verified: true } },
        error: null
      })
    });
    mock.from = () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: dbRow, error: null }) }) }),
      upsert: async (payload) => {
        if (failWrites) return { error: { message: 'network blip' } };
        dbRow = { ...payload };
        return { error: null };
      }
    });

    setSupabaseClientForTests(mock);
    await initAuth();

    awardXP({ firstTake: true });
    const firstFlush = await flushPendingCloudSync();
    expect(firstFlush.ok).toBe(false);
    expect(getSyncStatus().state).toBe('error');

    // Network recovers and retry flushes the preserved XP without loss
    failWrites = false;
    const retryFlush = await flushPendingCloudSync();
    expect(retryFlush.ok).toBe(true);
    expect(getSyncStatus().state).toBe('synced');
    expect(dbRow.xp).toBe(20);
  });

  it('keeps Light theme even when remote DB row still has dark theme and user has 0 XP', async () => {
    const staleRemote = stateToDbRow('uid-theme', { ...defaultState(), theme: 'dark', xp: 0 });
    const mock = createMockSupabase({
      session: { user: { id: 'uid-theme', email: 'n230308@rguktn.ac.in' } },
      rpcHandler: async () => ({
        data: { verified: true, profile: { id: 'uid-theme', student_id: 'N230308', is_verified: true } },
        error: null
      }),
      progressRow: staleRemote
    });
    setSupabaseClientForTests(mock);

    // User clicks Light mode before/during sync and refreshes before remote updates
    setActiveUserId('uid-theme');
    expect(toggleTheme()).toBe('light');

    await hydrateAndStartCloudSync('uid-theme');
    expect(loadState().theme).toBe('light');
    expect(mock.getStoredProgress().theme).toBe('light');
  });

  it('persists first-time role selection and restricts Faculty role to authorized emails', async () => {
    let assignedRole = null;
    const userEmail = 'vasuch9959@rguktn.ac.in';
    const mock = createMockSupabase({
      session: { user: { id: 'uid-vasu', email: userEmail } },
      rpcHandler: async (fn, args) => {
        if (fn === 'get_my_access_state') {
          if (!assignedRole) {
            return { data: { authenticated: true, assigned: false, role: null, verified: false }, error: null };
          }
          return {
            data: {
              authenticated: true,
              assigned: true,
              role: assignedRole,
              verified: true,
              faculty: { email: userEmail, full_name: 'Vasu', role: assignedRole }
            },
            error: null
          };
        }
        if (fn === 'select_user_role') {
          if (args.p_role === 'faculty') {
            if (userEmail !== 'vasuch9959@rguktn.ac.in') {
              return { data: { ok: false, reason: 'not_authorized_faculty' }, error: null };
            }
            assignedRole = 'admin';
            return { data: { ok: true, role: 'admin', verified: true }, error: null };
          }
        }
        return { data: null, error: null };
      }
    });

    setSupabaseClientForTests(mock);
    const first = await initAuth();
    expect(first.assigned).toBe(false);
    expect(first.role).toBeNull();

    const afterSelect = await selectUserRole('faculty');
    expect(afterSelect.assigned).toBe(true);
    expect(afterSelect.role).toBe('admin');
    expect(afterSelect.verified).toBe(true);

    // Re-initialize on reload -> remembers role without prompting again
    resetAuthForTests();
    const onReload = await initAuth();
    expect(onReload.assigned).toBe(true);
    expect(onReload.role).toBe('admin');
  });

  it('auto-provisions vasuch9959@rguktn.ac.in directly to Faculty/Admin without student access or fallback to student verification', async () => {
    const adminMock = createMockSupabase({
      session: { user: { id: 'uid-vasu-direct', email: 'vasuch9959@rguktn.ac.in' } },
      rpcHandler: async (fn) => {
        if (fn === 'get_my_access_state') {
          return {
            data: {
              authenticated: true,
              assigned: true,
              role: 'admin',
              verified: true,
              faculty: { email: 'vasuch9959@rguktn.ac.in', full_name: 'Vasu', role: 'admin' }
            },
            error: null
          };
        }
        return { data: null, error: null };
      }
    });

    setSupabaseClientForTests(adminMock);
    const directState = await initAuth();
    expect(directState.assigned).toBe(true);
    expect(directState.role).toBe('admin');
    expect(directState.verified).toBe(true);
    expect(directState.profile).toBeNull();

    // If database RPC has not been updated yet, admin email must NOT fall back to student verification
    resetAuthForTests();
    const unmigratedMock = createMockSupabase({
      session: { user: { id: 'uid-vasu-direct', email: 'vasuch9959@rguktn.ac.in' } },
      rpcHandler: async () => ({
        data: null,
        error: { message: 'Could not find the function public.get_my_access_state' }
      })
    });
    setSupabaseClientForTests(unmigratedMock);
    const guarded = await initAuth();
    expect(guarded.role).toBe('none');
    expect(guarded.verified).toBe(false);
    expect(guarded.reason).toBe('schema_update_required');
  });

  it('deducts XP on spendHintXP, syncs immediately to DB, and prevents stale cloud XP from reverting the deduction', async () => {
    const initialCloud = stateToDbRow('uid-hint', { ...defaultState(), xp: 270 });
    const mock = createMockSupabase({
      session: { user: { id: 'uid-hint', email: 'n230308@rguktn.ac.in' } },
      rpcHandler: async () => ({
        data: { verified: true, profile: { id: 'uid-hint', student_id: 'N230308', is_verified: true } },
        error: null
      }),
      progressRow: initialCloud
    });
    setSupabaseClientForTests(mock);

    await hydrateAndStartCloudSync('uid-hint');
    expect(loadState().xp).toBe(270);

    // Spend 5 XP for Director's Note -> drops locally and flushes to DB immediately
    const spent = spendHintXP(5);
    expect(spent.ok).toBe(true);
    expect(spent.state.xp).toBe(265);
    expect(spent.state.stats.hintXpSpent).toBe(5);
    await flushPendingCloudSync();
    expect(mock.getStoredProgress().xp).toBe(265);

    // Merging local spent state against stale remote 270 XP keeps 265 XP (does not revert!)
    const staleRemote = dbRowToState(initialCloud);
    const merged = mergeStates(loadState(), staleRemote);
    expect(merged.xp).toBe(265);
    expect(merged.stats.hintXpSpent).toBe(5);

    // And stale local tab (270) merging with updated DB (265, hintXpSpent: 5) picks 265
    const syncedFromOtherDevice = mergeStates({ ...defaultState(), xp: 270 }, dbRowToState(mock.getStoredProgress()));
    expect(syncedFromOtherDevice.xp).toBe(265);
  });
});
