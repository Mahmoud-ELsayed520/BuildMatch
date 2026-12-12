import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const { login } = vi.hoisted(() => ({ login: vi.fn() }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ login }) }));

import { LoginPage } from './LoginPage';
import { parseSupabaseError } from '../../utils/errors';

function CurrentPath() {
  return <output data-testid="current-path">{useLocation().pathname}</output>;
}

function renderLogin() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/landowner" element={<CurrentPath />} />
        <Route path="/contractor" element={<CurrentPath />} />
        <Route path="/admin" element={<CurrentPath />} />
      </Routes>
    </MemoryRouter>,
  );
}

function submitCredentials(container, { email = 'person@example.test', password = 'password123' } = {}) {
  const emailInput = container.querySelector('input[name="email"]');
  const passwordInput = container.querySelector('input[name="password"]');
  if (emailInput) fireEvent.change(emailInput, { target: { value: email } });
  if (passwordInput) fireEvent.change(passwordInput, { target: { value: password } });
  fireEvent.submit(container.querySelector('form'));
}

describe('LoginPage', () => {
  beforeEach(() => {
    login.mockReset();
  });

  it('validates credentials before calling Supabase auth', async () => {
    const { container } = renderLogin();
    fireEvent.submit(container.querySelector('form'));

    expect(login).not.toHaveBeenCalled();
    await waitFor(() => expect(container.querySelectorAll('p.text-foundation-danger').length).toBeGreaterThan(0));
  });

  it('toggles password visibility without submitting the form', () => {
    const { container } = renderLogin();
    const passwordInput = container.querySelector('input[name="password"]');
    const showPassword = screen.getByRole('button', { name: 'إظهار كلمة المرور' });

    expect(passwordInput).toHaveAttribute('type', 'password');
    fireEvent.click(showPassword);
    expect(passwordInput).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'إخفاء كلمة المرور' })).toHaveAttribute('aria-pressed', 'true');
    expect(login).not.toHaveBeenCalled();
  });

  it('routes a successful login to the profile role dashboard', async () => {
    login.mockResolvedValue({ profile: { role: 'landowner' } });
    const { container } = renderLogin();
    submitCredentials(container);

    expect(await screen.findByTestId('current-path')).toHaveTextContent('/landowner');
    expect(login).toHaveBeenCalledWith({ email: 'person@example.test', password: 'password123' });
  });

  it.each([
    [{ code: 'invalid_credentials', message: 'private auth response' }],
    [{ code: 'email_not_confirmed', message: 'private auth response' }],
    [Object.assign(new TypeError('private network detail'), { status: 0 })],
  ])('shows a safe mapped message for authentication failures', async (error) => {
    login.mockRejectedValue(error);
    const { container } = renderLogin();
    submitCredentials(container);

    expect(await screen.findByText(parseSupabaseError(error))).toBeInTheDocument();
    expect(screen.queryByText(/private auth response|private network detail/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('current-path')).not.toBeInTheDocument();
  });
});
