import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { getPendingVerifications, verifyContractor, createSignedUrl, showNotification } = vi.hoisted(() => ({
  getPendingVerifications: vi.fn(),
  verifyContractor: vi.fn(),
  createSignedUrl: vi.fn(),
  showNotification: vi.fn(),
}));
vi.mock('../../services/api/adminService', () => ({
  adminService: { getPendingVerifications, verifyContractor },
}));
vi.mock('../../services/storage/storageService', () => ({
  BUCKETS: { VERIFICATION_DOCS: 'verification-docs' },
  storageService: { createSignedUrl },
}));
vi.mock('../../context/NotificationContext', () => ({
  useNotification: () => ({ showNotification }),
}));

import { VerificationReviewPage } from './VerificationReviewPage';

const renderPage = () =>
  render(
    <MemoryRouter>
      <VerificationReviewPage />
    </MemoryRouter>,
  );

const item = {
  id: 'c-1',
  business_name: 'شركة الأهرام',
  years_of_experience: 12,
  specializations: ['concrete_skeleton', 'masonry'],
  bio: 'مقاول سكني',
  profiles: { full_name: 'أحمد', phone: '0100000000', city: 'القاهرة' },
  verification_documents: [
    {
      id: 'd1',
      document_type: 'commercial_register',
      file_name: 'register.pdf',
      file_path: 'c-1/register.pdf',
      file_size_bytes: 2048,
      verification_status: 'pending',
    },
  ],
};

describe('VerificationReviewPage (BM-025)', () => {
  beforeEach(() => {
    [getPendingVerifications, verifyContractor, createSignedUrl, showNotification].forEach((fn) =>
      fn.mockReset(),
    );
  });

  it('shows a loading indicator', () => {
    getPendingVerifications.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('shows the empty state', async () => {
    getPendingVerifications.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('لا توجد طلبات توثيق معلقة حالياً.')).toBeInTheDocument();
  });

  it('shows an Arabic error and recovers on retry', async () => {
    getPendingVerifications.mockRejectedValueOnce({ status: 0 });
    getPendingVerifications.mockResolvedValueOnce([item]);
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('تعذر الاتصال بالخدمة');
    fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByText('شركة الأهرام')).toBeInTheDocument();
  });

  it('renders contractor details and documents', async () => {
    getPendingVerifications.mockResolvedValue([item]);
    renderPage();

    expect(await screen.findByText('شركة الأهرام')).toBeInTheDocument();
    expect(screen.getByText('أحمد')).toBeInTheDocument();
    expect(screen.getByText('السجل التجاري')).toBeInTheDocument();
    expect(screen.getByText(/register\.pdf/)).toBeInTheDocument();
  });

  it('opens a private document through a 300-second signed URL', async () => {
    getPendingVerifications.mockResolvedValue([item]);
    createSignedUrl.mockResolvedValue('https://signed.test/register.pdf');
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'تجهيز المستند للفتح' }));

    const link = await screen.findByRole('link', { name: /فتح المستند/ });
    expect(link).toHaveAttribute('href', 'https://signed.test/register.pdf');
    expect(createSignedUrl).toHaveBeenCalledWith('verification-docs', 'c-1/register.pdf', 300);
  });

  it('approves after confirmation and reloads the list', async () => {
    getPendingVerifications.mockResolvedValueOnce([item]);
    getPendingVerifications.mockResolvedValueOnce([]);
    verifyContractor.mockResolvedValue({});
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'اعتماد وتوثيق' }));
    expect(verifyContractor).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد الاعتماد' }));

    await waitFor(() => expect(verifyContractor).toHaveBeenCalledWith('c-1', 'approved', null));
    expect(showNotification).toHaveBeenCalledWith('تم اعتماد المقاول.', 'success');
    expect(await screen.findByText('لا توجد طلبات توثيق معلقة حالياً.')).toBeInTheDocument();
  });

  it('requires a reason before rejecting', async () => {
    getPendingVerifications.mockResolvedValue([item]);
    verifyContractor.mockResolvedValue({});
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'رفض الطلب' }));
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد الرفض' }));

    expect(screen.getByText('يرجى كتابة سبب الرفض.')).toBeInTheDocument();
    expect(verifyContractor).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('سبب الرفض (إجباري)'), {
      target: { value: '  مستند غير واضح  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد الرفض' }));

    await waitFor(() =>
      expect(verifyContractor).toHaveBeenCalledWith('c-1', 'rejected', 'مستند غير واضح'),
    );
  });

  it('keeps the dialog open and shows an Arabic error when the decision fails', async () => {
    getPendingVerifications.mockResolvedValue([item]);
    verifyContractor.mockRejectedValue(Object.assign(new Error('denied'), { code: '42501' }));
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'اعتماد وتوثيق' }));
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد الاعتماد' }));

    await waitFor(() =>
      expect(showNotification).toHaveBeenCalledWith(
        expect.stringContaining('ليس لديك الصلاحيات الكافية'),
        'error',
      ),
    );
    expect(screen.getByRole('button', { name: 'تأكيد الاعتماد' })).toBeInTheDocument();
    expect(getPendingVerifications).toHaveBeenCalledTimes(1);
  });
});