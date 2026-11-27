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

  it('omits server-controlled status and decision metadata', async () => {
    const row = { id: 'change-1', status: 'submitted' };
    const single = vi.fn().mockResolvedValue({ data: row, error: null });
    const select = vi.fn(() => ({ single }));
    const insert = vi.fn(() => ({ select }));
    supabase.from.mockReturnValue({ insert });

    await expect(executionService.submitChangeRequest('package-1', {
      title: 'Adjustment', reason: 'Site condition', scope_change_description: 'Extra work',
      status: 'approved', decision_by: 'attacker', decided_at: '1900-01-01',
    })).resolves.toEqual(row);
    expect(supabase.from).toHaveBeenCalledWith('change_requests');
    expect(insert).toHaveBeenCalledWith({
      title: 'Adjustment', reason: 'Site condition', scope_change_description: 'Extra work',
      cost_impact: 0, time_impact_days: 0, package_id: 'package-1', requested_by: 'landowner-1',
    });
  });
});
