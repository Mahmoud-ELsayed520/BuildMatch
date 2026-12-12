function isPrivilegedJwt(key) {
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try {
    const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const decoded = JSON.parse(globalThis.atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, '=')));
    return decoded.role === 'service_role';
  } catch {
    return false;
  }
}

function isPlaceholderUrl(value) {
  return /(?:^|[/:.-])(?:your[-_ ]|placeholder|change[-_ ]?me|replace[-_ ]?me|example(?:[./-]|$)|<)/i.test(value);
}

function isPlaceholderKey(value) {
  return /^(?:your[-_ ]|placeholder|change[-_ ]?me|replace[-_ ]?me|<)/i.test(value);
}

const LOCAL_SUPABASE_API_PORT = '54321';
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const HOSTED_SUPABASE_HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.supabase\.co$/;

export function getSupabaseConfig(env) {
  const urlValue = env.VITE_SUPABASE_URL?.trim();
  const key = env.VITE_SUPABASE_ANON_KEY?.trim();

  if (!urlValue || !key) {
    throw new Error('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in the build environment.');
  }
  if (isPlaceholderUrl(urlValue) || isPlaceholderKey(key)) {
    throw new Error('Supabase configuration contains a placeholder value; set valid public client settings before building.');
  }

  let url;
  try {
    url = new URL(urlValue);
  } catch {
    throw new Error('VITE_SUPABASE_URL must be a valid HTTPS Supabase URL (HTTP is allowed only for local development).');
  }

  if (url.username || url.password) {
    throw new Error('VITE_SUPABASE_URL must not contain credentials.');
  }
  if (url.search || url.hash) {
    throw new Error('VITE_SUPABASE_URL must not contain a query or fragment.');
  }
  if (url.pathname !== '/') {
    throw new Error('VITE_SUPABASE_URL must not contain a path.');
  }

  if (LOOPBACK_HOSTS.has(url.hostname)) {
    if (url.protocol !== 'http:' || url.port !== LOCAL_SUPABASE_API_PORT) {
      throw new Error('Local Supabase URLs must use HTTP on loopback port 54321.');
    }
  } else if (url.protocol !== 'https:') {
    throw new Error('VITE_SUPABASE_URL must use HTTPS outside local development.');
  } else if (url.port) {
    throw new Error('Hosted Supabase URLs must use the default HTTPS port.');
  } else if (!HOSTED_SUPABASE_HOST.test(url.hostname)) {
    throw new Error('Hosted Supabase URLs must use a project hostname under supabase.co.');
  }

  if (/^(sb_secret_|service_role)/i.test(key) || isPrivilegedJwt(key)) {
    throw new Error('VITE_SUPABASE_ANON_KEY must be a publishable/anon key, never a service-role or secret key.');
  }

  return { url: url.toString().replace(/\/$/, ''), key };
}
