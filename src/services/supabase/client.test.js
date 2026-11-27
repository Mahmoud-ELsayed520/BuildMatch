import { describe, expect, it } from 'vitest';
import { getSupabaseConfig } from './client';

describe('Supabase client configuration', () => {
  it('requires both public client settings without revealing their values', () => {
    expect(() => getSupabaseConfig({})).toThrow(/VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY/);
    expect(() => getSupabaseConfig({ VITE_SUPABASE_URL: 'https://project.supabase.co' }))
      .toThrow(/VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY/);
  });

  it('accepts HTTPS hosted URLs and loopback HTTP for local Supabase', () => {
    expect(getSupabaseConfig({ VITE_SUPABASE_URL: 'https://project.supabase.co/', VITE_SUPABASE_ANON_KEY: 'public-test-key' }))
      .toEqual({ url: 'https://project.supabase.co', key: 'public-test-key' });
    expect(getSupabaseConfig({ VITE_SUPABASE_URL: 'http://127.0.0.1:54321', VITE_SUPABASE_ANON_KEY: 'public-test-key' }).url)
      .toBe('http://127.0.0.1:54321');
  });

  it('rejects insecure hosted URLs and privileged keys', () => {
    expect(() => getSupabaseConfig({ VITE_SUPABASE_URL: 'http://project.supabase.co', VITE_SUPABASE_ANON_KEY: 'public-test-key' }))
      .toThrow(/must use HTTPS/);
    expect(() => getSupabaseConfig({ VITE_SUPABASE_URL: 'https://project.supabase.co', VITE_SUPABASE_ANON_KEY: 'sb_secret_test' }))
      .toThrow(/never a service-role or secret key/);
    const payload = window.btoa(JSON.stringify({ role: 'service_role' }));
    expect(() => getSupabaseConfig({ VITE_SUPABASE_URL: 'https://project.supabase.co', VITE_SUPABASE_ANON_KEY: `x.${payload}.x` }))
      .toThrow(/never a service-role or secret key/);
  });
});
