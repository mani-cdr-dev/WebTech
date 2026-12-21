import { RETURN_TO_STORAGE_KEY } from '../lib/auth.js';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase.js';

const statusEl = document.getElementById('callback-status');
const fallbackLink = document.getElementById('callback-fallback-link');

function showFailure(msg) {
  if (statusEl) statusEl.textContent = msg;
  if (fallbackLink) fallbackLink.hidden = false;
}

function getSafeReturnUrl() {
  try {
    const saved = sessionStorage.getItem(RETURN_TO_STORAGE_KEY);
    sessionStorage.removeItem(RETURN_TO_STORAGE_KEY);
    if (saved) {
      const parsed = new URL(saved, window.location.href);
      if (parsed.origin === window.location.origin && !parsed.pathname.endsWith('/auth-callback.html')) {
        return parsed.href;
      }
    }
  } catch {
    // Ignore storage issues
  }
  return new URL('./index.html', window.location.href).href;
}

async function handleCallback() {
  const params = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const errDesc = params.get('error_description') || hashParams.get('error_description') || params.get('error');
  if (errDesc) {
    showFailure(`Google Sign-In cancelled or failed: ${errDesc}`);
    return;
  }

  if (!isSupabaseConfigured()) {
    showFailure('Supabase environment variables are missing. Please configure .env.local.');
    return;
  }

  const supabase = getSupabaseClient();
  const code = params.get('code');
  if (code) {
    // Let detectSessionInUrl settle first; if still no session, exchange explicitly
    const { data: existing } = await supabase.auth.getSession();
    if (!existing?.session) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) {
        showFailure(`Could not complete login: ${error.message}`);
        return;
      }
    }
  }

  const { data, error } = await supabase.auth.getSession();
  if (error || !data?.session) {
    showFailure(error?.message || 'No active session found after Google sign-in.');
    return;
  }

  try {
    const { data: access } = await supabase.rpc('get_my_access_state');
    if (access?.verified && (access.role === 'admin' || access.role === 'faculty')) {
      try {
        sessionStorage.removeItem(RETURN_TO_STORAGE_KEY);
      } catch {
        // Ignore storage issues
      }
      window.location.replace(new URL('./faculty/index.html', window.location.href).href);
      return;
    }
  } catch {
    // Fall through to normal return URL if access RPC is unavailable
  }

  window.location.replace(getSafeReturnUrl());
}

void handleCallback();
