import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getMyProjects: vi.fn(),
  getPackagesByProject: vi.fn(),
  getProposalsForPackage: vi.fn(),
  getMilestones: vi.fn(),
  getChangeRequests: vi.fn(),
}));

vi.mock('../../services/api/projectService', () => ({
  projectService: { getMyProjects: mocks.getMyProjects },
}));
vi.mock('../../services/api/packageService', () => ({
  packageService: { getPackagesByProject: mocks.getPackagesByProject },
}));
vi.mock('../../services/api/proposalService', () => ({
  proposalService: { getProposalsForPackage: mocks.getProposalsForPackage },
}));
vi.mock('../../services/api/executionService', () => ({
  executionService: {
    getMilestones: mocks.getMilestones,
    getChangeRequests: mocks.getChangeRequests,
  },
}));

import { getDashboardData } from './dashboardData';

describe('landowner dashboard partial loading', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps project data when package execution detail requests fail', async () => {
    mocks.getMyProjects.mockResolvedValue([
      { id: 'project-1', title: 'فيلا', city: 'القاهرة', status: 'open_for_proposals' },
    ]);
    mocks.getPackagesByProject.mockResolvedValue([
      { id: 'package-1', title: 'الأساسات', status: 'in_progress', proposals: [{ count: 0 }] },
    ]);
    mocks.getMilestones.mockRejectedValue({ code: '42501', message: 'private' });
    mocks.getChangeRequests.mockRejectedValue({ code: '42501', message: 'private' });

    await expect(getDashboardData()).resolves.toEqual({
      projects: [{
        id: 'project-1',
        title: 'فيلا',
        city: 'القاهرة',
        status: 'open_for_proposals',
        packages: [{
          id: 'package-1',
          title: 'الأساسات',
          status: 'in_progress',
          proposals: [{ count: 0 }],
        }],
      }],
      reviews: [],
      changes: [],
      activities: [],
    });
  });

  it('keeps projects visible when package loading fails for one project', async () => {
    mocks.getMyProjects.mockResolvedValue([
      { id: 'project-1', title: 'فيلا', city: 'القاهرة', status: 'open_for_proposals' },
    ]);
    mocks.getPackagesByProject.mockRejectedValue({ code: '42501', message: 'private' });

    await expect(getDashboardData()).resolves.toEqual({
      projects: [{
        id: 'project-1',
        title: 'فيلا',
        city: 'القاهرة',
        status: 'open_for_proposals',
        packages: [],
      }],
      reviews: [],
      changes: [],
      activities: [],
    });
  });
});
