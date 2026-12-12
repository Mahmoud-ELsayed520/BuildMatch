import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('../supabase/client', () => ({ supabase: { rpc, from } }));

import { projectService } from './projectService';

describe('projectService.publishProject', () => {
  beforeEach(() => {
    rpc.mockReset();
    from.mockReset();
  });

  describe('projectService.cancelProject', () => {
    beforeEach(() => {
      rpc.mockReset();
    });

    it('uses the checked cancellation RPC and requires the authoritative cancelled row', async () => {
      const project = { id: 'project-1', status: 'cancelled' };
      rpc.mockResolvedValue({ data: project, error: null });

      await expect(projectService.cancelProject('project-1')).resolves.toEqual(project);
      expect(rpc).toHaveBeenCalledWith('cancel_project', { p_project_id: 'project-1' });
    });

    it('does not present a failed or incomplete RPC response as a successful cancellation', async () => {
      const failure = new Error('Unauthorized');
      rpc.mockResolvedValue({ data: null, error: failure });
      await expect(projectService.cancelProject('project-1')).rejects.toBe(failure);

      rpc.mockResolvedValue({ data: { id: 'project-1', status: 'open_for_proposals' }, error: null });
      await expect(projectService.cancelProject('project-1')).rejects.toThrow('Project cancellation did not return the cancelled state.');
    });
  });

  it('uses the guarded database lifecycle RPC', async () => {
    const project = { id: 'project-1', status: 'open_for_proposals' };
    rpc.mockResolvedValue({ data: project, error: null });

    await expect(projectService.publishProject('project-1')).resolves.toEqual(project);
    expect(rpc).toHaveBeenCalledWith('publish_project', { p_project_id: 'project-1' });
  });

  it('propagates authorization failures from the database', async () => {
    const error = new Error('Unauthorized');
    rpc.mockResolvedValue({ data: null, error });
    await expect(projectService.publishProject('project-1')).rejects.toBe(error);
  });
});

describe('projectService.getPublishedProjects', () => {
  it('returns only projects with proposal-eligible published packages', async () => {
    const query = {
      select: vi.fn(),
      in: vi.fn(),
      order: vi.fn(),
      then: (resolve) => Promise.resolve({ data: [], error: null }).then(resolve),
    };
    query.select.mockReturnValue(query);
    query.in.mockReturnValue(query);
    query.order.mockReturnValue(query);
    from.mockReturnValue(query);

    await expect(projectService.getPublishedProjects()).resolves.toEqual([]);

    expect(from).toHaveBeenCalledWith('projects');
    expect(query.select).toHaveBeenCalledWith('*, profiles(full_name), project_packages!inner(*)');
    expect(query.in).toHaveBeenNthCalledWith(1, 'status', ['open_for_proposals', 'under_review']);
    expect(query.in).toHaveBeenNthCalledWith(2, 'project_packages.status', ['open', 'under_review']);
  });
});
