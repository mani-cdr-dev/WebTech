import { getAdapterPreference, setRuntimeAdapterOverride } from '../auth/session.js';
import { mockAdapter } from './mock/adapter.js';
import { supabaseAdapter } from './supabase/adapter.js';

let overrideAdapter = null;

export function setServiceAdapter(adapterOrName) {
  if (adapterOrName === 'mock') {
    overrideAdapter = mockAdapter;
    setRuntimeAdapterOverride('mock');
  } else if (adapterOrName === 'supabase') {
    overrideAdapter = supabaseAdapter;
    setRuntimeAdapterOverride('supabase');
  } else {
    overrideAdapter = adapterOrName || null;
    setRuntimeAdapterOverride(null);
  }
}

export function getActiveAdapterName() {
  if (overrideAdapter === mockAdapter) return 'mock';
  if (overrideAdapter === supabaseAdapter) return 'supabase';
  return getAdapterPreference();
}

export function getAdapter() {
  if (overrideAdapter) return overrideAdapter;
  return getAdapterPreference() === 'supabase' ? supabaseAdapter : mockAdapter;
}
