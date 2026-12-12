import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const { useAuth } = vi.hoisted(() => ({ useAuth: vi.fn() }));
vi.mock('../../hooks/useAuth', () => ({ useAuth }));

import { Navbar } from './Navbar';

function CurrentPath() {
  const location = useLocation();
  return <div data-testid="current-path">{location.pathname}</div>;
}

function renderNavbar(auth, initialPath = '/') {
  useAuth.mockReturnValue(auth);
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Navbar />
      <Routes>
        <Route path="*" element={<CurrentPath />} />
      </Routes>
    </MemoryRouter>,
  );
}

const signedOut = {
  user: null,
  profile: null,
  logout: vi.fn(),
  isLandowner: false,
  isContractor: false,
  isAdmin: false,
};

const signedIn = (overrides = {}) => ({
  user: { email: 'person@example.com' },
  profile: { full_name: 'Test User' },
  logout: vi.fn().mockResolvedValue(undefined),
  isLandowner: false,
  isContractor: false,
  isAdmin: false,
  ...overrides,
});

function clickLogo() {
  fireEvent.click(screen.getByRole('link', { name: 'BuildMatch' }));
}

describe('Navbar logo navigation', () => {
  beforeEach(() => vi.clearAllMocks());

  it('takes a guest to the public home route', () => {
    renderNavbar(signedOut, '/login');
    clickLogo();
    expect(screen.getByTestId('current-path')).toHaveTextContent('/');
  });

  it('takes an authenticated landowner to the landowner dashboard', () => {
    renderNavbar(signedIn({ isLandowner: true }));
    clickLogo();
    expect(screen.getByTestId('current-path')).toHaveTextContent('/landowner');
  });

  it('shows the authenticated landowner contractor directory link', () => {
    renderNavbar(signedIn({ isLandowner: true }));
    expect(screen.getByRole('link', { name: 'دليل المقاولين' })).toHaveAttribute('href', '/contractors');
  });

  it('takes an authenticated contractor to the contractor dashboard', () => {
    renderNavbar(signedIn({ isContractor: true }));
    clickLogo();
    expect(screen.getByTestId('current-path')).toHaveTextContent('/contractor');
  });

  it('takes an authenticated admin to the admin dashboard', () => {
    renderNavbar(signedIn({ isAdmin: true }));
    clickLogo();
    expect(screen.getByTestId('current-path')).toHaveTextContent('/admin');
  });

  it('gives admin precedence when role flags overlap', () => {
    renderNavbar(signedIn({ isAdmin: true, isContractor: true, isLandowner: true }));
    clickLogo();
    expect(screen.getByTestId('current-path')).toHaveTextContent('/admin');
  });

  it('uses the public home route when the authenticated profile has no resolved role', () => {
    renderNavbar(signedIn({ profile: null }), '/login');
    clickLogo();
    expect(screen.getByTestId('current-path')).toHaveTextContent('/');
  });

  it('preserves dashboard navigation and logout behavior', async () => {
    const auth = signedIn({ isContractor: true });
    const { container } = renderNavbar(auth);

    fireEvent.click(container.querySelector('a[href="/contractor"]'));
    expect(screen.getByTestId('current-path')).toHaveTextContent('/contractor');

    fireEvent.click(container.querySelector('button'));
    await waitFor(() => expect(auth.logout).toHaveBeenCalledOnce());
    expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
  });

  it('returns to login even if provider logout fails', async () => {
    const auth = signedIn({ isLandowner: true, logout: vi.fn().mockRejectedValue(new Error('network unavailable')) });
    const { container } = renderNavbar(auth);

    fireEvent.click(container.querySelector('button'));

    await waitFor(() => expect(screen.getByTestId('current-path')).toHaveTextContent('/login'));
  });
});
