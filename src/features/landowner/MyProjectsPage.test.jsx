import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MyProjectsPage } from './MyProjectsPage';
import { projectService } from '../../services/api/projectService';

vi.mock('../../services/api/projectService', () => ({
  projectService: { getMyProjects: vi.fn() },
}));

const projects = [
  { id: '1', title: 'فيلا سكنية', city: 'القاهرة', status: 'draft', created_at: '2026-11-01', project_packages: [{ count: 2 }] },
  { id: '2', title: 'عمارة الجيزة', city: 'الجيزة', status: 'open_for_proposals', created_at: '2026-11-05', project_packages: [{ count: 0 }] },
];

function renderPage() {
  render(
    <MemoryRouter>
      <MyProjectsPage />
    </MemoryRouter>
  );
}

describe('MyProjectsPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    projectService.getMyProjects.mockResolvedValue(projects);
  });

  afterEach(cleanup);

  it('shows a loading state', () => {
    projectService.getMyProjects.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByRole('status')).toBeTruthy();
  });

  it('lists every project with its status and package count', async () => {
    renderPage();
    expect(await screen.findByText('فيلا سكنية')).toBeTruthy();
    expect(screen.getByText('عمارة الجيزة')).toBeTruthy();
    expect(screen.getByText(/حزم العمل: 2/)).toBeTruthy();
    expect(screen.getAllByText('فتح المشروع')).toHaveLength(2);
  });

  it('filters the projects by status', async () => {
    renderPage();
    await screen.findByText('فيلا سكنية');
    fireEvent.change(screen.getByLabelText('تصفية بالحالة'), { target: { value: 'draft' } });
    expect(screen.getByText('فيلا سكنية')).toBeTruthy();
    expect(screen.queryByText('عمارة الجيزة')).toBeNull();
  });

  it('shows the empty state', async () => {
    projectService.getMyProjects.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('لم تقم بإضافة أي مشاريع بعد')).toBeTruthy();
  });

  it('shows an error and retries', async () => {
    projectService.getMyProjects.mockRejectedValueOnce(new Error('failed'));
    renderPage();
    expect(await screen.findByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByText('إعادة المحاولة'));
    expect(await screen.findByText('فيلا سكنية')).toBeTruthy();
  });
});
