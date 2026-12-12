import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { useAuth } = vi.hoisted(() => ({ useAuth: vi.fn() }));
vi.mock('../../hooks/useAuth', () => ({ useAuth }));

import { Sidebar } from './Sidebar';

function renderSidebar(path) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Sidebar />
    </MemoryRouter>,
  );
}

const activeLinkText = () =>
  screen
    .getAllByRole('link')
    .filter((link) => link.getAttribute('aria-current') === 'page')
    .map((link) => link.textContent);

describe('Sidebar landowner navigation', () => {
  beforeEach(() => {
    useAuth.mockReturnValue({ isLandowner: true, isContractor: false, isAdmin: false });
  });

  it('activates only My Projects on the projects list', () => {
    renderSidebar('/landowner/projects');
    expect(activeLinkText()).toEqual(['مشاريعي']);
  });

  it('activates only the new project link on the create page', () => {
    renderSidebar('/landowner/projects/new');
    expect(activeLinkText()).toEqual(['نشر مشروع جديد']);
  });

  it('does not activate My Projects on a project details page', () => {
    renderSidebar('/landowner/projects/abc');
    expect(screen.getByText('مشاريعي').closest('a').getAttribute('aria-current')).toBeNull();
  });

  it('does not activate My Projects on the project edit page', () => {
    renderSidebar('/landowner/projects/abc/edit');
    expect(screen.getByText('مشاريعي').closest('a').getAttribute('aria-current')).toBeNull();
  });

  it('offers the contractor directory to landowners', () => {
    renderSidebar('/landowner');
    expect(screen.getByRole('link', { name: 'دليل المقاولين' })).toHaveAttribute('href', '/contractors');
  });
});

describe('Sidebar admin navigation', () => {
  beforeEach(() => {
    useAuth.mockReturnValue({ isLandowner: false, isContractor: false, isAdmin: true });
  });

  it('offers and activates the reports queue for administrators', () => {
    renderSidebar('/admin/reports');
    expect(screen.getByRole('link', { name: 'بلاغات المستخدمين' })).toHaveAttribute('href', '/admin/reports');
    expect(activeLinkText()).toEqual(['بلاغات المستخدمين']);
  });
});
