import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { auth } = vi.hoisted(() => ({
  auth: {
    updatePassword: vi.fn(),
    passwordRecovery: false,
    loading: false,
  },
}));

vi.mock('../../hooks/useAuth', () => ({ useAuth: () => auth }));

import { ResetPasswordPage } from './ResetPasswordPage';

function renderReset(hash = '') {
  window.history.replaceState({}, '', `/reset-password${hash}`);
  return render(
    <MemoryRouter initialEntries={[`/reset-password${hash}`]}>
      <ResetPasswordPage />
    </MemoryRouter>,
  );
}

describe('ResetPasswordPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.passwordRecovery = false;
    auth.loading = false;
  });

  it('rejects invalid recovery links without showing the password form', () => {
    renderReset('#error=access_denied&error_code=otp_expired');

    expect(screen.getByRole('alert')).toHaveTextContent('رابط الاستعادة غير صالح');
    expect(screen.queryByText('حفظ كلمة المرور')).not.toBeInTheDocument();
  });

  it('updates the password once from a valid recovery session', async () => {
    auth.passwordRecovery = true;
    auth.updatePassword.mockResolvedValue({ user: { id: 'user-1' } });
    const { container } = renderReset();

    fireEvent.change(screen.getByLabelText('كلمة المرور الجديدة'), {
      target: { value: 'StrongPassword123' },
    });
    fireEvent.change(screen.getByLabelText('تأكيد كلمة المرور'), {
      target: { value: 'StrongPassword123' },
    });
    fireEvent.submit(container.querySelector('form'));

    await waitFor(() => expect(auth.updatePassword).toHaveBeenCalledWith('StrongPassword123'));
    expect(await screen.findByText(/تم تحديث كلمة المرور بنجاح/)).toBeInTheDocument();
  });

  it('does not show the password form for a normal authenticated session', () => {
    auth.passwordRecovery = false;
    auth.loading = false;
    renderReset();

    expect(screen.queryByText('حفظ كلمة المرور')).not.toBeInTheDocument();
    expect(screen.getByText(/يلزم فتح رابط استعادة صالح/)).toBeInTheDocument();
  });

  it('shows a safe mapped failure when password update fails', async () => {
    auth.passwordRecovery = true;
    auth.updatePassword.mockRejectedValue({
      code: 'session_not_found',
      message: 'private recovery detail',
    });
    const { container } = renderReset();

    fireEvent.change(screen.getByLabelText('كلمة المرور الجديدة'), {
      target: { value: 'StrongPassword123' },
    });
    fireEvent.change(screen.getByLabelText('تأكيد كلمة المرور'), {
      target: { value: 'StrongPassword123' },
    });
    fireEvent.submit(container.querySelector('form'));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText(/private recovery detail/)).not.toBeInTheDocument();
  });
});
