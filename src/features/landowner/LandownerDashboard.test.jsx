import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LandownerDashboard } from './LandownerDashboard';
import { projectService } from '../../services/api/projectService';
import { packageService } from '../../services/api/packageService';
import { executionService } from '../../services/api/executionService';

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ profile: { full_name: 'أحمد' } }),
}));
vi.mock('../../services/api/projectService', () => ({
  projectService: { getMyProjects: vi.fn() },
}));
vi.mock('../../services/api/packageService', () => ({
  packageService: { getPackagesByProject: vi.fn() },
}));
vi.mock('../../services/api/executionService', () => ({
  executionService: { getMyExecutionPackages: vi.fn() },
}));

const project = { id: '1', title: 'فيلا سكنية', city: 'القاهرة', status: 'open_for_proposals' };

function renderPage() {
  render(
    <MemoryRouter>
      <LandownerDashboard />
    </MemoryRouter>
  );
}

describe('LandownerDashboard', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    projectService.getMyProjects.mockResolvedValue([project]);
    packageService.getPackagesByProject.mockResolvedValue([
      { id: 'a', status: 'open', proposals: [{ count: 3 }] },
      { id: 'b', status: 'draft', proposals: [{ count: 0 }] },
    ]);
    executionService.getMyExecutionPackages.mockResolvedValue([
      { project: { id: '1' }, milestones: [{ status: 'submitted_for_review' }] },
      { project: { id: 'other' }, milestones: [{ status: 'submitted_for_review' }] },
    ]);
  });

  afterEach(cleanup);

  it('shows a loading state', () => {
    projectService.getMyProjects.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByRole('status')).toBeTruthy();
  });

  it('shows projects with package and proposal summaries', async () => {
    renderPage();
    expect(await screen.findByText('فيلا سكنية')).toBeTruthy();
    expect(screen.getByText('حزم العمل: 2 • العروض المستلمة: 3')).toBeTruthy();
    expect(screen.getByText('مفتوح للعروض')).toBeTruthy();
    expect(screen.getByText('مراحل بانتظار المراجعة').nextSibling.textContent).toBe('1');
  });

  it('shows the empty state', async () => {
    projectService.getMyProjects.mockResolvedValue([]);
    executionService.getMyExecutionPackages.mockResolvedValue([]);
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
