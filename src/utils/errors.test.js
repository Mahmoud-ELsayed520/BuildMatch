import { describe, expect, it } from 'vitest';
import { getSafeAuthDiagnostic, parseSupabaseError } from './errors';

describe('parseSupabaseError', () => {
  it('maps common database constraint errors to user-safe messages', () => {
    expect(parseSupabaseError({ code: '23503', message: 'private constraint details' })).toMatch(/السجل المرتبط/);
    expect(parseSupabaseError({ code: '23502', message: 'private column details' })).toMatch(/الحقول المطلوبة/);
    expect(parseSupabaseError({ code: '42501', message: 'private policy details' })).toMatch(/الصلاحيات/);
  });

  it('does not expose unknown backend messages or arbitrary strings', () => {
    expect(parseSupabaseError({ message: 'postgres.internal_table leaked' })).not.toContain('postgres.internal_table');
    expect(parseSupabaseError('postgres.internal_table leaked')).not.toContain('postgres.internal_table');
  });

  it('maps auth rejection, confirmation, and network failures to separate safe messages', () => {
    const invalidCredentials = parseSupabaseError({ code: 'invalid_credentials' });
    expect(invalidCredentials).not.toBe(parseSupabaseError({ code: 'email_not_confirmed' }));
    expect(invalidCredentials).not.toBe(parseSupabaseError({ name: 'TypeError' }));
    expect(invalidCredentials).not.toContain('invalid_credentials');
  });

  it('returns only safe auth diagnostic fields and omits raw error details', () => {
    expect(getSafeAuthDiagnostic({
      name: 'AuthApiError',
      code: 'invalid_credentials',
      status: 400,
      message: 'private response body',
      access_token: 'private token',
    })).toEqual({ name: 'AuthApiError', code: 'invalid_credentials', status: 400 });
    expect(getSafeAuthDiagnostic({ name: 'Unsafe name', code: 'private code\nsecret', status: 1000 }))
      .toEqual({});
  });
});
