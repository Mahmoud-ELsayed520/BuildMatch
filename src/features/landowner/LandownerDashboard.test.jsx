import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LandownerDashboard } from './LandownerDashboard';
import { projectService } from '../../services/api/projectService';
import { packageService } from '../../services/api/packageService';
import { executionService } from '../../services/api/executionService';
import { proposalService } from '../../services/api/proposalService';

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
  executionService: { getMilestones: vi.fn(), getChangeRequests: vi.fn() },
}));
vi.mock('../../services/api/proposalService', () => ({
  proposalService: { getProposalsForPackage: vi.fn() },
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
      { id: 'a', title: 'الخرسانة', project_id: '1', status: 'open', proposals: [{ count: 3 }] },
      { id: 'b', title: 'المباني', project_id: '1', status: 'in_progress', proposals: [{ count: 0 }] },
    ]);
    proposalService.getProposalsForPackage.mockResolvedValue([
      { id: 'p1', submitted_at: '2026-11-20', contractor: { business_name: 'شركة أساس' } },
    ]);
    executionService.getMilestones.mockResolvedValue([
      { id: 'm1', title: 'القواعد', status: 'submitted_for_review', progress_updates: [] },
    ]);
    executionService.getChangeRequests.mockResolvedValue([
      { id: 'c1', package_id: 'b', title: 'زيادة حديد', status: 'submitted', cost_impact: 50000, time_impact_days: 7, created_at: '2026-11-25' },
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
    expect(screen.getAllByText('مفتوح للعروض').length).toBeGreaterThan(0);
    expect(screen.getByText('مراحل بانتظار المراجعة').nextSibling.textContent).toBe('1');
  });

  it('shows pending decisions and recent activity', async () => {
    renderPage();
    expect(await screen.findByText('طلب تغيير بانتظار قرارك')).toBeTruthy();
    expect(screen.getByText('مرحلة جاهزة للمراجعة')).toBeTruthy();
    expect(screen.getByText('عرض من شركة أساس')).toBeTruthy();
    expect(screen.getByText('طلب تغيير: زيادة حديد')).toBeTruthy();
    expect(executionService.getMilestones).toHaveBeenCalledTimes(1);
    expect(executionService.getMilestones).toHaveBeenCalledWith('b');
  });

  it('links to all projects only when there are more than three', async () => {
    projectService.getMyProjects.mockResolvedValue([1, 2, 3, 4].map((id) => ({ ...project, id: String(id), title: `مشروع ${id}` })));
    renderPage();
    expect(await screen.findByText('مشروع 1')).toBeTruthy();
    expect(screen.queryByText('مشروع 4')).toBeNull();
    expect(screen.getByText('عرض كل المشاريع')).toBeTruthy();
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
