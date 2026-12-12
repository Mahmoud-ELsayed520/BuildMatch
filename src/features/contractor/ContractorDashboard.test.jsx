import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { getMyProposals } = vi.hoisted(() => ({ getMyProposals: vi.fn() }));
vi.mock('../../services/api/proposalService', () => ({
  proposalService: { getMyProposals },
}));

import { ContractorDashboard } from './ContractorDashboard';

describe('ContractorDashboard loading and error states', () => {
  beforeEach(() => getMyProposals.mockReset());

  it('shows an error and retries instead of presenting zero loaded statistics', async () => {
    getMyProposals
      .mockRejectedValueOnce({ code: 'network_error', message: 'network unavailable' })
      .mockResolvedValueOnce([]);

    render(
      <MemoryRouter>
        <ContractorDashboard />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText('العروض المقدمة')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));

    await waitFor(() => expect(getMyProposals).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(await screen.findByText('لم تقدم أي عروض بعد')).toBeInTheDocument();
  });
});
