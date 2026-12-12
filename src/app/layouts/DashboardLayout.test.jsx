import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { useAuth } = vi.hoisted(() => ({ useAuth: vi.fn() }));
vi.mock('../../hooks/useAuth', () => ({ useAuth }));

import { DashboardLayout } from './DashboardLayout';

describe('DashboardLayout mobile navigation', () => {
  beforeEach(() => {
    useAuth.mockReturnValue({
      user: null,
      profile: null,
      logout: vi.fn(),
      isLandowner: true,
      isContractor: false,
      isAdmin: false,
    });
  });

  it('opens the navigation drawer and closes it with Escape', () => {
    render(
      <MemoryRouter initialEntries={['/landowner']}>
        <DashboardLayout />
      </MemoryRouter>,
    );

    const menuButton = screen.getByRole('button', { name: 'القائمة' });
    const sidebar = document.getElementById('dashboard-navigation');

    expect(menuButton).toHaveAttribute('aria-expanded', 'false');
    expect(sidebar).toHaveClass('hidden');

    fireEvent.click(menuButton);
    expect(menuButton).toHaveAttribute('aria-expanded', 'true');
    expect(sidebar).toHaveClass('fixed');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menuButton).toHaveAttribute('aria-expanded', 'false');
    expect(sidebar).toHaveClass('hidden');
  });

  it('closes the drawer after navigating to a sidebar route', () => {
    render(
      <MemoryRouter initialEntries={['/landowner']}>
        <DashboardLayout />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'القائمة' }));
    fireEvent.click(screen.getByRole('link', { name: 'مشاريعي' }));

    expect(screen.getByRole('button', { name: 'القائمة' })).toHaveAttribute('aria-expanded', 'false');
  });
});
