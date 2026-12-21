import { getAuthState } from '../lib/auth.js';
import { isSupabaseConfigured } from '../lib/supabase.js';

export const ADMIN_EMAIL = 'vasuch9959@rguktn.ac.in';
const DEV_SESSION_KEY = 'webtcinema.devMockSession';

let devMockSession = null;
let runtimeAdapterOverride = null;

export function setRuntimeAdapterOverride(mode) {
  runtimeAdapterOverride = mode === 'mock' || mode === 'supabase' ? mode : null;
}

export function getAdapterPreference() {
  if (runtimeAdapterOverride) return runtimeAdapterOverride;
  try {
    const override = typeof localStorage !== 'undefined' ? localStorage.getItem('webtcinema.adapter') : null;
    if (override === 'mock' || override === 'supabase') return override;
  } catch {
    // Ignore restricted storage
  }
  return isSupabaseConfigured() ? 'supabase' : 'mock';
}

export function setDevMockSession(patch) {
  if (getAdapterPreference() !== 'mock') return null;
  devMockSession = patch ? { ...patch } : null;
  try {
    if (typeof localStorage !== 'undefined') {
      if (devMockSession) localStorage.setItem(DEV_SESSION_KEY, JSON.stringify(devMockSession));
      else localStorage.removeItem(DEV_SESSION_KEY);
    }
  } catch {
    // Ignore
  }
  return devMockSession;
}

export function clearDevMockSession() {
  return setDevMockSession(null);
}

function readDevMockSession() {
  if (getAdapterPreference() !== 'mock') return null;
  if (devMockSession) return devMockSession;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(DEV_SESSION_KEY) : null;
    if (raw) {
      devMockSession = JSON.parse(raw);
      return devMockSession;
    }
  } catch {
    // Ignore
  }
  return {
    email: ADMIN_EMAIL,
    name: 'Vasu (Demo Admin)',
    role: 'admin',
    verified: true,
    assigned: true
  };
}

/**
 * Returns the active user session and role ('admin' | 'faculty' | 'student' | 'none').
 */
export function getSession() {
  if (getAdapterPreference() === 'mock') {
    const mock = readDevMockSession();
    return {
      email: mock?.email || '',
      name: mock?.name || 'Guest',
      role: mock?.role || 'none',
      userId: mock?.userId || 'mock-user',
      studentId: mock?.studentId || null,
      rosterStudentId: mock?.rosterStudentId || null,
      verified: mock?.role === 'admin' || mock?.role === 'faculty' || Boolean(mock?.verified),
      assigned: mock?.role !== null && mock?.role !== undefined,
      profile: mock?.profile || null,
      faculty: mock?.faculty || null
    };
  }

  const st = getAuthState();
  if (!st.user) {
    return {
      email: '',
      name: '',
      role: 'none',
      userId: null,
      studentId: null,
      rosterStudentId: null,
      verified: false,
      assigned: false,
      profile: null,
      faculty: null
    };
  }

  const role = st.role || 'none';
  return {
    email: st.user.email || '',
    name: st.faculty?.full_name || st.profile?.full_name || st.user.user_metadata?.full_name || st.user.email || '',
    role,
    userId: st.user.id,
    studentId: st.profile?.student_id || null,
    rosterStudentId: st.rosterStudentId || null,
    verified: Boolean(st.verified),
    assigned: Boolean(st.assigned),
    profile: st.profile || null,
    faculty: st.faculty || null
  };
}

export function requireFaculty() {
  const session = getSession();
  const ok = (session.role === 'admin' || session.role === 'faculty') && session.verified;
  return {
    ok,
    role: session.role,
    session,
    error: ok ? null : 'Your account has no access to the dashboard.'
  };
}

export function requireAdmin() {
  const session = getSession();
  const ok = session.role === 'admin' && session.verified;
  return {
    ok,
    role: session.role,
    session,
    error: ok ? null : 'Admin access required.'
  };
}
