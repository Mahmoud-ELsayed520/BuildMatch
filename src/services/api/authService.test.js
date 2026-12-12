import { beforeEach, describe, expect, it, vi } from 'vitest';

const { supabase } = vi.hoisted(() => ({
  supabase: { auth: { signUp: vi.fn(), signInWithPassword: vi.fn(), signOut: vi.fn(), resetPasswordForEmail: vi.fn(), updateUser: vi.fn(), getSession: vi.fn(), resend: vi.fn() }, from: vi.fn() },
}));
vi.mock('../supabase/client', () => ({ supabase }));

import { authService } from './authService';

describe('authService.register', () => {
  beforeEach(() => vi.clearAllMocks());

  it('passes profile metadata to Auth and works when email confirmation returns no session', async () => {
    const result = { user: { id: 'user-1' }, session: null };
    supabase.auth.signUp.mockResolvedValue({ data: result, error: null });

    await expect(authService.register({
      email: 'contractor@example.test',
      password: 'password',
      fullName: 'Example Contractor',
      role: 'contractor',
      phone: '01000000000',
      city: 'Cairo',
    })).resolves.toEqual(result);

    expect(supabase.auth.signUp).toHaveBeenCalledWith({
      email: 'contractor@example.test',
      password: 'password',
      options: { emailRedirectTo: expect.stringMatching(/\/auth\/confirmed$/), data: {
        full_name: 'Example Contractor',
        role: 'contractor',
        phone: '01000000000',
        city: 'Cairo',
        business_name: 'Example Contractor',
      } },
    });
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('propagates signup errors without attempting profile writes', async () => {
    const error = new Error('signup unavailable');
    supabase.auth.signUp.mockResolvedValue({ data: null, error });

    await expect(authService.register({
      email: 'owner@example.test', password: 'password', fullName: 'Owner', role: 'landowner', city: 'Cairo',
    })).rejects.toBe(error);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('treats a response without a user as incomplete without writing a profile', async () => {
    supabase.auth.signUp.mockResolvedValue({ data: { user: null, session: null }, error: null });
    await expect(authService.register({ email: 'owner@example.test', password: 'password', fullName: 'Owner', role: 'landowner' }))
      .rejects.toMatchObject({ code: 'signup_incomplete' });
    expect(supabase.from).not.toHaveBeenCalled();
  });
});

describe('authService logout', () => {
  beforeEach(() => vi.clearAllMocks());

  it('calls Supabase sign-out and propagates provider failures', async () => {
    supabase.auth.signOut.mockResolvedValue({ error: null });
    await expect(authService.logout()).resolves.toBeUndefined();
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });

    const signOutError = new Error('network unavailable');
    supabase.auth.signOut.mockResolvedValue({ error: signOutError });
    await expect(authService.logout()).rejects.toBe(signOutError);
  });
});

describe('authService password recovery', () => {
  beforeEach(() => vi.clearAllMocks());

  it('requests reset email with the app reset route and returns confirmation data', async () => {
    const result = { user: null, session: null };
    supabase.auth.resetPasswordForEmail.mockResolvedValue({ data: result, error: null });

    await expect(authService.requestPasswordReset('owner@example.test')).resolves.toEqual(result);

    expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledWith(
      'owner@example.test',
      { redirectTo: expect.stringMatching(/\/reset-password$/) },
    );
  });

  it('propagates reset email and password update failures', async () => {
    const resetError = new Error('email unavailable');
    const passwordError = new Error('invalid recovery session');
    supabase.auth.getSession.mockResolvedValue({ data: { session: { access_token: 'test' } }, error: null });
    supabase.auth.resetPasswordForEmail.mockResolvedValue({ data: null, error: resetError });
    supabase.auth.updateUser.mockResolvedValue({ data: null, error: passwordError });

    await expect(authService.requestPasswordReset('owner@example.test')).rejects.toBe(resetError);
    await expect(authService.updatePassword('new-password')).rejects.toBe(passwordError);
    expect(supabase.auth.updateUser).toHaveBeenCalledWith({ password: 'new-password' });
  });

  it('requires a valid session before changing a password', async () => {
    supabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await expect(authService.updatePassword('new-password')).rejects.toMatchObject({ code: 'session_not_found' });
    expect(supabase.auth.updateUser).not.toHaveBeenCalled();
  });

  it('resends confirmation through the fixed callback and propagates throttling', async () => {
    const data = { user: null };
    supabase.auth.resend.mockResolvedValue({ data, error: null });
    await expect(authService.resendSignupConfirmation('owner@example.test')).resolves.toBe(data);
    expect(supabase.auth.resend).toHaveBeenCalledWith({
      type: 'signup', email: 'owner@example.test',
      options: { emailRedirectTo: expect.stringMatching(/\/auth\/confirmed$/) },
    });
    const rateError = Object.assign(new Error('rate'), { status: 429 });
    supabase.auth.resend.mockResolvedValue({ data: null, error: rateError });
    await expect(authService.resendSignupConfirmation('owner@example.test')).rejects.toBe(rateError);
  });
});
