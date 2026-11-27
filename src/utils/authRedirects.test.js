import { describe, expect, it } from 'vitest';
import { getAuthRedirectUrl, getRoleHomePath, getSafeReturnPath } from './authRedirects';

describe('authRedirects', () => {
  it('allows only fixed callback routes and trusted app origins', () => {
    expect(getAuthRedirectUrl('/reset-password', 'http://localhost:5173')).toBe('http://localhost:5173/reset-password');
    expect(() => getAuthRedirectUrl('/reset-password?next=https://evil.test')).toThrow();
    expect(() => getAuthRedirectUrl('/auth/confirmed', 'http://evil.test')).toThrow();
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
