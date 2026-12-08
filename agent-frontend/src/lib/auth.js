import { supabase, supabaseConfigured } from './supabase.js';

function ensureSupabaseConfigured() {
  if (!supabaseConfigured || !supabase) {
    throw new Error(
      'Supabase authentication is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'
    );
  }
}

export async function getCurrentSession() {
  ensureSupabaseConfigured();

  const { data, error } = await supabase.auth.getSession();

  if (error) {
    throw error;
  }

  return data?.session ?? null;
}

export async function signInWithEmail(email, password) {
  ensureSupabaseConfigured();

  const normalizedEmail = String(email || '').trim().toLowerCase();

  if (!normalizedEmail || !password) {
    throw new Error('Email and password are required.');
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: normalizedEmail,
    password
  });

  if (error) {
    throw error;
  }

  if (!data?.session) {
    throw new Error(
      'Authentication succeeded but no session was returned.'
    );
  }

  return data;
}

export async function signOutUser() {
  ensureSupabaseConfigured();

  const { error } = await supabase.auth.signOut();

  if (error) {
    throw error;
  }
}

export function subscribeToAuthChanges(callback) {
  ensureSupabaseConfigured();

  if (typeof callback !== 'function') {
    throw new TypeError('Auth state callback must be a function.');
  }

  const {
    data: { subscription }
  } = supabase.auth.onAuthStateChange((event, session) => {
    callback(event, session);
  });

  return () => {
    subscription.unsubscribe();
  };
}