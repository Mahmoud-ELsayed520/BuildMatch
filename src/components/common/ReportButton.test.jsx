import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { submitReport } = vi.hoisted(() => ({ submitReport: vi.fn() }));
vi.mock('../../services/api/reportService', () => ({
  reportService: { submitReport },
}));

import { ReportButton } from './ReportButton';

describe('ReportButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('only confirms submission after the report is persisted', async () => {
    submitReport.mockResolvedValue({ id: 'report-1', status: 'pending' });
    render(<ReportButton reportedType="project" reportedId="project-1" />);

    fireEvent.click(screen.getByRole('button', { name: 'الإبلاغ' }));
    fireEvent.change(screen.getByLabelText('سبب البلاغ'), { target: { value: 'معلومات غير دقيقة' } });
    fireEvent.click(screen.getByRole('button', { name: 'إرسال البلاغ' }));

    expect(await screen.findByRole('status')).toHaveTextContent('تم إرسال البلاغ للمراجعة.');
    expect(submitReport).toHaveBeenCalledWith({
      reportedType: 'project',
      reportedId: 'project-1',
      reason: 'معلومات غير دقيقة',
    });
    expect(screen.getByRole('button', { name: 'الإبلاغ' })).toBeDisabled();
  });

  it('does not show success when persistence fails', async () => {
    submitReport.mockRejectedValue({ code: '42501' });
    render(<ReportButton reportedType="contractor" reportedId="contractor-1" label="الإبلاغ عن المقاول" />);

    fireEvent.click(screen.getByRole('button', { name: 'الإبلاغ عن المقاول' }));
    fireEvent.change(screen.getByLabelText('سبب البلاغ'), { target: { value: 'سبب واضح' } });
    fireEvent.click(screen.getByRole('button', { name: 'إرسال البلاغ' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('ليس لديك الصلاحيات الكافية');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('explains an active duplicate and preserves the report reason without false success', async () => {
    submitReport.mockRejectedValue({
      code: 'BM006',
      message: 'private duplicate report details',
    });
    render(<ReportButton reportedType="project" reportedId="project-1" />);

    fireEvent.click(screen.getByRole('button', { name: 'الإبلاغ' }));
    fireEvent.change(screen.getByLabelText('سبب البلاغ'), { target: { value: 'بلاغ قيد المراجعة' } });
    fireEvent.click(screen.getByRole('button', { name: 'إرسال البلاغ' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('بلاغ قيد المراجعة');
    expect(screen.getByLabelText('سبب البلاغ')).toHaveValue('بلاغ قيد المراجعة');
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('button', { name: 'الإبلاغ' })).not.toBeDisabled();
  });
});
