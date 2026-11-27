import { createClient } from '@supabase/supabase-js';

function isPrivilegedJwt(key) {
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try {
    const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const decoded = JSON.parse(window.atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, '=')));
    return decoded.role === 'service_role';
  } catch {
    return false;
  }
}

export function getSupabaseConfig(env) {
  const urlValue = env.VITE_SUPABASE_URL?.trim();
  const key = env.VITE_SUPABASE_ANON_KEY?.trim();

  if (!urlValue || !key) {
    throw new Error('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local.');
  }

  let url;
  try {
    url = new URL(urlValue);
  } catch {
    throw new Error('VITE_SUPABASE_URL must be a valid HTTPS Supabase URL (HTTP is allowed only for local development).');
  }

  const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && localHost)) {
    throw new Error('VITE_SUPABASE_URL must use HTTPS outside local development.');
  }

  if (/^(sb_secret_|service_role)/i.test(key) || isPrivilegedJwt(key)) {
    throw new Error('VITE_SUPABASE_ANON_KEY must be a publishable/anon key, never a service-role or secret key.');
  }

  return { url: url.toString().replace(/\/$/, ''), key };
}

const { url, key } = getSupabaseConfig(import.meta.env);

export const supabase = createClient(url, key, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
