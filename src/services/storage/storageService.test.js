import { beforeEach, describe, expect, it, vi } from 'vitest';

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('../supabase/client', () => ({ supabase: { storage: { from } } }));

import { BUCKETS, storageService, validateStorageFile } from './storageService';

describe('storage file validation', () => {
  it('accepts allowed progress images within the bucket limit', () => {
    expect(validateStorageFile(BUCKETS.PROGRESS_PHOTOS, { type: 'image/jpeg', size: 1024 })).toBe(true);
  });

  it('rejects unsupported MIME types and oversized files', () => {
    expect(() => validateStorageFile(BUCKETS.VERIFICATION_DOCS, { type: 'image/webp', size: 100 })).toThrow(/type is not allowed/);
    expect(() => validateStorageFile(BUCKETS.PROJECT_FILES, { type: 'application/pdf', size: 25 * 1024 * 1024 + 1 })).toThrow(/25 MiB/);
  });

  it('rejects unknown buckets', () => {
    expect(() => validateStorageFile('public-assets', { type: 'image/png', size: 1 })).toThrow(/Unsupported storage bucket/);
  });
});

describe('storage service access contracts', () => {
  beforeEach(() => from.mockReset());

  it('caps signed URLs at one hour and passes the requested expiry through', async () => {
    const createSignedUrl = vi.fn().mockResolvedValue({ data: { signedUrl: 'https://storage.local/signed' }, error: null });
    from.mockReturnValue({ createSignedUrl });

    await expect(storageService.createSignedUrl(BUCKETS.PROGRESS_PHOTOS, 'package/milestone/photo.jpg', 3600))
      .resolves.toBe('https://storage.local/signed');
    expect(createSignedUrl).toHaveBeenCalledWith('package/milestone/photo.jpg', 3600);
    await expect(storageService.createSignedUrl(BUCKETS.PROGRESS_PHOTOS, 'package/milestone/photo.jpg', 3601))
      .rejects.toThrow(/between 1 and 3600 seconds/);
    expect(createSignedUrl).toHaveBeenCalledTimes(1);
  });

  it('uploads private files without upsert and rejects unsafe object paths', async () => {
    const upload = vi.fn().mockResolvedValue({ data: { path: 'contractor/file.pdf' }, error: null });
    from.mockReturnValue({ upload });

    await expect(storageService.uploadFile(BUCKETS.VERIFICATION_DOCS, 'contractor/file.pdf', {
      name: 'file.pdf', type: 'application/pdf', size: 10,
    })).resolves.toEqual({ path: 'contractor/file.pdf' });
    expect(upload).toHaveBeenCalledWith('contractor/file.pdf', expect.any(Object), {
      cacheControl: '3600', upsert: false,
    });
    await expect(storageService.uploadFile(BUCKETS.VERIFICATION_DOCS, '../file.pdf', {
      name: 'file.pdf', type: 'application/pdf', size: 10,
    })).rejects.toThrow(/relative, non-empty object path/);
    expect(upload).toHaveBeenCalledTimes(1);
  });
});
