import { createClient } from '@supabase/supabase-js';

let clientInstance = null;
let overrideClient = undefined;

export function getSupabaseConfig() {
  // Static dot-access is required so Vite replaces VITE_* vars at build time.
  const rawUrl = String(import.meta.env?.VITE_SUPABASE_URL || '').trim();
  // Strip accidental /rest/v1, /auth/v1, or trailing slashes if copied from API docs
  const url = rawUrl
    .replace(/\/+(rest|auth|storage|realtime)\/v1(?:\/.*)?$/i, '')
    .replace(/\/+$/, '');
  const anonKey = String(import.meta.env?.VITE_SUPABASE_ANON_KEY || '').trim();
  return { url, anonKey };
}

export function isSupabaseConfigured() {
  if (overrideClient !== undefined) return Boolean(overrideClient);
  const { url, anonKey } = getSupabaseConfig();
  return Boolean(
    url &&
    anonKey &&
    !url.includes('your-project-ref') &&
    !anonKey.includes('your-supabase-anon-key')
  );
}

/**
 * Returns the singleton Supabase client, or null if env vars are not configured.
 */
export function getSupabaseClient() {
  if (overrideClient !== undefined) return overrideClient;
  if (!isSupabaseConfigured()) return null;
  if (!clientInstance) {
    const { url, anonKey } = getSupabaseConfig();
    clientInstance = createClient(url, anonKey, {
      auth: {
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'webtcinema.supabase.auth'
      }
    });
  }
  return clientInstance;
}

export function setSupabaseClientForTests(mock) {
  overrideClient = mock;
  if (mock === undefined) clientInstance = null;
}
