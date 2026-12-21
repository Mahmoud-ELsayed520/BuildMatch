import { beforeEach, describe, expect, it, vi } from 'vitest';

const { supabase } = vi.hoisted(() => ({
  supabase: { auth: { getUser: vi.fn() }, from: vi.fn(), rpc: vi.fn() },
}));
vi.mock('../supabase/client', () => ({ supabase }));

import { proposalService } from './proposalService';

describe('proposalService write contracts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'contractor-1' } } });
  });

  it('retrieves proposals with their package, project, and BOQ through the package foreign key', async () => {
    const rows = [{
      id: 'proposal-1',
      contractor_id: 'contractor-1',
      package: {
        id: 'package-1',
        title: 'Concrete works',
        project: { title: 'Villa', city: 'Cairo' },
      },
      proposal_items: [{ id: 'item-1', item_description: 'Concrete', quantity: 2, unit: 'm3', unit_price: 5, total_price: 10 }],
    }];
    const order = vi.fn().mockResolvedValue({ data: rows, error: null });
    const eq = vi.fn(() => ({ order }));
    const select = vi.fn(() => ({ eq }));
    supabase.from.mockReturnValue({ select });

    await expect(proposalService.getMyProposals()).resolves.toEqual(rows);
    expect(supabase.from).toHaveBeenCalledWith('proposals');
    expect(select).toHaveBeenCalledWith('*, package:project_packages!proposals_package_id_fkey(*, project:projects(title, city)), proposal_items(*)');
    expect(eq).toHaveBeenCalledWith('contractor_id', 'contractor-1');
  });

  it('propagates proposal query errors instead of returning an empty list', async () => {
    const error = { code: 'PGRST201', message: 'Ambiguous relationship' };
    const order = vi.fn().mockResolvedValue({ data: null, error });
    const eq = vi.fn(() => ({ order }));
    const select = vi.fn(() => ({ eq }));
    supabase.from.mockReturnValue({ select });

    await expect(proposalService.getMyProposals()).rejects.toBe(error);
  });

  it('rejects a malformed proposals response instead of treating it as empty', async () => {
    const order = vi.fn().mockResolvedValue({ data: null, error: null });
    const eq = vi.fn(() => ({ order }));
    const select = vi.fn(() => ({ eq }));
    supabase.from.mockReturnValue({ select });

    await expect(proposalService.getMyProposals()).rejects.toThrow('Invalid contractor proposals response.');
  });

  it('submits proposal and BOQ together through the authenticated database RPC', async () => {
    const row = { id: 'proposal-2', contractor_id: 'contractor-1', status: 'submitted' };
    supabase.rpc.mockResolvedValue({ data: row, error: null });

    await expect(proposalService.submitProposalWithBoq('package-2', {
      total_price: 2500,
      currency: 'EGP',
      proposed_duration_days: 25,
      scope_summary: 'Complete the approved masonry scope.',
      payment_schedule_terms: '50 percent at start and balance at handover.',
      status: 'accepted',
      contractor_id: 'another-contractor',
    }, [{ item_description: 'Masonry', quantity: 10, unit: 'm2', unit_price: 250, total_price: 2500 }]))
      .resolves.toEqual(row);

    expect(supabase.rpc).toHaveBeenCalledWith('submit_proposal_with_boq', {
      p_package_id: 'package-2',
      p_proposal: {
        total_price: 2500,
        currency: 'EGP',
        proposed_duration_days: 25,
        scope_summary: 'Complete the approved masonry scope.',
        payment_schedule_terms: '50 percent at start and balance at handover.',
      },
      p_items: [{ item_description: 'Masonry', quantity: 10, unit: 'm2', unit_price: 250, total_price: 2500 }],
    });
  });

  it('surfaces proposal BOQ RPC errors', async () => {
    const error = { code: '42501' };
    supabase.rpc.mockResolvedValue({ data: null, error });

    await expect(proposalService.submitProposalWithBoq('package-2', {
      total_price: 100,
      proposed_duration_days: 25,
    }, [{
      item_description: 'Concrete',
      quantity: 1,
      unit: 'm3',
      unit_price: 100,
      total_price: 100,
    }])).rejects.toBe(error);
  });

  it('rejects an empty BOQ before calling the database RPC', async () => {
    await expect(proposalService.submitProposalWithBoq('package-2', {
      total_price: 0,
      proposed_duration_days: 25,
    }, [])).rejects.toMatchObject({ code: '23514' });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('rejects an invalid package ID before calling the database RPC', async () => {
    await expect(proposalService.submitProposalWithBoq('', {
      total_price: 100,
      proposed_duration_days: 25,
    }, [{
      item_description: 'Concrete',
      quantity: 1,
      unit: 'm3',
      unit_price: 100,
      total_price: 100,
    }])).rejects.toMatchObject({ code: '23514' });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('rejects invalid BOQ quantities before calling the database RPC', async () => {
    await expect(proposalService.submitProposalWithBoq('package-2', {
      total_price: 100,
      proposed_duration_days: 25,
    }, [{
      item_description: 'Concrete',
      quantity: -1,
      unit: 'm3',
      unit_price: 100,
      total_price: -100,
    }])).rejects.toMatchObject({ code: '23514' });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('rejects unauthenticated proposal submission', async () => {
    supabase.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await expect(proposalService.submitProposalWithBoq('package-2', {
      total_price: 100,
      proposed_duration_days: 25,
    }, [{
      item_description: 'Concrete',
      quantity: 1,
      unit: 'm3',
      unit_price: 100,
      total_price: 100,
    }])).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('maps duplicate proposal RPC conflicts safely', async () => {
    const duplicateError = { code: '23505', message: 'duplicate key value violates unique constraint' };
    supabase.rpc.mockResolvedValue({ data: null, error: duplicateError });
    await expect(proposalService.submitProposalWithBoq('package-2', {
      total_price: 100,
      proposed_duration_days: 25,
    }, [{
      item_description: 'Concrete',
      quantity: 1,
      unit: 'm3',
      unit_price: 100,
      total_price: 100,
    }])).rejects.toBe(duplicateError);
  });

  it('updates only documented proposal fields for the current contractor', async () => {
    const row = { id: 'proposal-1', total_price: 1200 };
    const single = vi.fn().mockResolvedValue({ data: row, error: null });
    const select = vi.fn(() => ({ single }));
    const eqContractor = vi.fn(() => ({ select }));
    const eqId = vi.fn(() => ({ eq: eqContractor }));
    const update = vi.fn(() => ({ eq: eqId }));
    supabase.from.mockReturnValue({ update });

    await expect(proposalService.updateMyProposal('proposal-1', {
      total_price: 1200, currency: 'USD', status: 'accepted', package_id: 'other-package',
      proposed_duration_days: 30,
    })).resolves.toEqual(row);
    expect(update).toHaveBeenCalledWith({ proposed_duration_days: 30 });
    expect(eqId).toHaveBeenCalledWith('id', 'proposal-1');
    expect(eqContractor).toHaveBeenCalledWith('contractor_id', 'contractor-1');
  });

  it('withdraws through the database RPC', async () => {
    const row = { id: 'proposal-1', status: 'withdrawn' };
    supabase.rpc.mockResolvedValue({ data: row, error: null });
    await expect(proposalService.withdrawProposal('proposal-1')).resolves.toEqual(row);
    expect(supabase.rpc).toHaveBeenCalledWith('withdraw_proposal', { p_proposal_id: 'proposal-1' });
  });
});
