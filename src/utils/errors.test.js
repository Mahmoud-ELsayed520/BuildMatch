import { describe, expect, it } from 'vitest';
import { getSafeAuthDiagnostic, parseSupabaseError } from './errors';

describe('parseSupabaseError', () => {
  it('maps common database constraint errors to user-safe messages', () => {
    expect(parseSupabaseError({ code: '23503', message: 'private constraint details' })).toMatch(/السجل المرتبط/);
    expect(parseSupabaseError({ code: '23502', message: 'private column details' })).toMatch(/الحقول المطلوبة/);
    expect(parseSupabaseError({ code: '42501', message: 'private policy details' })).toMatch(/الصلاحيات/);
    expect(parseSupabaseError({ code: 'CLEANUP_FAILED' })).toMatch(/تنظيف ملف الدليل/);
  });

  it('maps the completed-package approval rejection without exposing backend prose', () => {
    const message = parseSupabaseError({
      code: 'BM001',
      message: 'internal database detail that must not reach the user',
    });
    expect(message).toMatch(/لا يمكن اعتماد طلب التغيير بعد اكتمال حزمة العمل/);
    expect(message).not.toContain('internal database detail');
  });

  it('maps report validation failures without exposing backend prose', () => {
    const unavailableTarget = parseSupabaseError({
      code: 'BM003',
      message: 'target row private detail',
    });
    const blankReason = parseSupabaseError({
      code: 'BM004',
      message: 'raw trigger message',
    });

    expect(unavailableTarget).toMatch(/العنصر الذي تحاول الإبلاغ عنه/);
    expect(unavailableTarget).not.toContain('target row private detail');
    expect(blankReason).toMatch(/كتابة سبب البلاغ/);
    expect(blankReason).not.toContain('raw trigger message');
  });

  it('maps repeated or terminal report transition failures safely', () => {
    const message = parseSupabaseError({
      code: 'BM005',
      message: 'private state-transition detail',
    });
    expect(message).toMatch(/لا يمكن تعديل قرار البلاغ/);
    expect(message).not.toContain('private state-transition detail');
  });

  it('maps active duplicate reports without exposing database details', () => {
    const message = parseSupabaseError({
      code: 'BM006',
      message: 'private duplicate key details',
    });

    expect(message).toMatch(/بلاغ قيد المراجعة/);
    expect(message).not.toContain('private duplicate key details');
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
