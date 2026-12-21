import { getSupabaseClient, isSupabaseConfigured } from './supabase.js';
import { flushPendingCloudSync, hydrateAndStartCloudSync, stopCloudSync } from './progressSync.js';
import { clearUserLocalCache } from './state.js';
import { startStudentTelemetry, stopStudentTelemetry } from './telemetry.js';

export const RETURN_TO_STORAGE_KEY = 'webtcinema.authReturnTo';
const ADMIN_FACULTY_EMAIL = 'vasuch9959@rguktn.ac.in';

let currentPageId = 'index';

let authState = {
  configured: isSupabaseConfigured(),
  loading: isSupabaseConfigured(),
  session: null,
  user: null,
  role: null,
  assigned: false,
  profile: null,
  faculty: null,
  rosterStudentId: null,
  verified: false,
  reason: null,
  error: null,
  hydratedChanged: false
};

const listeners = new Set();
let initPromise = null;
let authSubscription = null;
let verificationLock = Promise.resolve();

function enqueueVerification(task) {
  const next = verificationLock.then(task, task);
  verificationLock = next.catch(() => {});
  return next;
}

function notify() {
  const snapshot = { ...authState };
  for (const fn of listeners) fn(snapshot);
}

export function getAuthState() {
  return { ...authState };
}

export function onAuthChange(fn) {
  listeners.add(fn);
  fn({ ...authState });
  return () => listeners.delete(fn);
}

export function mapVerificationReason(reason) {
  switch (reason) {
    case 'student_id_required':
      return '';
    case 'not_found':
      return 'Student ID not found in the active class roster. Check your Roll Number or contact faculty.';
    case 'already_claimed':
      return 'This Student ID is already linked to another Google account. Contact faculty if this is an error.';
    case 'email_mismatch':
      return 'This Student ID is registered to a specific institutional email. Please sign in with that Google account.';
    case 'not_authenticated':
      return 'Please sign in with Google first.';
    case 'not_authorized_faculty':
      return 'Your Google account is not authorized as Faculty. Sign in with an authorized faculty email or choose Student.';
    case 'faculty_revoked':
      return 'Your account no longer has access to the Faculty Dashboard.';
    case 'faculty_account_only':
      return 'This account is registered as Faculty and uses the Faculty Dashboard directly.';
    default:
      return reason ? `Verification could not be completed (${reason}).` : '';
  }
}

async function verifyStudentAndHydrate(supabase, session, studentId = null, rosterStudentId = null) {
  const { data, error } = await supabase.rpc('verify_student_account', {
    p_student_id: studentId ? String(studentId).trim() : null
  });

  if (error) {
    stopCloudSync();
    stopStudentTelemetry();
    authState = {
      configured: true,
      loading: false,
      session,
      user: session.user,
      role: 'student',
      assigned: true,
      profile: null,
      faculty: null,
      rosterStudentId: null,
      verified: false,
      reason: 'rpc_error',
      error: `Backend verification error: ${error.message}. Ensure supabase/schema.sql has been executed.`,
      hydratedChanged: false
    };
    notify();
    return getAuthState();
  }

  const verified = Boolean(data?.verified);
  const profile = data?.profile || null;
  const reason = data?.reason || null;

  if (verified) {
    const syncRes = await hydrateAndStartCloudSync(session.user.id);
    let resolvedRosterId = rosterStudentId;
    if (!resolvedRosterId) {
      try {
        const { data: rid } = await supabase.rpc('my_roster_student_id');
        if (rid) resolvedRosterId = rid;
      } catch {
        // Optional in test mocks
      }
    }
    try {
      await supabase.rpc('record_student_login');
    } catch {
      // Optional in test mocks
    }
    startStudentTelemetry({
      pageId: currentPageId,
      userId: session.user.id,
      rosterStudentId: resolvedRosterId
    });
    authState = {
      configured: true,
      loading: false,
      session,
      user: session.user,
      role: 'student',
      assigned: true,
      profile,
      faculty: null,
      rosterStudentId: resolvedRosterId,
      verified: true,
      reason: null,
      error: null,
      hydratedChanged: Boolean(syncRes.changed)
    };
    notify();
    return getAuthState();
  }

  stopCloudSync();
  stopStudentTelemetry();
  authState = {
    configured: true,
    loading: false,
    session,
    user: session.user,
    role: 'student',
    assigned: true,
    profile,
    faculty: null,
    rosterStudentId: null,
    verified: false,
    reason,
    error: mapVerificationReason(reason),
    hydratedChanged: false
  };
  notify();
  return getAuthState();
}

