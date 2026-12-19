import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';

let cachedClient: SupabaseClient | null = null;

export function getSupabaseEnv(): {
  url: string;
  secretKey: string;
  publishableKey: string;
} {
  const url = (process.env.SUPABASE_URL ?? '').trim();
  const secretKey = (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  const publishableKey = (process.env.SUPABASE_PUBLISHABLE_KEY ?? '').trim();
  return { url, secretKey, publishableKey };
}

export function isSupabaseConfigured(): boolean {
  const { url, secretKey } = getSupabaseEnv();
  return Boolean(url && secretKey);
}

export function getSupabaseAdmin(): SupabaseClient {
  if (cachedClient) return cachedClient;

  const { url, secretKey } = getSupabaseEnv();
  if (!url) {
    throw new Error('Missing SUPABASE_URL in environment (.env).');
  }
  if (!secretKey) {
    throw new Error(
      'Missing SUPABASE_SECRET_KEY in environment (.env). Copy your secret key from https://supabase.com/dashboard/project/amwiroofowqszornbhmf/settings/api-keys and add SUPABASE_SECRET_KEY=... to .env'
    );
  }

  cachedClient = createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  return cachedClient;
}
