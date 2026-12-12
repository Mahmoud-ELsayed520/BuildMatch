import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ChangeRequests } from './ChangeRequests';
import { executionService } from '../../services/api/executionService';

vi.mock('../../services/api/executionService', () => ({
  executionService: { getChangeRequests: vi.fn(), decideChangeRequest: vi.fn() },
}));

const pendingRequest = {
  id: 'c1',
  title: 'زيادة حديد التسليح',
  reason: 'ارتفاع أسعار الحديد',
  scope_change_description: 'استخدام أقطار أكبر',
  cost_impact: 50000,
  time_impact_days: 7,
  status: 'submitted',
  created_at: '2026-11-25T10:00:00Z',
  requester: { full_name: 'شركة أساس' },
};

const decidedRequest = { ...pendingRequest, id: 'c2', title: 'تغيير الدهان', status: 'rejected', decision_notes: 'خارج الميزانية' };

describe('ChangeRequests', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    executionService.getChangeRequests.mockResolvedValue([pendingRequest, decidedRequest]);
  });

  afterEach(() => cleanup());

  it('shows the request details and decision buttons only for pending requests', async () => {
    render(<ChangeRequests packageId="p1" />);
    expect(await screen.findByText('زيادة حديد التسليح')).toBeTruthy();
    expect(screen.getAllByText('ارتفاع أسعار الحديد')).toHaveLength(2);
    expect(screen.getByText('بانتظار قرارك')).toBeTruthy();
    expect(screen.getByText('مرفوض')).toBeTruthy();
    expect(screen.getByText('خارج الميزانية')).toBeTruthy();
    expect(screen.getAllByText('موافقة')).toHaveLength(1);
    expect(screen.getAllByText('رفض')).toHaveLength(1);
  });

  it('asks for confirmation before deciding', async () => {
    render(<ChangeRequests packageId="p1" />);
    fireEvent.click(await screen.findByText('موافقة'));
    expect(await screen.findByText('الموافقة على طلب التغيير')).toBeTruthy();
    expect(executionService.decideChangeRequest).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('إلغاء'));
    expect(screen.queryByText('الموافقة على طلب التغيير')).toBeNull();
    expect(executionService.decideChangeRequest).not.toHaveBeenCalled();
  });

  it('decides once on double click and shows the result after reloading', async () => {
    let finish;
    executionService.decideChangeRequest.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const onDecided = vi.fn().mockResolvedValue();
    render(<ChangeRequests packageId="p1" onDecided={onDecided} />);
    fireEvent.click(await screen.findByText('موافقة'));
    fireEvent.change(screen.getByLabelText('ملاحظات القرار (اختياري)'), { target: { value: 'تمت المراجعة' } });
    fireEvent.click(screen.getByText('تأكيد الموافقة'));
    fireEvent.click(screen.getByText('تأكيد الموافقة'));

    expect(executionService.decideChangeRequest).toHaveBeenCalledTimes(1);
    expect(executionService.decideChangeRequest).toHaveBeenCalledWith('c1', 'approved', 'تمت المراجعة');
    expect(screen.queryByText('تمت الموافقة على طلب التغيير.')).toBeNull();

    executionService.getChangeRequests.mockResolvedValue([{ ...pendingRequest, status: 'approved' }, decidedRequest]);
    finish({ success: true });

    expect(await screen.findByText('تمت الموافقة على طلب التغيير.')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('تمت الموافقة')).toBeTruthy());
    expect(onDecided).toHaveBeenCalled();
    expect(screen.queryByText('موافقة')).toBeNull();
  });

  it('sends empty notes as null when rejecting', async () => {
    executionService.decideChangeRequest.mockResolvedValue({ success: true });
    render(<ChangeRequests packageId="p1" />);
    fireEvent.click(await screen.findByText('رفض'));
    fireEvent.click(screen.getByText('تأكيد الرفض'));
    await waitFor(() => expect(executionService.decideChangeRequest).toHaveBeenCalledWith('c1', 'rejected', null));
    expect(await screen.findByText('تم رفض طلب التغيير.')).toBeTruthy();
  });

  it('shows a clear error and keeps the request pending when the decision fails', async () => {
    executionService.decideChangeRequest.mockRejectedValue({ code: 'P0001', message: 'Change request is already decided. Current status: approved' });
    render(<ChangeRequests packageId="p1" />);
    fireEvent.click(await screen.findByText('موافقة'));
    fireEvent.click(screen.getByText('تأكيد الموافقة'));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText(/Change request is already decided/)).toBeNull();
    expect(screen.queryByText('تمت الموافقة على طلب التغيير.')).toBeNull();
    expect(screen.getByText('تأكيد الموافقة').closest('button').disabled).toBe(false);
  });

  it('shows the completed-package approval rule without exposing backend details', async () => {
    executionService.decideChangeRequest.mockRejectedValue({
      code: 'BM001',
      message: 'Change Request approval is not permitted after package completion',
    });
    render(<ChangeRequests packageId="p1" />);
    fireEvent.click(await screen.findByText('موافقة'));
    fireEvent.click(screen.getByText('تأكيد الموافقة'));

    expect(await screen.findByRole('alert')).toHaveTextContent('لا يمكن اعتماد طلب التغيير بعد اكتمال حزمة العمل.');
    expect(screen.queryByText(/Change Request approval is not permitted/)).toBeNull();
    expect(screen.getByText('تأكيد الموافقة').closest('button').disabled).toBe(false);
  });

  it('shows an empty state and a load error with retry', async () => {
    executionService.getChangeRequests.mockResolvedValueOnce([]);
    render(<ChangeRequests packageId="p1" />);
    expect(await screen.findByText('لا توجد طلبات تغيير')).toBeTruthy();
    cleanup();

    executionService.getChangeRequests.mockRejectedValueOnce({ code: 'PGRST301' });
    render(<ChangeRequests packageId="p1" />);
    fireEvent.click(await screen.findByText('إعادة المحاولة'));
    expect(await screen.findByText('زيادة حديد التسليح')).toBeTruthy();
  });
});