async function resolveVerificationForSession(session, studentId = null) {
  return enqueueVerification(async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !session?.user) {
      stopCloudSync();
      stopStudentTelemetry();
      authState = {
        configured: isSupabaseConfigured(),
        loading: false,
        session: null,
        user: null,
        role: null,
        assigned: false,
        profile: null,
        faculty: null,
        rosterStudentId: null,
        verified: false,
        reason: null,
        error: null,
        hydratedChanged: false
      };
      notify();
      return getAuthState();
    }

    if (studentId) {
      return verifyStudentAndHydrate(supabase, session, studentId);
    }

    if (
      authState.verified &&
      authState.user?.id === session.user.id &&
      authState.assigned
    ) {
      authState = { ...authState, session, user: session.user };
      notify();
      return getAuthState();
    }

    // Query persisted RBAC access state from Supabase
    let accessRes = null;
    try {
      accessRes = await supabase.rpc('get_my_access_state');
    } catch {
      accessRes = null;
    }

    // Fallback for test mocks or pre-RBAC SQL that only implement verify_student_account
    const sessionEmail = String(session.user.email || '').trim().toLowerCase();
    const isMissingAccessRpc = accessRes?.error
      && String(accessRes.error.message || '').toLowerCase().includes('get_my_access_state');

    if (!accessRes || (!accessRes.data && !accessRes.error) || (accessRes.data && !('assigned' in accessRes.data) && 'verified' in accessRes.data)) {
      if (sessionEmail === ADMIN_FACULTY_EMAIL) {
        stopCloudSync();
        stopStudentTelemetry();
        authState = {
          configured: true,
          loading: false,
          session,
          user: session.user,
          role: 'none',
          assigned: true,
          profile: null,
          faculty: null,
          rosterStudentId: null,
          verified: false,
          reason: 'schema_update_required',
          error: 'Faculty schema not activated yet. Run the latest supabase/schema.sql in Supabase SQL Editor.',
          hydratedChanged: false
        };
        notify();
        return getAuthState();
      }
      return verifyStudentAndHydrate(supabase, session, null);
    }
    if (accessRes.error) {
      if (isMissingAccessRpc) {
        if (sessionEmail === ADMIN_FACULTY_EMAIL) {
          stopCloudSync();
          stopStudentTelemetry();
          authState = {
            configured: true,
            loading: false,
            session,
            user: session.user,
            role: 'none',
            assigned: true,
            profile: null,
            faculty: null,
            rosterStudentId: null,
            verified: false,
            reason: 'schema_update_required',
            error: 'Faculty schema not activated yet. Run the latest supabase/schema.sql in Supabase SQL Editor.',
            hydratedChanged: false
          };
          notify();
          return getAuthState();
        }
        return verifyStudentAndHydrate(supabase, session, null);
      }
      stopCloudSync();
      stopStudentTelemetry();
      authState = {
        configured: true,
        loading: false,
        session,
        user: session.user,
        role: 'none',
        assigned: false,
        profile: null,
        faculty: null,
        rosterStudentId: null,
        verified: false,
        reason: 'rpc_error',
        error: `Backend access check error: ${accessRes.error.message}. Ensure supabase/schema.sql has been executed.`,
        hydratedChanged: false
      };
      notify();
      return getAuthState();
    }

    const access = accessRes.data;
    if (!access.assigned) {
      stopCloudSync();
      stopStudentTelemetry();
      authState = {
        configured: true,
        loading: false,
        session,
        user: session.user,
        role: null,
        assigned: false,
        profile: access.profile || null,
        faculty: null,
        rosterStudentId: null,
        verified: false,
        reason: 'role_selection_required',
        error: null,
        hydratedChanged: false
      };
      notify();
      return getAuthState();
    }

    if (access.role === 'admin' || access.role === 'faculty') {
      stopCloudSync();
      stopStudentTelemetry();
      authState = {
        configured: true,
        loading: false,
        session,
        user: session.user,
        role: access.role,
        assigned: true,
        profile: null,
        faculty: access.faculty || { email: session.user.email, full_name: access.name, role: access.role },
        rosterStudentId: null,
        verified: true,
        reason: null,
        error: null,
        hydratedChanged: false
      };
      notify();
      return getAuthState();
    }

    if (access.role === 'none') {
      stopCloudSync();
      stopStudentTelemetry();
      authState = {
        configured: true,
        loading: false,
        session,
        user: session.user,
        role: 'none',
        assigned: true,
        profile: null,
        faculty: null,
        rosterStudentId: null,
        verified: false,
        reason: access.reason || 'no_access',
        error: mapVerificationReason(access.reason) || 'Your account has no access to the dashboard.',
        hydratedChanged: false
      };
      notify();
      return getAuthState();
    }

    // Student role assigned
    if (access.verified) {
      const syncRes = await hydrateAndStartCloudSync(session.user.id);
      try {
        await supabase.rpc('record_student_login');
      } catch {
        // Optional
      }
      startStudentTelemetry({
        pageId: currentPageId,
        userId: session.user.id,
        rosterStudentId: access.roster_student_id || null
      });
      authState = {
        configured: true,
        loading: false,
        session,
        user: session.user,
        role: 'student',
        assigned: true,
        profile: access.profile || null,
        faculty: null,
        rosterStudentId: access.roster_student_id || null,
        verified: true,
        reason: null,
        error: null,
        hydratedChanged: Boolean(syncRes.changed)
      };
      notify();
      return getAuthState();
    }

    // Student role assigned, awaiting email or Student ID verification
    return verifyStudentAndHydrate(supabase, session, null, access.roster_student_id || null);
  });
}

