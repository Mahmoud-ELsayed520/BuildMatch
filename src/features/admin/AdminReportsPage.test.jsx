import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { adminService } = vi.hoisted(() => ({
  adminService: {
    getReports: vi.fn(),
    updateReport: vi.fn(),
  },
}));

vi.mock('../../services/api/adminService', () => ({ adminService }));

import { AdminReportsPage } from './AdminReportsPage';

const report = {
  id: 'report-1',
  status: 'pending',
  reported_type: 'project',
  reported_id: 'project-1',
  reason: 'Missing project details',
  admin_notes: null,
  created_at: '2026-12-12T00:00:00.000Z',
  reporter: { full_name: 'Project owner' },
};

describe('AdminReportsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    adminService.getReports.mockResolvedValue({ reports: [report], total: 1 });
    adminService.updateReport.mockResolvedValue({
      id: report.id,
      status: 'resolved',
      admin_notes: 'Reviewed',
      resolved_by: 'admin-1',
      resolved_at: '2026-12-12T00:00:00.000Z',
    });
  });

  it('lets an administrator save persisted report status and notes', async () => {
    render(<AdminReportsPage />);

    expect(await screen.findByText('Missing project details')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('حالة البلاغ report-1'), { target: { value: 'resolved' } });
    fireEvent.change(screen.getByLabelText('ملاحظات الإدارة'), { target: { value: 'Reviewed' } });
    fireEvent.click(screen.getByRole('button', { name: 'حفظ التحديث' }));

    await waitFor(() => expect(adminService.updateReport).toHaveBeenCalledWith('report-1', {
      status: 'resolved',
      adminNotes: 'Reviewed',
    }));
    expect(await screen.findByRole('status')).toHaveTextContent('تم حفظ تحديث البلاغ.');
  });

  it('shows a retryable load error instead of an empty success state', async () => {
    adminService.getReports.mockRejectedValue({ code: '42501' });
    render(<AdminReportsPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('ليس لديك الصلاحيات الكافية');
    expect(screen.getByRole('button', { name: 'إعادة المحاولة' })).toBeInTheDocument();
    expect(screen.queryByText('لا توجد بلاغات مطابقة.')).toBeNull();
  });

  it('identifies review reports by their target type and ID', async () => {
    adminService.getReports.mockResolvedValue({
      reports: [{ ...report, reported_type: 'review', reported_id: 'review-1' }],
      total: 1,
    });
    render(<AdminReportsPage />);

    expect(await screen.findByText('بلاغ عن تقييم')).toBeInTheDocument();
    expect(screen.getByText('الهدف: review-1 • المبلّغ: Project owner')).toBeInTheDocument();
  });

  it('dismisses a report through the RPC and refreshes the list', async () => {
    adminService.updateReport.mockResolvedValue({
      success: true,
      id: 'report-1',
      status: 'dismissed',
      admin_notes: 'No violation',
    });
    render(<AdminReportsPage />);

    fireEvent.change(await screen.findByLabelText('حالة البلاغ report-1'), { target: { value: 'dismissed' } });
    fireEvent.change(screen.getByLabelText('ملاحظات الإدارة'), { target: { value: 'No violation' } });
    fireEvent.click(screen.getByRole('button', { name: 'حفظ التحديث' }));

    await waitFor(() => expect(adminService.updateReport).toHaveBeenCalledWith('report-1', {
      status: 'dismissed',
      adminNotes: 'No violation',
    }));
    expect(await screen.findByRole('status')).toHaveTextContent('تم حفظ تحديث البلاغ.');
    expect(adminService.getReports).toHaveBeenCalledTimes(2);
  });

  it('maps RPC authorization and invalid-transition errors safely', async () => {
    adminService.updateReport
      .mockRejectedValueOnce({ code: '42501', message: 'private admin detail' })
      .mockRejectedValueOnce({ code: 'BM005', message: 'private transition detail' });
    render(<AdminReportsPage />);

    fireEvent.change(await screen.findByLabelText('حالة البلاغ report-1'), { target: { value: 'resolved' } });
    fireEvent.click(screen.getByRole('button', { name: 'حفظ التحديث' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('ليس لديك الصلاحيات الكافية');

    fireEvent.change(screen.getByLabelText('حالة البلاغ report-1'), { target: { value: 'dismissed' } });
    fireEvent.click(screen.getByRole('button', { name: 'حفظ التحديث' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('لا يمكن تعديل قرار البلاغ');
  });

  it('prevents double submission while the resolution RPC is pending', async () => {
    let resolveSubmission;
    adminService.updateReport.mockImplementation(() => new Promise((resolve) => {
      resolveSubmission = resolve;
    }));
    render(<AdminReportsPage />);

    fireEvent.change(await screen.findByLabelText('حالة البلاغ report-1'), { target: { value: 'resolved' } });
    const saveButton = screen.getByRole('button', { name: 'حفظ التحديث' });
    fireEvent.click(saveButton);
    fireEvent.click(saveButton);

    expect(adminService.updateReport).toHaveBeenCalledTimes(1);
    resolveSubmission({ success: true, id: 'report-1', status: 'resolved' });
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('تم حفظ تحديث البلاغ.');
    });
  });

  it('keeps notes-only edits without invoking the RPC', async () => {
    render(<AdminReportsPage />);

    const notes = await screen.findByLabelText('ملاحظات الإدارة');
    fireEvent.change(notes, { target: { value: 'ملاحظة محفوظة كسياق فقط' } });

    expect(screen.getByRole('button', { name: 'حفظ التحديث' })).toBeDisabled();
    expect(screen.getByText('تغيير الحالة مطلوب لحفظ الملاحظات المرتبطة بقرار البلاغ.'));
    expect(notes).toHaveValue('ملاحظة محفوظة كسياق فقط');
    expect(adminService.updateReport).not.toHaveBeenCalled();
  });

  it('allows notes to be sent only with a valid status transition', async () => {
    render(<AdminReportsPage />);

    fireEvent.change(await screen.findByLabelText('حالة البلاغ report-1'), { target: { value: 'investigating' } });
    fireEvent.change(screen.getByLabelText('ملاحظات الإدارة'), { target: { value: 'جارٍ مراجعة الأدلة' } });
    fireEvent.click(screen.getByRole('button', { name: 'حفظ التحديث' }));

    await waitFor(() => expect(adminService.updateReport).toHaveBeenCalledWith('report-1', {
      status: 'investigating',
      adminNotes: 'جارٍ مراجعة الأدلة',
    }));
  });

  it('makes terminal reports read-only and prevents repeated submissions', async () => {
    adminService.getReports.mockResolvedValue({
      reports: [{ ...report, status: 'resolved', admin_notes: 'تمت المعالجة' }],
      total: 1,
    });
    render(<AdminReportsPage />);

    expect(await screen.findByLabelText('حالة البلاغ report-1')).toBeDisabled();
    expect(screen.getByLabelText('ملاحظات الإدارة')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'حفظ التحديث' })).toBeDisabled();
    expect(screen.getByText('البلاغ في حالة نهائية ولا يمكن تعديل حالته أو ملاحظاته.'));
    expect(adminService.updateReport).not.toHaveBeenCalled();
  });
});
