import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { getMyProposals } = vi.hoisted(() => ({ getMyProposals: vi.fn() }));
vi.mock('../../services/api/proposalService', () => ({
  proposalService: { getMyProposals },
}));

import { ContractorDashboard } from './ContractorDashboard';

describe('ContractorDashboard loading and error states', () => {
  beforeEach(() => {
    getMyProposals.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => vi.restoreAllMocks());

  it('renders the dashboard proposal data after a successful load', async () => {
    getMyProposals.mockResolvedValue([{
      id: 'proposal-1',
      status: 'submitted',
      package: { title: 'Concrete package' },
      total_price: 1200,
      proposed_duration_days: 30,
    }]);

    render(
      <MemoryRouter>
        <ContractorDashboard />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Concrete package')).toBeInTheDocument();
    expect(screen.getByText('العروض المقدمة').parentElement).toHaveTextContent('1');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows an error and retries instead of presenting zero loaded statistics', async () => {
    getMyProposals
      .mockRejectedValueOnce({ code: 'network_error', message: 'network unavailable' })
      .mockResolvedValueOnce([]);

    render(
      <MemoryRouter>
        <ContractorDashboard />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('حدث خطأ أثناء معالجة الطلب');
    expect(screen.queryByText('العروض المقدمة')).not.toBeInTheDocument();
    expect(console.error).toHaveBeenCalledWith(
      'Failed to load contractor dashboard proposals',
      expect.objectContaining({ code: 'network_error' }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));

    await waitFor(() => expect(getMyProposals).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(await screen.findByText('لم تقدم أي عروض بعد')).toBeInTheDocument();
  });
});
