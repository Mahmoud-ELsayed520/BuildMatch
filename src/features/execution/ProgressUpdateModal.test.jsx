import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('../../services/storage/storageService', () => ({
  BUCKETS: { PROGRESS_PHOTOS: 'progress-photos' },
  validateStorageFile: (_bucket, file) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('type');
    return true;
  },
}));

import { ProgressUpdateModal } from './ProgressUpdateModal';

function setup() {
  const onSubmit = vi.fn();
  render(<ProgressUpdateModal isOpen onClose={() => {}} onSubmit={onSubmit} />);
  return onSubmit;
}

const save = () => fireEvent.click(screen.getByRole('button', { name: 'حفظ التحديث' }));
const notesField = () => screen.getByLabelText('ملاحظات التقدم');
const percentField = () => screen.getByLabelText('نسبة الإنجاز (من 0 إلى 100)');
const photosField = () => screen.getByLabelText('صور الموقع (اختياري)');

describe('ProgressUpdateModal (BM-021)', () => {
  it('requires notes and a valid percentage', () => {
    const onSubmit = setup();
    save();
    expect(screen.getByText('يرجى كتابة ملاحظات التقدم.')).toBeInTheDocument();
    expect(screen.getByText('يرجى إدخال نسبة صحيحة من 0 إلى 100.')).toBeInTheDocument();

    fireEvent.change(notesField(), { target: { value: 'تم الحفر' } });
    fireEvent.change(percentField(), { target: { value: '150' } });
    save();
    expect(screen.getByText('يرجى إدخال نسبة صحيحة من 0 إلى 100.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('rejects files with a wrong type or size of 15MB or more', () => {
    const onSubmit = setup();
    fireEvent.change(notesField(), { target: { value: 'تم الحفر' } });
    fireEvent.change(percentField(), { target: { value: '40' } });

    const pdf = new File(['x'], 'plan.pdf', { type: 'application/pdf' });
    fireEvent.change(photosField(), { target: { files: [pdf] } });
    expect(screen.getByText(/plan\.pdf/)).toBeInTheDocument();
    save();
    expect(onSubmit).not.toHaveBeenCalled();

    const big = new File(['x'], 'big.jpg', { type: 'image/jpeg' });
    Object.defineProperty(big, 'size', { value: 15 * 1024 * 1024 });
    fireEvent.change(photosField(), { target: { files: [big] } });
    expect(screen.getByText(/big\.jpg/)).toBeInTheDocument();
  });

  it('submits trimmed notes, numeric percentage and optional photos', () => {
    const onSubmit = setup();
    fireEvent.change(notesField(), { target: { value: '  تم صب القواعد  ' } });
    fireEvent.change(percentField(), { target: { value: '60' } });
    const photo = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
    fireEvent.change(photosField(), { target: { files: [photo] } });
    save();

    expect(onSubmit).toHaveBeenCalledWith({ notes: 'تم صب القواعد', percentage: 60, files: [photo] });
  });

  it('allows submitting without photos', () => {
    const onSubmit = setup();
    fireEvent.change(notesField(), { target: { value: 'تقدم' } });
    fireEvent.change(percentField(), { target: { value: '0' } });
    save();
    expect(onSubmit).toHaveBeenCalledWith({ notes: 'تقدم', percentage: 0, files: [] });
  });
});