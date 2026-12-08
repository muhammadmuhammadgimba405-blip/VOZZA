import { createClient, type SupabaseClient } from '@supabase/supabase-js';

interface RuntimeEnv {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
}

function runtimeEnv(): RuntimeEnv {
  const injected = (window as unknown as { __VOZZA_ENV__?: RuntimeEnv }).__VOZZA_ENV__;
  return injected ?? {};
}

const env = runtimeEnv();

const url = (env.SUPABASE_URL || import.meta.env.VITE_SUPABASE_URL || '').trim();
const anonKey = (env.SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const isSupabaseConfigured = Boolean(
  url && anonKey && /^https?:\/\//.test(url) && anonKey.length > 20,
);

let client: SupabaseClient | null = null;

/** Shared Supabase client (auth + database + storage + realtime). */
export function getSupabase(): SupabaseClient {
  if (!isSupabaseConfigured) {
    throw new Error(
      'Supabase is not connected yet. Add SUPABASE_URL and SUPABASE_ANON_KEY in Settings → Environment variables.',
    );
  }
  if (!client) {
    client = createClient(url, anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      realtime: { params: { eventsPerSecond: 5 } },
    });
  }
  return client;
}
