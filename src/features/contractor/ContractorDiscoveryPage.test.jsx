import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { getMyProfile, getMyProposals, getPublishedProjects, useAuth } = vi.hoisted(() => ({
  getMyProfile: vi.fn(),
  getMyProposals: vi.fn(),
  getPublishedProjects: vi.fn(),
  useAuth: vi.fn(),
}));

vi.mock('../../hooks/useAuth', () => ({ useAuth }));
vi.mock('../../services/api/contractorService', () => ({
  contractorService: { getMyProfile },
}));
vi.mock('../../services/api/projectService', () => ({
  projectService: { getPublishedProjects },
}));
vi.mock('../../services/api/proposalService', () => ({
  proposalService: { getMyProposals },
}));
vi.mock('./ProposalBuilderModal', () => ({ ProposalBuilderModal: () => null }));

import { ContractorDiscoveryPage } from './ContractorDiscoveryPage';

const projects = [{
  id: 'project-1',
  title: 'Villa',
  city: 'Cairo',
  district: 'New Cairo',
  land_area_sqm: 250,
  floors_count: 2,
  construction_type: 'concrete_skeleton',
  project_packages: [{
    id: 'package-1',
    title: 'Concrete package',
    category: 'concrete_skeleton',
    description: 'Concrete works',
    scope_of_work: 'Foundations and frame',
    status: 'open',
  }],
}];

describe('ContractorDiscoveryPage proposal state', () => {
  beforeEach(() => {
    getMyProfile.mockReset().mockResolvedValue({
      verification_status: 'approved',
      specializations: ['concrete_skeleton'],
    });
    getMyProposals.mockReset().mockResolvedValue([]);
    getPublishedProjects.mockReset().mockResolvedValue(projects);
    useAuth.mockReset().mockReturnValue({ user: { id: 'contractor-1' }, isContractor: true });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => vi.restoreAllMocks());

  it('marks a package as applied when a matching active proposal loads', async () => {
    getMyProposals.mockResolvedValue([{
      id: 'proposal-1',
      package_id: 'package-1',
      status: 'submitted',
    }]);

    render(
      <MemoryRouter>
        <ContractorDiscoveryPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('قدّمت عرضاً')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'عرض التفاصيل' }));
    expect(await screen.findByText(/لديك عرض قائم على هذه الحزمة/)).toBeInTheDocument();
  });

  it('keeps projects visible but does not confirm an application when proposal loading fails', async () => {
    getMyProposals.mockRejectedValue({
      code: 'PGRST201',
      message: 'Ambiguous relationship',
    });

    render(
      <MemoryRouter>
        <ContractorDiscoveryPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('تعذر تحميل العروض السابقة؛ لا نعرض حالة التقديم كحالة مؤكدة.')).toBeInTheDocument();
    expect(screen.getByText('Concrete package')).toBeInTheDocument();
    expect(screen.queryByText('قدّمت عرضاً')).not.toBeInTheDocument();
    expect(console.error).toHaveBeenCalledWith(
      'Failed to verify existing contractor proposals in discovery',
      expect.objectContaining({ code: 'PGRST201' }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'عرض التفاصيل' }));
    expect(await screen.findByText(/تعذر تأكيد حالة التوثيق أو العروض الحالية/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'تقديم عرض' })).toBeDisabled();
  });
});
