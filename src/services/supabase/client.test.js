import { describe, expect, it } from 'vitest';
import { getSupabaseConfig } from './client';

describe('Supabase client configuration', () => {
  it('requires both public client settings without revealing their values', () => {
    expect(() => getSupabaseConfig({})).toThrow(/VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY/);
    expect(() => getSupabaseConfig({ VITE_SUPABASE_URL: 'https://project.supabase.co' }))
      .toThrow(/VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY/);
  });

  it('accepts standard hosted URLs and the local Supabase API port', () => {
    expect(getSupabaseConfig({ VITE_SUPABASE_URL: 'https://project.supabase.co/', VITE_SUPABASE_ANON_KEY: 'public-test-key' }))
      .toEqual({ url: 'https://project.supabase.co', key: 'public-test-key' });
    expect(getSupabaseConfig({ VITE_SUPABASE_URL: 'https://project.supabase.co:443', VITE_SUPABASE_ANON_KEY: 'public-test-key' }).url)
      .toBe('https://project.supabase.co');

    for (const hostname of ['localhost', '127.0.0.1', '[::1]']) {
      expect(getSupabaseConfig({
        VITE_SUPABASE_URL: `http://${hostname}:54321`,
        VITE_SUPABASE_ANON_KEY: 'public-test-key',
      }).url).toBe(`http://${hostname}:54321`);
    }
  });

  it('rejects placeholder settings so an example config cannot produce a deployable build', () => {
    expect(() => getSupabaseConfig({
      VITE_SUPABASE_URL: 'https://your-project-ref.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'public-test-key',
    })).toThrow(/placeholder value/);
    expect(() => getSupabaseConfig({
      VITE_SUPABASE_URL: 'https://project.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'your-public-anon-key',
    })).toThrow(/placeholder value/);
  });

  it('rejects credentials, URL components, unexpected hosts, and ports', () => {
    const invalidUrls = [
      ['https://user:password@project.supabase.co', /must not contain credentials/],
      ['https://project.supabase.co?key=value', /must not contain a query or fragment/],
      ['https://project.supabase.co#fragment', /must not contain a query or fragment/],
      ['https://project.supabase.co/rest/v1', /must not contain a path/],
      ['https://project.supabase.co:8443', /default HTTPS port/],
      ['https://not-supabase.invalid', /hostname under supabase\.co/],
      ['https://nested.project.supabase.co', /hostname under supabase\.co/],
      ['http://localhost:54322', /loopback port 54321/],
    ];

    for (const [url, error] of invalidUrls) {
      expect(() => getSupabaseConfig({ VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: 'public-test-key' }))
        .toThrow(error);
    }
  });

  it('does not include invalid URL or key values in configuration errors', () => {
    let urlError;
    try {
      getSupabaseConfig({
        VITE_SUPABASE_URL: 'https://private-user:private-password@project.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'public-test-key',
      });
    } catch (error) {
      urlError = error;
    }

    expect(urlError).toBeInstanceOf(Error);
    expect(urlError.message).not.toContain('private-user');
    expect(urlError.message).not.toContain('private-password');

    let keyError;
    try {
      getSupabaseConfig({
        VITE_SUPABASE_URL: 'https://project.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'sb_secret_private-key-marker',
      });
    } catch (error) {
      keyError = error;
    }

    expect(keyError).toBeInstanceOf(Error);
    expect(keyError.message).not.toContain('private-key-marker');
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
