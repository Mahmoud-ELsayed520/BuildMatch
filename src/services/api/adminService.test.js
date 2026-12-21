import { beforeEach, describe, expect, it, vi } from 'vitest';

const { from, getUser, supabase } = vi.hoisted(() => {
  const supabase = { from: vi.fn(), rpc: vi.fn(), auth: { getUser: vi.fn() } };
  return { from: supabase.from, getUser: supabase.auth.getUser, supabase };
});

vi.mock('../supabase/client', () => ({ supabase }));

import { adminService } from './adminService';

function chainableResult(result) {
  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    ilike: vi.fn(() => chain),
    or: vi.fn(() => chain),
    order: vi.fn(() => chain),
    range: vi.fn().mockResolvedValue(result),
  };
  return chain;
}

describe('adminService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads persisted dashboard metrics and scoped activity through one RPC', async () => {
    const metrics = {
      counts: {
        totalUsers: 4,
        totalLandowners: 1,
        totalContractors: 2,
        pendingVerifications: 1,
        approvedContractors: 1,
        rejectedVerifications: 0,
        totalProjects: 2,
        openProjects: 1,
        projectsInProgress: 0,
        completedProjects: 1,
        pendingReports: 0,
        investigatingReports: 0,
        resolvedReports: 0,
        dismissedReports: 0,
      },
      recentActivity: [],
    };
    supabase.rpc.mockResolvedValue({ data: metrics, error: null });

    await expect(adminService.getPlatformStats()).resolves.toEqual(metrics);
    expect(supabase.rpc).toHaveBeenCalledWith('admin_get_dashboard_metrics');
    expect(from).not.toHaveBeenCalled();
  });

  it('does not turn failed or malformed dashboard metrics into zero counts', async () => {
    const databaseError = { code: '42501', message: 'private permission details' };
    supabase.rpc.mockResolvedValue({ data: null, error: databaseError });
    await expect(adminService.getPlatformStats()).rejects.toBe(databaseError);

    supabase.rpc.mockResolvedValue({
      data: { counts: { totalUsers: 0 }, recentActivity: [] },
      error: null,
    });
    await expect(adminService.getPlatformStats()).rejects.toThrow('Invalid dashboard metrics response.');
  });

  it('loads paginated filtered users', async () => {
    supabase.rpc.mockResolvedValue({
      data: {
        users: [{ id: 'u1', full_name: 'أحمد', role: 'landowner', email: 'ahmed@example.com' }],
        total: 1,
        page: 1,
        pageSize: 20,
      },
      error: null,
    });

    await expect(adminService.getUsers({
      search: 'أحمد',
      role: 'landowner',
      verificationStatus: 'approved',
      page: 1,
      pageSize: 20,
    })).resolves.toEqual({
      users: [{ id: 'u1', full_name: 'أحمد', role: 'landowner', email: 'ahmed@example.com' }],
      total: 1,
      page: 1,
      pageSize: 20,
    });
    expect(supabase.rpc).toHaveBeenCalledWith('admin_list_users', {
      p_search: 'أحمد',
      p_role: 'landowner',
      p_verification_status: 'approved',
      p_page: 1,
      p_page_size: 20,
    });
  });

  it('loads paginated filtered projects', async () => {
    const chain = chainableResult({
      data: [{ id: 'p1', title: 'مشروع التجمع', status: 'open_for_proposals' }],
      count: 1,
      error: null,
    });
    from.mockReturnValue(chain);

    await expect(adminService.getProjects({
      search: 'التجمع',
      status: 'open_for_proposals',
      page: 2,
      pageSize: 20,
    })).resolves.toEqual({
      projects: [{ id: 'p1', title: 'مشروع التجمع', status: 'open_for_proposals' }],
      total: 1,
      page: 2,
      pageSize: 20,
    });
  });

  it('loads project packages with proposal counts through the package foreign key', async () => {
    const project = {
      id: 'project-1',
      project_packages: [{ id: 'package-1', proposals: [{ count: 2 }] }],
    };
    const query = {
      select: vi.fn(),
      eq: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({ data: project, error: null }),
    };
    query.select.mockReturnValue(query);
    query.eq.mockReturnValue(query);
    from.mockReturnValue(query);

    await expect(adminService.getProjectById('project-1')).resolves.toEqual(project);
    expect(query.select).toHaveBeenCalledWith(
      '*, profiles(full_name, phone, city), project_packages(*, assigned_contractor:contractor_profiles(business_name, verification_status), proposals!proposals_package_id_fkey(count))'
    );
    expect(query.eq).toHaveBeenCalledWith('id', 'project-1');
  });

  it('loads paginated redacted-safe audit records', async () => {
    const chain = chainableResult({
      data: [{
        id: 'l1',
        action: 'ADMIN_VERIFY_CONTRACTOR',
        entity_type: 'contractor_profiles',
        entity_id: 'c1',
        details: { decision: 'approved' },
      }],
      count: 1,
      error: null,
    });
    from.mockReturnValue(chain);

    await expect(adminService.getAuditLogs({
      action: 'ADMIN_VERIFY_CONTRACTOR',
      search: 'contractor',
      page: 1,
      pageSize: 20,
    })).resolves.toMatchObject({
      logs: [expect.objectContaining({ action: 'ADMIN_VERIFY_CONTRACTOR' })],
      total: 1,
    });
  });

  it('uses the existing verification RPC for decisions', async () => {
    supabase.rpc.mockResolvedValue({ data: { success: true }, error: null });

    await expect(adminService.verifyContractor('c1', 'approved', 'تمت المراجعة'))
      .resolves.toEqual({ success: true });
    expect(supabase.rpc).toHaveBeenCalledWith('admin_verify_contractor', {
      p_contractor_id: 'c1',
      p_decision: 'approved',
      p_notes: 'تمت المراجعة',
    });
  });

  it('loads private verification queue data through the admin-only RPC', async () => {
    const rows = [{
      id: 'contractor-1',
      verification_notes: 'private admin note',
      verification_documents: [],
    }];
    supabase.rpc.mockResolvedValue({ data: rows, error: null });

    await expect(adminService.getPendingVerifications()).resolves.toEqual(rows);
    expect(supabase.rpc).toHaveBeenCalledWith('admin_get_pending_verifications');
  });

  it('loads a user and private contractor details through the admin-only RPC', async () => {
    const user = {
      id: 'contractor-1',
      contractor_profiles: { verification_notes: 'private admin note' },
      verification_documents: [],
    };
    supabase.rpc.mockResolvedValue({ data: user, error: null });

    await expect(adminService.getUserById('contractor-1')).resolves.toEqual(user);
    expect(supabase.rpc).toHaveBeenCalledWith('admin_get_user_by_id', {
      p_user_id: 'contractor-1',
    });
  });

  it('loads reports with status, reason search, and pagination filters', async () => {
    const chain = chainableResult({
      data: [{ id: 'r1', status: 'pending', reason: 'Missing details' }],
      count: 1,
      error: null,
    });
    from.mockReturnValue(chain);

    await expect(adminService.getReports({
      status: 'pending',
      search: 'details',
      page: 2,
      pageSize: 10,
    })).resolves.toMatchObject({
      reports: [expect.objectContaining({ id: 'r1' })],
      total: 1,
      page: 2,
      pageSize: 10,
    });
    expect(from).toHaveBeenCalledWith('reports');
    expect(chain.eq).toHaveBeenCalledWith('status', 'pending');
    expect(chain.ilike).toHaveBeenCalledWith('reason', '%details%');
    expect(chain.range).toHaveBeenCalledWith(10, 19);
  });

  it('records the current admin and timestamp when resolving a report', async () => {
    const updatedReport = {
      success: true,
      id: 'r1',
      status: 'resolved',
      admin_notes: 'Reviewed',
      resolved_by: 'admin-1',
      resolved_at: '2026-12-12T00:00:00.000Z',
    };
    supabase.rpc.mockResolvedValue({ data: updatedReport, error: null });

    await expect(adminService.updateReport('r1', {
      status: 'resolved',
      adminNotes: '  Reviewed  ',
    })).resolves.toEqual(updatedReport);
    expect(supabase.rpc).toHaveBeenCalledWith('resolve_admin_report', {
      p_report_id: 'r1',
      p_status: 'resolved',
      p_admin_notes: 'Reviewed',
    });
    expect(from).not.toHaveBeenCalled();
  });

  it('rejects unsupported report statuses before querying', async () => {
    await expect(adminService.updateReport('r1', { status: 'deleted' }))
      .rejects.toThrow(TypeError);
    expect(from).not.toHaveBeenCalled();
  });

  it('rejects unsupported directory role and verification filters before RPC', async () => {
    await expect(adminService.getUsers({ role: 'super_admin' })).rejects.toThrow(TypeError);
    await expect(adminService.getUsers({ verificationStatus: 'disabled' })).rejects.toThrow(TypeError);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('rejects unchanged pending status before calling the resolution RPC', async () => {
    await expect(adminService.updateReport('r1', { status: 'pending', adminNotes: 'Notes only' }))
      .rejects.toThrow(TypeError);
    expect(supabase.rpc).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
  });
});