export async function initAuth({ pageId = 'index' } = {}) {
  currentPageId = pageId || currentPageId;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    if (!isSupabaseConfigured()) {
      authState = {
        configured: false,
        loading: false,
        session: null,
        user: null,
        role: null,
        assigned: false,
        profile: null,
        faculty: null,
        rosterStudentId: null,
        verified: false,
        reason: 'not_configured',
        error: null,
        hydratedChanged: false
      };
      notify();
      return getAuthState();
    }

    const supabase = getSupabaseClient();
    const { data, error } = await supabase.auth.getSession();
    if (error) {
      authState = {
        configured: true,
        loading: false,
        session: null,
        user: null,
        role: null,
        assigned: false,
        profile: null,
        faculty: null,
        rosterStudentId: null,
        verified: false,
        reason: 'session_error',
        error: error.message,
        hydratedChanged: false
      };
      notify();
    } else {
      await resolveVerificationForSession(data?.session || null);
    }

    if (!authSubscription) {
      const { data: subData } = supabase.auth.onAuthStateChange(async (event, nextSession) => {
        if (event === 'SIGNED_OUT') {
          stopCloudSync();
          stopStudentTelemetry();
          clearUserLocalCache();
          await resolveVerificationForSession(null);
          return;
        }
        if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
          if (nextSession?.user?.id !== authState.user?.id || !authState.verified) {
            await resolveVerificationForSession(nextSession);
          } else {
            authState = { ...authState, session: nextSession, user: nextSession.user };
            notify();
          }
        }
      });
      authSubscription = subData?.subscription || null;
    }

    return getAuthState();
  })();

  return initPromise;
}

export async function selectUserRole(roleChoice) {
  const supabase = getSupabaseClient();
  if (!supabase) return getAuthState();

  const { data: sessData } = await supabase.auth.getSession();
  const session = sessData?.session;
  if (!session) return resolveVerificationForSession(null);

  const { data, error } = await supabase.rpc('select_user_role', {
    p_role: roleChoice
  });

  if (error) {
    authState = {
      ...authState,
      error: `Role selection failed: ${error.message}`
    };
    notify();
    return getAuthState();
  }

  if (!data?.ok) {
    authState = {
      ...authState,
      assigned: false,
      role: null,
      verified: false,
      reason: data?.reason || 'role_rejected',
      error: data?.message || mapVerificationReason(data?.reason)
    };
    notify();
    return getAuthState();
  }

  return resolveVerificationForSession(session);
}

export async function signInWithGoogle() {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return { error: new Error('Supabase is not configured.') };
  }
  try {
    sessionStorage.setItem(RETURN_TO_STORAGE_KEY, window.location.href);
  } catch {
    // Ignore restricted sessionStorage
  }
  const inFacultyDir = window.location.pathname.includes('/faculty/');
  const callbackPath = inFacultyDir ? '../auth-callback.html' : './auth-callback.html';
  const redirectTo = new URL(callbackPath, window.location.href).href;
  return supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      queryParams: {
        prompt: 'select_account'
      }
    }
  });
}

export async function verifyWithStudentId(studentId) {
  const trimmed = String(studentId || '').trim();
  if (!trimmed) {
    authState = { ...authState, error: 'Please enter your Student ID / Roll Number.' };
    notify();
    return getAuthState();
  }
  const supabase = getSupabaseClient();
  if (!supabase) return getAuthState();
  const { data } = await supabase.auth.getSession();
  if (!data?.session) {
    return resolveVerificationForSession(null);
  }
  return resolveVerificationForSession(data.session, trimmed);
}

export async function signOut() {
  const currentUid = authState.user?.id || null;
  await flushPendingCloudSync({ forceFromLocal: true });
  stopCloudSync();
  stopStudentTelemetry();
  clearUserLocalCache(currentUid);

  try {
    if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem('webtcinema.facultyPreview');
    if (typeof localStorage !== 'undefined') localStorage.removeItem('webtcinema.cachedBadge');
  } catch {
    // Ignore
  }

  const supabase = getSupabaseClient();
  if (supabase) {
    await supabase.auth.signOut();
  }
  authState = {
    configured: isSupabaseConfigured(),
    loading: false,
    session: null,
    user: null,
    role: null,
    assigned: false,
    profile: null,
    faculty: null,
    rosterStudentId: null,
    verified: false,
    reason: null,
    error: null,
    hydratedChanged: false
  };
  notify();
  return getAuthState();
}

export function resetAuthForTests() {
  initPromise = null;
  currentPageId = 'index';
  stopStudentTelemetry();
  if (authSubscription?.unsubscribe) authSubscription.unsubscribe();
  authSubscription = null;
  authState = {
    configured: isSupabaseConfigured(),
    loading: isSupabaseConfigured(),
    session: null,
    user: null,
    role: null,
    assigned: false,
    profile: null,
    faculty: null,
    rosterStudentId: null,
    verified: false,
    reason: null,
    error: null,
    hydratedChanged: false
  };
}
