import { beforeEach, describe, expect, it, vi } from 'vitest';

const { from, getUser, supabase } = vi.hoisted(() => {
  const supabase = { from: vi.fn(), auth: { getUser: vi.fn() } };
  return { from: supabase.from, getUser: supabase.auth.getUser, supabase };
});

vi.mock('../supabase/client', () => ({ supabase }));

import { reportService } from './reportService';

describe('reportService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('submits a trimmed report as the authenticated user and returns the persisted row', async () => {
    const persistedReport = {
      id: 'report-1',
      status: 'pending',
      reported_type: 'project',
      reported_id: 'project-1',
    };
    const single = vi.fn().mockResolvedValue({ data: persistedReport, error: null });
    const select = vi.fn(() => ({ single }));
    const insert = vi.fn(() => ({ select }));
    from.mockReturnValue({ insert });
    getUser.mockResolvedValue({ data: { user: { id: 'owner-1' } }, error: null });

    await expect(reportService.submitReport({
      reportedType: 'project',
      reportedId: 'project-1',
      reason: '  سبب البلاغ  ',
    })).resolves.toEqual(persistedReport);

    expect(from).toHaveBeenCalledWith('reports');
    expect(insert).toHaveBeenCalledWith({
      reporter_id: 'owner-1',
      reported_type: 'project',
      reported_id: 'project-1',
      reason: 'سبب البلاغ',
    });
  });

  it('accepts review reports as a supported target type', async () => {
    const persistedReport = {
      id: 'report-review',
      status: 'pending',
      reported_type: 'review',
      reported_id: 'review-1',
    };
    const single = vi.fn().mockResolvedValue({ data: persistedReport, error: null });
    const select = vi.fn(() => ({ single }));
    const insert = vi.fn(() => ({ select }));
    from.mockReturnValue({ insert });
    getUser.mockResolvedValue({ data: { user: { id: 'owner-1' } }, error: null });

    await expect(reportService.submitReport({
      reportedType: 'review',
      reportedId: 'review-1',
      reason: 'تقييم غير صحيح',
    })).resolves.toEqual(persistedReport);
    expect(insert).toHaveBeenCalledWith({
      reporter_id: 'owner-1',
      reported_type: 'review',
      reported_id: 'review-1',
      reason: 'تقييم غير صحيح',
    });
  });

  it('rejects unauthenticated submissions before inserting', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });

    await expect(reportService.submitReport({
      reportedType: 'contractor',
      reportedId: 'contractor-1',
      reason: 'سبب البلاغ',
    })).rejects.toMatchObject({ code: '42501' });
    expect(from).not.toHaveBeenCalled();
  });

  it('rejects unsupported targets and empty reasons before contacting Supabase', async () => {
    await expect(reportService.submitReport({
      reportedType: 'user',
      reportedId: 'user-1',
      reason: 'سبب البلاغ',
    })).rejects.toThrow(TypeError);
    await expect(reportService.submitReport({
      reportedType: 'project',
      reportedId: 'project-1',
      reason: '   ',
    })).rejects.toThrow(TypeError);
    expect(getUser).not.toHaveBeenCalled();
  });
});
