import { describe, expect, it } from 'vitest';
import { getAuthRedirectUrl, getRoleHomePath, getSafeReturnPath } from './authRedirects';

describe('authRedirects', () => {
  it('allows only fixed callback routes and trusted app origins', () => {
    expect(getAuthRedirectUrl('/reset-password', 'http://localhost:5173')).toBe('http://localhost:5173/reset-password');
    expect(getAuthRedirectUrl('/auth/confirmed', 'https://build-match.example', 'https://build-match.example'))
      .toBe('https://build-match.example/auth/confirmed');
    expect(getAuthRedirectUrl('/reset-password', 'http://localhost:5173', 'http://localhost:5173'))
      .toBe('http://localhost:5173/reset-password');
    expect(getAuthRedirectUrl('/reset-password', 'https://build-match.example:8443', 'https://build-match.example:8443'))
      .toBe('https://build-match.example:8443/reset-password');
    expect(() => getAuthRedirectUrl('/reset-password?next=https://evil.test')).toThrow();
    expect(() => getAuthRedirectUrl('/auth/confirmed', 'http://evil.test')).toThrow();
  });

  it('rejects malformed, credential-bearing, mismatched, and unsafe configured origins', () => {
    expect(() => getAuthRedirectUrl('/reset-password', 'https://app.example', 'not-a-url')).toThrow(/valid application origin/);
    expect(() => getAuthRedirectUrl('/reset-password', 'https://app.example', 'https://user:pass@app.example')).toThrow(/credentials/);
    expect(() => getAuthRedirectUrl('/reset-password', 'https://app.example', 'ftp://app.example')).toThrow(/HTTPS/);
    expect(() => getAuthRedirectUrl('/reset-password', 'https://app.example', 'https://app.example/path')).toThrow(/without a path/);
    expect(() => getAuthRedirectUrl('/reset-password', 'https://app.example', 'https://other.example')).toThrow(/match/);
    expect(() => getAuthRedirectUrl('/reset-password', 'https://app.example', 'http://localhost:5173')).toThrow(/localhost|match/);
  });

  it('supports preview origins explicitly while rejecting preview mismatches', () => {
    expect(getAuthRedirectUrl(
      '/reset-password',
      'https://preview-123.vercel.app',
      'https://preview-123.vercel.app',
    )).toBe('https://preview-123.vercel.app/reset-password');
    expect(() => getAuthRedirectUrl(
      '/reset-password',
      'https://preview-123.vercel.app',
      'https://preview-other.vercel.app',
    )).toThrow(/match/);
  });

  it('falls back safely to the actual origin when VITE_APP_URL is missing', () => {
    expect(getAuthRedirectUrl('/auth/confirmed', 'https://app.example', undefined))
      .toBe('https://app.example/auth/confirmed');
  });

  it('rejects external, malformed, and callback return paths', () => {
    expect(getSafeReturnPath('/projects', 'https://app.test')).toBe('/projects');
    expect(getSafeReturnPath('//evil.test', 'https://app.test')).toBeNull();
    expect(getSafeReturnPath('/\\evil.test', 'https://app.test')).toBeNull();
    expect(getSafeReturnPath('/reset-password', 'https://app.test')).toBeNull();
  });

  it('routes by the database role', () => {
    expect(getRoleHomePath('landowner')).toMatch(/landowner/);
    expect(getRoleHomePath('contractor')).toMatch(/contractor/);
    expect(getRoleHomePath('unknown')).toBe('/');
  });
});
