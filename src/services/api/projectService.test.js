import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../supabase/client', () => ({ supabase: { rpc } }));

import { projectService } from './projectService';

describe('projectService.publishProject', () => {
  beforeEach(() => rpc.mockReset());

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
