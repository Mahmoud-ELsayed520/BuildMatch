import { beforeEach, describe, expect, it, vi } from 'vitest';

const { supabase } = vi.hoisted(() => ({
  supabase: { auth: { getUser: vi.fn() }, from: vi.fn() },
}));

vi.mock('../supabase/client', () => ({ supabase }));
vi.mock('../storage/storageService', () => ({
  BUCKETS: { VERIFICATION_DOCS: 'verification-docs' },
  storageService: {
    uploadFile: vi.fn(),
    deleteFile: vi.fn(),
    createSignedUrl: vi.fn(),
  },
}));

import { contractorService } from './contractorService';

describe('contractorService.updateMyProfile', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'contractor-1' } }, error: null });
  });

  it('validates and updates only editable fields for the authenticated contractor', async () => {
    const row = { id: 'contractor-1', business_name: 'Build Co', verification_status: 'pending' };
    const single = vi.fn().mockResolvedValue({ data: row, error: null });
    const select = vi.fn(() => ({ single }));
    const eq = vi.fn(() => ({ select }));
    const update = vi.fn(() => ({ eq }));
    supabase.from.mockReturnValue({ update });

    await expect(contractorService.updateMyProfile('contractor-1', {
      business_name: ' Build Co ',
      bio: 'Residential construction contractor.',
      years_of_experience: '12',
      specializations: ['masonry'],
      id: 'another-contractor',
      verification_status: 'approved',
      verification_notes: 'self approved',
    })).resolves.toEqual(row);

    expect(supabase.from).toHaveBeenCalledWith('contractor_profiles');
    expect(update).toHaveBeenCalledWith({
      business_name: 'Build Co',
      bio: 'Residential construction contractor.',
      years_of_experience: 12,
      specializations: ['masonry'],
    });
    expect(eq).toHaveBeenCalledWith('id', 'contractor-1');
  });

  it('rejects updates targeting another authenticated user before querying rows', async () => {
    await expect(contractorService.updateMyProfile('contractor-2', {
      business_name: 'Build Co',
      bio: '',
      years_of_experience: 1,
      specializations: ['masonry'],
    })).rejects.toMatchObject({ code: '42501' });

    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('rejects invalid profile fields before sending an update', async () => {
    await expect(contractorService.updateMyProfile('contractor-1', {
      business_name: 'A',
      bio: '',
      years_of_experience: -1,
      specializations: ['invalid-specialization'],
      verification_status: 'approved',
    })).rejects.toMatchObject({ name: 'ZodError' });

    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('rejects when there is no authenticated user', async () => {
    supabase.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });

    await expect(contractorService.updateMyProfile('contractor-1', {}))
      .rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    expect(supabase.from).not.toHaveBeenCalled();
  });
});
