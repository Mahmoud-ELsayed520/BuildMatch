import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const { contractorService } = vi.hoisted(() => ({
  contractorService: {
    getDirectoryContractors: vi.fn(),
    getPublicProfile: vi.fn(),
    getPublicReviews: vi.fn(),
  },
}));

vi.mock('../../services/api/contractorService', () => ({ contractorService }));
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'landowner-1' } }),
}));

import { ContractorDirectoryPage } from './ContractorDirectoryPage';
import { PublicContractorProfilePage } from './PublicContractorProfilePage';

function renderDirectory() {
  return render(
    <MemoryRouter initialEntries={['/contractors']}>
      <Routes>
        <Route path="/contractors" element={<ContractorDirectoryPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ContractorDirectoryPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    contractorService.getDirectoryContractors.mockResolvedValue({
      contractors: [{
        id: 'contractor-1',
        business_name: 'Build Co',
        bio: 'Residential construction',
        city: 'Cairo',
        years_of_experience: 12,
        specializations: ['masonry'],
      }],
      total: 1,
    });
    contractorService.getPublicReviews.mockResolvedValue([]);
  });

  afterEach(() => {
    cleanup();
  });

  it('shows verified directory data and submits filters to the service', async () => {
    renderDirectory();

    expect(await screen.findByRole('heading', { name: 'Build Co' })).toBeInTheDocument();
    expect(screen.getByText('Cairo')).toBeInTheDocument();
    expect(screen.getAllByText('أعمال المباني').length).toBeGreaterThan(1);

    fireEvent.change(screen.getByLabelText('اسم المقاول'), { target: { value: 'Build' } });
    fireEvent.change(screen.getByLabelText('المدينة'), { target: { value: 'Cairo' } });
    fireEvent.change(screen.getByLabelText('التخصص'), { target: { value: 'masonry' } });
    fireEvent.click(screen.getByRole('button', { name: /بحث/ }));

    expect(await screen.findByText('1 مقاول معتمد')).toBeInTheDocument();
    expect(contractorService.getDirectoryContractors).toHaveBeenLastCalledWith({
      search: 'Build',
      city: 'Cairo',
      specialization: 'masonry',
      page: 1,
      pageSize: 20,
    });
  });

  it('distinguishes a truly empty directory from a filtered empty result', async () => {
    contractorService.getDirectoryContractors.mockResolvedValue({ contractors: [], total: 0 });
    renderDirectory();
    expect(await screen.findByText('لا يوجد مقاولون معتمدون للعرض حالياً')).toBeInTheDocument();
  });

  it('shows a retryable load error without exposing server diagnostics', async () => {
    contractorService.getDirectoryContractors
      .mockRejectedValueOnce(new Error('private database details'))
      .mockResolvedValueOnce({ contractors: [], total: 0 });
    renderDirectory();

    expect(await screen.findByRole('alert')).toHaveTextContent('حدث خطأ أثناء معالجة الطلب');
    expect(screen.getByRole('alert')).not.toHaveTextContent('private database details');
    fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByText('لا يوجد مقاولون معتمدون للعرض حالياً')).toBeInTheDocument();
  });

  it('renders only the public contractor profile fields', async () => {
    contractorService.getPublicProfile.mockResolvedValue({
      id: 'contractor-1',
      business_name: 'Build Co',
      bio: 'Residential construction',
      city: 'Cairo',
      years_of_experience: 12,
      specializations: ['masonry'],
      portfolio_items: ['Foundation project'],
    });
    contractorService.getPublicReviews.mockResolvedValue([{
      id: 'review-1',
      reviewer_id: 'landowner-2',
      contractor_id: 'contractor-1',
      rating_overall: 5,
      rating_quality: 5,
      rating_punctuality: 4,
      rating_communication: 5,
      comment: 'عمل متقن',
      created_at: '2026-12-01T00:00:00.000Z',
    }]);

    render(
      <MemoryRouter initialEntries={['/contractors/contractor-1']}>
        <Routes>
          <Route path="/contractors/:contractorId" element={<PublicContractorProfilePage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect((await screen.findAllByRole('heading', { name: 'Build Co' })).length).toBe(2);
    expect(screen.getByText('Foundation project')).toBeInTheDocument();
    expect(await screen.findByText('التقييم العام: 5 من 5')).toBeInTheDocument();
    expect(screen.getByText('عمل متقن')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'الإبلاغ عن التقييم' })).toBeInTheDocument();
    expect(screen.queryByText(/phone|verification_notes/i)).toBeNull();
  });
});
