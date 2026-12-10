import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const { createSignedUrl } = vi.hoisted(() => ({ createSignedUrl: vi.fn() }));
vi.mock('../../services/storage/storageService', () => ({
  BUCKETS: { PROGRESS_PHOTOS: 'progress-photos' },
  storageService: { createSignedUrl },
}));

import { ProgressUpdatesList } from './ProgressUpdatesList';

const updates = [
  {
    id: 'u1',
    notes: 'تحديث قديم',
    percentage_completed: 30,
    photos: [],
    created_at: '2026-11-18T10:00:00Z',
  },
  {
    id: 'u2',
    notes: 'تحديث جديد',
    percentage_completed: 60,
    photos: ['pkg-1/m2/a.jpg', 'pkg-1/m2/b.png'],
    created_at: '2026-11-20T10:00:00Z',
  },
];

describe('ProgressUpdatesList (BM-021)', () => {
  beforeEach(() => {
    createSignedUrl.mockReset();
  });

  it('renders nothing when there are no updates', () => {
    const { container } = render(<ProgressUpdatesList updates={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the newest update first and a photos button only when photos exist', () => {
    render(<ProgressUpdatesList updates={updates} />);
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('تحديث جديد');
    expect(items[1]).toHaveTextContent('تحديث قديم');
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('loads 300-second signed URLs for stored paths on demand', async () => {
    createSignedUrl.mockImplementation(async (_b, path) => `https://signed.test/${path}`);
    render(<ProgressUpdatesList updates={updates} />);

    fireEvent.click(screen.getByRole('button', { name: 'عرض الصور (2)' }));

    expect(await screen.findByAltText('صورة تقدم 1')).toHaveAttribute(
      'src',
      'https://signed.test/pkg-1/m2/a.jpg'
    );
    expect(screen.getByAltText('صورة تقدم 2')).toBeInTheDocument();
    expect(createSignedUrl).toHaveBeenCalledWith('progress-photos', 'pkg-1/m2/a.jpg', 300);
    expect(createSignedUrl).toHaveBeenCalledWith('progress-photos', 'pkg-1/m2/b.png', 300);
  });

  it('shows an Arabic error when signed URLs fail', async () => {
    createSignedUrl.mockImplementation(async () => {
      throw Object.assign(new Error('denied'), { code: '42501' });
    });
    render(<ProgressUpdatesList updates={updates} />);

    fireEvent.click(screen.getByRole('button', { name: 'عرض الصور (2)' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('ليس لديك الصلاحيات الكافية');
  });

  it('renders successful images and other updates when one signed URL fails', async () => {
    createSignedUrl.mockImplementation(async (_bucket, path) => {
      if (path.endsWith('a.jpg')) {
        throw Object.assign(new Error('denied'), { code: '42501' });
      }
      return `https://signed.test/${path}`;
    });
    render(<ProgressUpdatesList updates={updates} />);

    fireEvent.click(screen.getByRole('button', { name: 'عرض الصور (2)' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('ليس لديك الصلاحيات الكافية');
    expect(screen.getByAltText('صورة تقدم 2')).toHaveAttribute(
      'src',
      'https://signed.test/pkg-1/m2/b.png',
    );
    expect(screen.getByText('تحديث قديم')).toBeInTheDocument();
  });
});

