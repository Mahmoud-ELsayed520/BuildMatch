import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const state = {
    authCallback: null,
  };
  return {
    state,
    supabase: {
      auth: {
        onAuthStateChange: vi.fn(),
        getSession: vi.fn(),
      },
      from: vi.fn(),
    },
    authService: {
      logout: vi.fn(),
      updatePassword: vi.fn(),
      login: vi.fn(),
      register: vi.fn(),
      getCurrentProfile: vi.fn(),
      requestPasswordReset: vi.fn(),
      resendSignupConfirmation: vi.fn(),
    },
  };
});

vi.mock('../services/supabase/client', () => ({ supabase: mocks.supabase }));
vi.mock('../services/api/authService', () => ({ authService: mocks.authService }));

import { AuthProvider, AuthContext } from './AuthContext';

function Consumer() {
  const auth = React.useContext(AuthContext);
  return (
    <div>
      <span data-testid="status">{auth.profileStatus}</span>
      <span data-testid="role">{auth.role || 'none'}</span>
      <span data-testid="recovery">{String(auth.passwordRecovery)}</span>
      <span data-testid="confirmed">{String(auth.emailConfirmed)}</span>
      <span data-testid="user">{auth.user?.id || 'none'}</span>
      <button type="button" onClick={() => auth.updatePassword('StrongPassword123').catch(() => {})}>
        update
      </button>
      <button type="button" onClick={() => auth.logout().catch(() => {})}>logout</button>
    </div>
  );
}

function renderProvider() {
  return render(
    <AuthProvider>
      <Consumer />
    </AuthProvider>,
  );
}

