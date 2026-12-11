import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/api/proposalService', () => ({ proposalService: { getProposalsForPackage: vi.fn() } }));

import { proposalService } from '../../services/api/proposalService';
import { ProposalDetailsModal } from './ProposalDetailsModal';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ProposalDetailsModal BOQ', () => {
  it('renders the BOQ rows already returned with the contractor proposal', () => {
    const proposal = {
      id: 'proposal-1',
      package_id: 'package-1',
      package: { title: 'Masonry package' },
      status: 'submitted',
      total_price: 1250,
      proposed_duration_days: 30,
      scope_summary: 'Complete the masonry work and finishing.',
      payment_schedule_terms: '50 percent at start and 50 percent at handover.',
      created_at: '2026-12-01T00:00:00Z',
      proposal_items: [{
        id: 'item-1',
        item_description: 'Concrete blocks',
        quantity: 25,
        unit: 'm2',
        unit_price: 50,
        total_price: 1250,
      }],
    };

    render(<ProposalDetailsModal proposal={proposal} onClose={vi.fn()} />);

    expect(screen.getByText('Concrete blocks')).toBeInTheDocument();
    expect(screen.getByText('25 m2')).toBeInTheDocument();
    expect(screen.getAllByRole('cell')[2].textContent).toContain('ج.م.');
    expect(proposalService.getProposalsForPackage).not.toHaveBeenCalled();
  });

  it('renders a clear empty state when a legacy proposal has no BOQ rows', () => {
    const proposal = {
      id: 'proposal-2', package_id: 'package-2', package: { title: 'Old package' },
      status: 'submitted', total_price: 1, proposed_duration_days: 1,
      scope_summary: 'Legacy proposal scope.', payment_schedule_terms: 'Payment due at completion.',
      created_at: '2026-12-01T00:00:00Z', proposal_items: [],
    };

    render(<ProposalDetailsModal proposal={proposal} onClose={vi.fn()} />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
