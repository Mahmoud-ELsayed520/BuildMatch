import { beforeEach, describe, expect, it, vi } from 'vitest';

const { supabase } = vi.hoisted(() => ({
  supabase: { auth: { getUser: vi.fn() }, from: vi.fn(), rpc: vi.fn() },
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
    const row = { id: 'contractor-1', business_name: 'Build Co' };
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
    expect(select).toHaveBeenCalledWith(
      'id, business_name, bio, specializations, years_of_experience, portfolio_items',
    );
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

describe('contractorService directory access', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('uses the verified public view and applies safe filters with exact pagination', async () => {
    const profileQuery = {
      select: vi.fn(),
      eq: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'landowner' }, error: null }),
    };
    profileQuery.select.mockReturnValue(profileQuery);
    profileQuery.eq.mockReturnValue(profileQuery);

    const directoryQuery = {
      select: vi.fn(),
      order: vi.fn(),
      ilike: vi.fn(),
      contains: vi.fn(),
      range: vi.fn().mockResolvedValue({
        data: [{ id: 'contractor-1', business_name: 'Build Co' }],
        count: 21,
        error: null,
      }),
    };
    directoryQuery.select.mockReturnValue(directoryQuery);
    directoryQuery.order.mockReturnValue(directoryQuery);
    directoryQuery.ilike.mockReturnValue(directoryQuery);
    directoryQuery.contains.mockReturnValue(directoryQuery);
    supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'owner-1' } }, error: null });
    supabase.from.mockReturnValueOnce(profileQuery).mockReturnValueOnce(directoryQuery);

    await expect(contractorService.getDirectoryContractors({
      search: 'Build',
      city: 'Cairo',
      specialization: 'masonry',
      page: 2,
      pageSize: 20,
    })).resolves.toMatchObject({
      contractors: [{ id: 'contractor-1', business_name: 'Build Co' }],
      total: 21,
      page: 2,
    });

    expect(supabase.from).toHaveBeenNthCalledWith(2, 'contractor_public_directory');
    expect(directoryQuery.select).toHaveBeenCalledWith(
      'id, business_name, bio, specializations, years_of_experience, portfolio_items, city, avatar_url',
      { count: 'exact' },
    );
    expect(directoryQuery.ilike).toHaveBeenNthCalledWith(1, 'business_name', '%Build%');
    expect(directoryQuery.ilike).toHaveBeenNthCalledWith(2, 'city', '%Cairo%');
    expect(directoryQuery.contains).toHaveBeenCalledWith('specializations', ['masonry']);
    expect(directoryQuery.range).toHaveBeenCalledWith(20, 39);
  });

  it('denies guests before querying directory or profile rows', async () => {
    supabase.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });

    await expect(contractorService.getDirectoryContractors()).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('denies authenticated non-landowners at the data-access layer', async () => {
    const profileQuery = {
      select: vi.fn(),
      eq: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'contractor' }, error: null }),
    };
    profileQuery.select.mockReturnValue(profileQuery);
    profileQuery.eq.mockReturnValue(profileQuery);
    supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'contractor-1' } }, error: null });
    supabase.from.mockReturnValue(profileQuery);

    await expect(contractorService.getDirectoryContractors()).rejects.toMatchObject({ code: '42501' });
    expect(supabase.from).toHaveBeenCalledTimes(1);
    expect(supabase.from).toHaveBeenCalledWith('profiles');
  });

  it('uses the sanitized profile RPC for detail and propagates database errors', async () => {
    const profileQuery = {
      select: vi.fn(),
      eq: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'landowner' }, error: null }),
    };
    profileQuery.select.mockReturnValue(profileQuery);
    profileQuery.eq.mockReturnValue(profileQuery);
    const profile = { id: 'contractor-1', business_name: 'Build Co' };
    supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'owner-1' } }, error: null });
    supabase.from.mockReturnValue(profileQuery);
    supabase.rpc.mockResolvedValue({ data: profile, error: null });

    await expect(contractorService.getPublicProfile('contractor-1')).resolves.toEqual(profile);
    expect(supabase.rpc).toHaveBeenCalledWith('get_public_contractor_profile', {
      p_contractor_id: 'contractor-1',
    });

    const failure = new Error('RPC failed');
    supabase.rpc.mockResolvedValue({ data: null, error: failure });
    await expect(contractorService.getPublicProfile('contractor-1')).rejects.toBe(failure);
  });

  it('loads published reviews for an authorized landowner without selecting private fields', async () => {
    const profileQuery = {
      select: vi.fn(),
      eq: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'landowner' }, error: null }),
    };
    profileQuery.select.mockReturnValue(profileQuery);
    profileQuery.eq.mockReturnValue(profileQuery);
    const reviews = [{
      id: 'review-1',
      reviewer_id: 'owner-2',
      contractor_id: 'contractor-1',
      rating_overall: 5,
      comment: 'عمل جيد',
    }];
    const reviewQuery = {
      select: vi.fn(),
      eq: vi.fn(),
      order: vi.fn().mockResolvedValue({ data: reviews, error: null }),
    };
    reviewQuery.select.mockReturnValue(reviewQuery);
    reviewQuery.eq.mockReturnValue(reviewQuery);
    supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'owner-1' } }, error: null });
    supabase.from.mockReturnValueOnce(profileQuery).mockReturnValueOnce(reviewQuery);

    await expect(contractorService.getPublicReviews('contractor-1')).resolves.toEqual(reviews);
    expect(supabase.from).toHaveBeenNthCalledWith(2, 'reviews');
    expect(reviewQuery.select).toHaveBeenCalledWith(
      'id, reviewer_id, contractor_id, rating_overall, rating_quality, rating_punctuality, rating_communication, comment, created_at',
    );
    expect(reviewQuery.eq).toHaveBeenNthCalledWith(1, 'contractor_id', 'contractor-1');
    expect(reviewQuery.eq).toHaveBeenNthCalledWith(2, 'status', 'published');
  });
});

describe('contractorService private profile access', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads the caller-owned profile through the private profile RPC', async () => {
    const profile = { id: 'contractor-1', verification_notes: 'راجع المستند' };
    supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'contractor-1' } }, error: null });
    supabase.rpc.mockResolvedValue({ data: profile, error: null });

    await expect(contractorService.getMyProfile('contractor-1')).resolves.toEqual(profile);
    expect(supabase.rpc).toHaveBeenCalledWith('get_my_contractor_profile');
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('does not request another contractor profile', async () => {
    supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'contractor-1' } }, error: null });

    await expect(contractorService.getMyProfile('contractor-2')).rejects.toMatchObject({ code: '42501' });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });
});
