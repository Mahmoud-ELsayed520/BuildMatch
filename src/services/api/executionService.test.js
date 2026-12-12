import { beforeEach, describe, expect, it, vi } from 'vitest';

const { supabase } = vi.hoisted(() => ({
  supabase: { rpc: vi.fn(), auth: { getUser: vi.fn() }, from: vi.fn() },
}));
vi.mock('../supabase/client', () => ({ supabase }));

import { executionService } from './executionService';

describe('executionService.updateMilestoneStatus', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('uses the status RPC and passes only status workflow inputs', async () => {
    const updated = { id: 'milestone-1', status: 'rework_required' };
    supabase.rpc.mockResolvedValue({ data: updated, error: null });

    await expect(executionService.updateMilestoneStatus('milestone-1', 'rework_required', 'Fix the joint.')).resolves.toEqual(updated);
    expect(supabase.rpc).toHaveBeenCalledWith('update_milestone_status', {
      p_milestone_id: 'milestone-1',
      p_status: 'rework_required',
      p_rework_notes: 'Fix the joint.',
    });
  });

  it('preserves an intentional empty note and normalizes omitted notes to null', async () => {
    supabase.rpc.mockResolvedValue({ data: {}, error: null });
    await executionService.updateMilestoneStatus('milestone-1', 'approved', '');
    expect(supabase.rpc.mock.calls[0][1].p_rework_notes).toBe('');
    await executionService.updateMilestoneStatus('milestone-1', 'in_progress');
    expect(supabase.rpc.mock.calls[1][1].p_rework_notes).toBeNull();
  });

  it('rejects unsupported targets before making a request', async () => {
    await expect(executionService.updateMilestoneStatus('milestone-1', 'pending')).rejects.toThrow(/Unsupported milestone status/);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('propagates Supabase RPC errors', async () => {
    const error = new Error('not authorized');
    supabase.rpc.mockResolvedValue({ data: null, error });
    await expect(executionService.updateMilestoneStatus('milestone-1', 'approved')).rejects.toBe(error);
  });
});

describe('executionService.submitChangeRequest', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'landowner-1' } } });
  });

  describe('executionService milestone lifecycle', () => {
    beforeEach(() => vi.clearAllMocks());

    it('creates milestones through the owner RPC', async () => {
      const milestone = { id: 'milestone-1', status: 'pending' };
      supabase.rpc.mockResolvedValue({ data: milestone, error: null });

      await expect(executionService.createMilestone('package-1', {
        title: 'Foundation',
        description: 'Complete the foundation work',
        sequenceOrder: 1,
        dueDate: '2027-01-01',
        paymentPercentage: 25,
        paymentAmount: 50000,
      })).resolves.toEqual(milestone);

      expect(supabase.rpc).toHaveBeenCalledWith('create_milestone', {
        p_package_id: 'package-1',
        p_title: 'Foundation',
        p_description: 'Complete the foundation work',
        p_sequence_order: 1,
        p_due_date: '2027-01-01',
        p_payment_percentage: 25,
        p_payment_amount: 50000,
      });
    });

    it('submits progress atomically through the database RPC', async () => {
      supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'contractor-1' } } });
      supabase.rpc.mockResolvedValue({ data: { id: 'milestone-1', status: 'submitted_for_review' }, error: null });

      await executionService.submitProgressUpdate('milestone-1', {
        notes: 'Foundation work completed',
        percentage: 45,
        photos: ['package-1/milestone-1/photo.jpg'],
      });

      expect(supabase.rpc).toHaveBeenCalledWith('submit_milestone_progress', {
        p_milestone_id: 'milestone-1',
        p_notes: 'Foundation work completed',
        p_percentage: 45,
        p_photos: ['package-1/milestone-1/photo.jpg'],
      });
    });

    describe('executionService.decideChangeRequest', () => {
      beforeEach(() => { vi.clearAllMocks(); });

      it('preserves the decision RPC contract and returns its result', async () => {
        const result = { success: true, status: 'rejected' };
        supabase.rpc.mockResolvedValue({ data: result, error: null });

        await expect(executionService.decideChangeRequest('change-1', 'rejected', 'Not agreed')).resolves.toEqual(result);
        expect(supabase.rpc).toHaveBeenCalledWith('decide_change_request', {
          p_request_id: 'change-1',
          p_decision: 'rejected',
          p_notes: 'Not agreed',
        });
      });

      it('propagates the completed-package SQLSTATE unchanged', async () => {
        const error = { code: 'BM001', message: 'internal database detail' };
        supabase.rpc.mockResolvedValue({ data: null, error });

        await expect(executionService.decideChangeRequest('change-1', 'approved')).rejects.toBe(error);
      });
    });
  });

  it('submits through the audited RPC and omits server-controlled status metadata', async () => {
    const row = { id: 'change-1', status: 'submitted' };
    supabase.rpc.mockResolvedValue({ data: row, error: null });

    await expect(executionService.submitChangeRequest('package-1', {
      title: 'Adjustment', reason: 'Site condition', scope_change_description: 'Extra work',
      status: 'approved', decision_by: 'attacker', decided_at: '1900-01-01',
    })).resolves.toEqual(row);
    expect(supabase.rpc).toHaveBeenCalledWith('submit_change_request', {
      p_package_id: 'package-1',
      p_title: 'Adjustment',
      p_reason: 'Site condition',
      p_scope_change_description: 'Extra work',
      p_cost_impact: 0,
      p_time_impact_days: 0,
    });
  });
});
