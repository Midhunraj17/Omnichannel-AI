import { createClient } from '@supabase/supabase-js';

const viteEnv = import.meta.env || {};

const url = viteEnv.VITE_SUPABASE_URL;
const anonKey = viteEnv.VITE_SUPABASE_ANON_KEY;

export const supabaseConfigured = Boolean(
  url &&
  anonKey &&
  !url.includes('YOUR_') &&
  !anonKey.includes('YOUR_')
);

export const supabase = supabaseConfigured
  ? createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
        storage: window.localStorage
      },
      global: {
        headers: {
          'X-Client-Info': 'omnichannel-agent-dashboard'
        }
      }
    })
  : null;