describe('AuthProvider lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState({}, '', '/');
    mocks.supabase.auth.onAuthStateChange.mockImplementation((callback) => {
      mocks.state.authCallback = callback;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    mocks.supabase.auth.getSession.mockResolvedValue({
      data: { session: null },
      error: null,
    });
  });

  it('keeps recovery state when PASSWORD_RECOVERY is followed by SIGNED_IN', async () => {
    renderProvider();
    await waitFor(() => expect(mocks.state.authCallback).toBeTruthy());

    act(() => mocks.state.authCallback('PASSWORD_RECOVERY', {
      user: { id: 'recovery-user' },
    }));
    expect(await screen.findByTestId('recovery')).toHaveTextContent('true');

    act(() => mocks.state.authCallback('SIGNED_IN', {
      user: { id: 'recovery-user' },
    }));
    expect(await screen.findByTestId('recovery')).toHaveTextContent('true');

    mocks.authService.updatePassword.mockResolvedValue({ user: { id: 'recovery-user' } });
    act(() => screen.getByText('update').click());
    await waitFor(() => expect(screen.getByTestId('recovery')).toHaveTextContent('false'));
  });

  it('clears recovery state for an unrelated sign-in or user switch', async () => {
    renderProvider();
    await waitFor(() => expect(mocks.state.authCallback).toBeTruthy());

    act(() => mocks.state.authCallback('PASSWORD_RECOVERY', {
      user: { id: 'recovery-user' },
    }));
    expect(await screen.findByTestId('recovery')).toHaveTextContent('true');

    act(() => mocks.state.authCallback('SIGNED_IN', {
      user: { id: 'normal-user' },
    }));
    expect(await screen.findByTestId('recovery')).toHaveTextContent('false');

    act(() => mocks.state.authCallback('PASSWORD_RECOVERY', {
      user: { id: 'recovery-user' },
    }));
    act(() => mocks.state.authCallback('USER_UPDATED', {
      user: { id: 'different-user', email_confirmed_at: '2026-12-12T00:00:00Z' },
    }));
    expect(await screen.findByTestId('recovery')).toHaveTextContent('false');
  });

  it('clears recovery state on logout during recovery', async () => {
    mocks.authService.logout.mockResolvedValue(undefined);
    renderProvider();
    await waitFor(() => expect(mocks.state.authCallback).toBeTruthy());

    act(() => mocks.state.authCallback('PASSWORD_RECOVERY', {
      user: { id: 'recovery-user' },
    }));
    expect(await screen.findByTestId('recovery')).toHaveTextContent('true');

    act(() => screen.getByText('logout').click());
    await waitFor(() => expect(screen.getByTestId('recovery')).toHaveTextContent('false'));
  });

  it('uses email_confirmed_at for confirmed and unconfirmed USER_UPDATED events', async () => {
    mocks.supabase.from.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve({ data: { id: 'confirmed-user', role: 'landowner' }, error: null }),
        }),
      }),
    });
    renderProvider();
    await waitFor(() => expect(mocks.state.authCallback).toBeTruthy());

    act(() => mocks.state.authCallback('SIGNED_IN', {
      user: { id: 'confirmed-user', email_confirmed_at: null },
    }));
    expect(await screen.findByTestId('confirmed')).toHaveTextContent('false');

    act(() => mocks.state.authCallback('USER_UPDATED', {
      user: { id: 'confirmed-user', email_confirmed_at: '2026-12-12T00:00:00Z' },
    }));
    expect(await screen.findByTestId('confirmed')).toHaveTextContent('true');

    act(() => mocks.state.authCallback('USER_UPDATED', {
      user: { id: 'unrelated-user', email_confirmed_at: null },
    }));
    expect(await screen.findByTestId('confirmed')).toHaveTextContent('true');

    act(() => mocks.state.authCallback('USER_UPDATED', {
      user: { id: 'confirmed-user', email_confirmed_at: null },
    }));
    expect(screen.getByTestId('confirmed')).toHaveTextContent('false');
  });

  it('reflects INITIAL_SESSION on an email confirmation callback', async () => {
    window.history.replaceState({}, '', '/auth/confirmed');
    renderProvider();
    await waitFor(() => expect(mocks.state.authCallback).toBeTruthy());

    act(() => mocks.state.authCallback('INITIAL_SESSION', {
      user: { id: 'confirmed-user', email_confirmed_at: '2026-12-12T00:00:00Z' },
    }));

    expect(await screen.findByTestId('confirmed')).toHaveTextContent('true');
  });

  it('reloads profile after TOKEN_REFRESHED when the role changed', async () => {
    let queryCount = 0;
    mocks.supabase.from.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: () => {
            queryCount += 1;
            return Promise.resolve({
              data: queryCount === 1
                ? { id: 'user-1', role: 'contractor' }
                : { id: 'user-1', role: 'admin' },
              error: null,
            });
          },
        }),
      }),
    });

    renderProvider();
    await waitFor(() => expect(mocks.state.authCallback).toBeTruthy());
    act(() => mocks.state.authCallback('INITIAL_SESSION', {
      user: { id: 'user-1' },
    }));

    expect(await screen.findByTestId('role')).toHaveTextContent('contractor');
    act(() => mocks.state.authCallback('TOKEN_REFRESHED', {
      user: { id: 'user-1' },
    }));
    expect(await screen.findByTestId('role')).toHaveTextContent('admin');
  });

  it('fails closed for a missing, deleted, or failed profile', async () => {
    mocks.supabase.from.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
        }),
      }),
    });

    renderProvider();
    await waitFor(() => expect(mocks.state.authCallback).toBeTruthy());
    act(() => mocks.state.authCallback('INITIAL_SESSION', {
      user: { id: 'missing-user' },
    }));

    expect(await screen.findByTestId('status')).toHaveTextContent('missing');
    expect(screen.getByTestId('role')).toHaveTextContent('none');

    mocks.supabase.from.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.reject(new Error('profile unavailable')),
        }),
      }),
    });
    act(() => mocks.state.authCallback('TOKEN_REFRESHED', {
      user: { id: 'missing-user' },
    }));
    expect(await screen.findByTestId('status')).toHaveTextContent('error');
  });

  it('does not restore stale profile state when SIGNED_OUT wins an outstanding request', async () => {
    let resolveProfile;
    mocks.supabase.from.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: () => new Promise((resolve) => { resolveProfile = resolve; }),
        }),
      }),
    });

    renderProvider();
    await waitFor(() => expect(mocks.state.authCallback).toBeTruthy());
    act(() => mocks.state.authCallback('SIGNED_IN', { user: { id: 'pending-user' } }));
    act(() => mocks.state.authCallback('SIGNED_OUT', null));

    expect(await screen.findByTestId('status')).toHaveTextContent('signed_out');
    expect(screen.getByTestId('user')).toHaveTextContent('none');

    await act(async () => {
      resolveProfile({ data: { id: 'pending-user', role: 'admin' }, error: null });
    });

    expect(screen.getByTestId('status')).toHaveTextContent('signed_out');
    expect(screen.getByTestId('role')).toHaveTextContent('none');
    expect(screen.getByTestId('user')).toHaveTextContent('none');
  });

  it('prevents an older overlapping profile request from overwriting a newer one', async () => {
    let resolveFirst;
    mocks.supabase.from.mockReturnValue({
      select: () => ({
        eq: (column, id) => ({
          maybeSingle: () => {
            if (id === 'old-user') {
              return new Promise((resolve) => { resolveFirst = resolve; });
            }
            return Promise.resolve({ data: { id: 'new-user', role: 'admin' }, error: null });
          },
        }),
      }),
    });

    renderProvider();
    await waitFor(() => expect(mocks.state.authCallback).toBeTruthy());
    act(() => mocks.state.authCallback('SIGNED_IN', { user: { id: 'old-user' } }));
    act(() => mocks.state.authCallback('SIGNED_IN', { user: { id: 'new-user' } }));

    expect(await screen.findByTestId('role')).toHaveTextContent('admin');
    await act(async () => {
      resolveFirst({ data: { id: 'old-user', role: 'contractor' }, error: null });
    });
    await waitFor(() => expect(screen.getByTestId('role')).toHaveTextContent('admin'));
  });

  it('prevents rapid USER_UPDATED profile responses from restoring stale roles', async () => {
    let queryCount = 0;
    let resolveOld;
    mocks.supabase.from.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: () => {
            queryCount += 1;
            if (queryCount === 2) {
              return new Promise((resolve) => { resolveOld = resolve; });
            }
            return Promise.resolve({ data: { id: 'user-1', role: 'admin' }, error: null });
          },
        }),
      }),
    });

    renderProvider();
    await waitFor(() => expect(mocks.state.authCallback).toBeTruthy());
    act(() => mocks.state.authCallback('SIGNED_IN', { user: { id: 'user-1' } }));
    expect(await screen.findByTestId('role')).toHaveTextContent('admin');

    act(() => mocks.state.authCallback('USER_UPDATED', {
      user: { id: 'user-1', email_confirmed_at: '2026-12-12T00:00:00Z' },
    }));
    await waitFor(() => expect(typeof resolveOld).toBe('function'));
    act(() => mocks.state.authCallback('USER_UPDATED', {
      user: { id: 'user-1', email_confirmed_at: '2026-12-12T00:00:00Z' },
    }));

    await act(async () => {
      resolveOld({ data: { id: 'user-1', role: 'contractor' }, error: null });
    });

    await waitFor(() => expect(screen.getByTestId('role')).toHaveTextContent('admin'));
  });

  it('clears React state on logout failure and stays signed out on reinitialization', async () => {
    mocks.supabase.from.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve({ data: { id: 'user-1', role: 'landowner' }, error: null }),
        }),
      }),
    });
    mocks.authService.logout.mockRejectedValue(new Error('network unavailable'));

    renderProvider();
    await waitFor(() => expect(mocks.state.authCallback).toBeTruthy());
    act(() => mocks.state.authCallback('SIGNED_IN', { user: { id: 'user-1' } }));
    expect(await screen.findByTestId('role')).toHaveTextContent('landowner');

    act(() => screen.getByText('logout').click());
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('signed_out'));
    expect(screen.getByTestId('user')).toHaveTextContent('none');

    act(() => mocks.state.authCallback('INITIAL_SESSION', null));
    expect(await screen.findByTestId('status')).toHaveTextContent('signed_out');
  });
});
