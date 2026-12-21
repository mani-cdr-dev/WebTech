import { getSupabaseClient, isSupabaseConfigured } from './supabase.js';
import { flushPendingCloudSync, hydrateAndStartCloudSync, stopCloudSync } from './progressSync.js';
import { clearUserLocalCache } from './state.js';

export const RETURN_TO_STORAGE_KEY = 'webtcinema.authReturnTo';

let authState = {
  configured: isSupabaseConfigured(),
  loading: isSupabaseConfigured(),
  session: null,
  user: null,
  profile: null,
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
    default:
      return reason ? `Verification could not be completed (${reason}).` : '';
  }
}

async function resolveVerificationForSession(session, studentId = null) {
  return enqueueVerification(async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !session?.user) {
      stopCloudSync();
      authState = {
        configured: isSupabaseConfigured(),
        loading: false,
        session: null,
        user: null,
        profile: null,
        verified: false,
        reason: null,
        error: null,
        hydratedChanged: false
      };
      notify();
      return getAuthState();
    }

    if (
      !studentId &&
      authState.verified &&
      authState.user?.id === session.user.id
    ) {
      authState = { ...authState, session, user: session.user };
      notify();
      return getAuthState();
    }

    const { data, error } = await supabase.rpc('verify_student_account', {
      p_student_id: studentId ? String(studentId).trim() : null
    });

    if (error) {
      stopCloudSync();
      authState = {
        configured: true,
        loading: false,
        session,
        user: session.user,
        profile: null,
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
      authState = {
        configured: true,
        loading: false,
        session,
        user: session.user,
        profile,
        verified: true,
        reason: null,
        error: null,
        hydratedChanged: Boolean(syncRes.changed)
      };
      notify();
      return getAuthState();
    }

    stopCloudSync();
    authState = {
      configured: true,
      loading: false,
      session,
      user: session.user,
      profile,
      verified: false,
      reason,
      error: mapVerificationReason(reason),
      hydratedChanged: false
    };
    notify();
    return getAuthState();
  });
}

export async function initAuth() {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    if (!isSupabaseConfigured()) {
      authState = {
        configured: false,
        loading: false,
        session: null,
        user: null,
        profile: null,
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
        profile: null,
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
  const redirectTo = new URL('./auth-callback.html', window.location.href).href;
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
  clearUserLocalCache(currentUid);

  const supabase = getSupabaseClient();
  if (supabase) {
    await supabase.auth.signOut();
  }
  authState = {
    configured: isSupabaseConfigured(),
    loading: false,
    session: null,
    user: null,
    profile: null,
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
  if (authSubscription?.unsubscribe) authSubscription.unsubscribe();
  authSubscription = null;
  authState = {
    configured: isSupabaseConfigured(),
    loading: isSupabaseConfigured(),
    session: null,
    user: null,
    profile: null,
    verified: false,
    reason: null,
    error: null,
    hydratedChanged: false
  };
}
