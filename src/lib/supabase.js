import { createClient } from '@supabase/supabase-js';

let clientInstance = null;
let overrideClient = undefined;

function readEnv(key) {
  try {
    return import.meta?.env?.[key] || '';
  } catch {
    return '';
  }
}

export function getSupabaseConfig() {
  const url = String(readEnv('VITE_SUPABASE_URL')).trim();
  const anonKey = String(readEnv('VITE_SUPABASE_ANON_KEY')).trim();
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
