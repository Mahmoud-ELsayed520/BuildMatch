import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { auth, executionService, storageService } = vi.hoisted(() => ({
  auth: {
    user: { id: 'landowner-1' },
    isLandowner: true,
    isContractor: false,
  },
  executionService: {
    getMyExecutionPackages: vi.fn(),
    getMilestones: vi.fn(),
    createMilestone: vi.fn(),
    submitProgressUpdate: vi.fn(),
    updateMilestoneStatus: vi.fn(),
    requestHandover: vi.fn(),
    approveCompletion: vi.fn(),
    submitChangeRequest: vi.fn(),
  },
  storageService: {
    uploadFile: vi.fn(),
    deleteFile: vi.fn(),
    createSignedUrl: vi.fn(),
  },
}));

vi.mock('../../hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('../../services/api/executionService', () => ({ executionService }));
vi.mock('../../services/storage/storageService', () => ({
  BUCKETS: { PROGRESS_PHOTOS: 'progress-photos' },
  storageService,
}));
vi.mock('../landowner/ChangeRequests', () => ({
  ChangeRequests: () => null,
}));

import { ExecutionDashboard } from './ExecutionDashboard';

const selectedPackage = {
  id: 'package-1',
  title: 'أعمال الأساسات',
  status: 'assigned',
  assigned_contractor_id: 'contractor-1',
  project: { title: 'فيلا التجمع', owner_id: 'landowner-1' },
};

function renderDashboard() {
  return render(
    <MemoryRouter initialEntries={['/execution/packages/package-1']}>
      <Routes>
        <Route path="/execution/packages/:packageId" element={<ExecutionDashboard />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ExecutionDashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.user = { id: 'landowner-1' };
    auth.isLandowner = true;
    auth.isContractor = false;
    executionService.getMyExecutionPackages.mockResolvedValue([selectedPackage]);
    executionService.getMilestones.mockResolvedValue([]);
  });

  it('allows the landowner to create a milestone', async () => {
    executionService.createMilestone.mockResolvedValue({ id: 'milestone-1', status: 'pending' });
    renderDashboard();

    fireEvent.change(await screen.findByLabelText('عنوان المرحلة'), { target: { value: 'الفحص الهندسي' } });
    fireEvent.change(screen.getByLabelText('وصف المرحلة'), { target: { value: 'فحص القواعد والأساسات والتسليم.' } });
    fireEvent.click(screen.getByText('إضافة المرحلة'));

    await waitFor(() => expect(executionService.createMilestone).toHaveBeenCalledWith(
      'package-1',
      expect.objectContaining({
        title: 'الفحص الهندسي',
        description: 'فحص القواعد والأساسات والتسليم.',
        sequenceOrder: 1,
      }),
    ));
  });

  it('does not let an Admin review or complete through the execution UI', async () => {
    auth.user = { id: 'admin-1' };
    auth.isLandowner = false;
    auth.isContractor = false;
    executionService.getMilestones.mockResolvedValue([{
      id: 'milestone-1',
      title: 'مرحلة التسليم',
      description: 'تسليم المرحلة',
      sequence_order: 1,
      status: 'submitted_for_review',
      progress_updates: [],
    }]);
    renderDashboard();

    expect(await screen.findByText(/مرحلة التسليم/)).toBeTruthy();
    expect(screen.queryByText('اعتماد المرحلة')).toBeNull();
    expect(screen.queryByText('اعتماد الاكتمال')).toBeNull();
  });

  it('shows completion eligibility and requires confirmation', async () => {
    executionService.getMyExecutionPackages.mockResolvedValue([{
      ...selectedPackage,
      status: 'pending_handover',
    }]);
    executionService.getMilestones.mockResolvedValue([
      { id: 'm1', title: 'الأساسات', sequence_order: 1, status: 'approved', progress_updates: [] },
      { id: 'm2', title: 'السقف', sequence_order: 2, status: 'submitted_for_review', progress_updates: [] },
    ]);
    renderDashboard();

    expect(await screen.findByText(/لم تعتمد بعد/)).toBeTruthy();
    const disabledButton = screen.getByText('اعتماد الاكتمال').closest('button');
    expect(disabledButton.disabled).toBe(true);
    fireEvent.click(disabledButton);
    expect(executionService.approveCompletion).not.toHaveBeenCalled();

    executionService.getMilestones.mockResolvedValue([
      { id: 'm1', title: 'الأساسات', sequence_order: 1, status: 'approved', progress_updates: [] },
      { id: 'm2', title: 'السقف', sequence_order: 2, status: 'approved', progress_updates: [] },
    ]);
  });

  it('opens completion confirmation, cancels safely, confirms once, and blocks double click', async () => {
    executionService.getMyExecutionPackages.mockResolvedValue([{
      ...selectedPackage,
      status: 'pending_handover',
    }]);
    executionService.getMilestones.mockResolvedValue([
      { id: 'm1', title: 'الأساسات', sequence_order: 1, status: 'approved', progress_updates: [] },
    ]);
    executionService.approveCompletion.mockResolvedValue({ success: true });
    renderDashboard();

    const completeButton = (await screen.findAllByText('اعتماد الاكتمال'))[0];
    fireEvent.click(completeButton);
    expect(await screen.findByText('اعتماد اكتمال الحزمة نهائيًا')).toBeTruthy();
    fireEvent.click(screen.getByText('إلغاء'));
    expect(screen.queryByText('اعتماد اكتمال الحزمة نهائيًا')).toBeNull();
    expect(executionService.approveCompletion).not.toHaveBeenCalled();

    const reopenButton = (await screen.findAllByText('اعتماد الاكتمال'))[0];
    fireEvent.click(reopenButton);
    const modalConfirm = (await screen.findAllByText('اعتماد الاكتمال')).at(-1);
    fireEvent.click(modalConfirm);
    fireEvent.click(modalConfirm);

    await waitFor(() => expect(executionService.approveCompletion).toHaveBeenCalledTimes(1));
  });

  it('shows a stale-state server rejection for completion', async () => {
    executionService.getMyExecutionPackages.mockResolvedValue([{
      ...selectedPackage,
      status: 'pending_handover',
    }]);
    executionService.getMilestones.mockResolvedValue([
      { id: 'm1', title: 'الأساسات', sequence_order: 1, status: 'approved', progress_updates: [] },
    ]);
    executionService.approveCompletion.mockRejectedValue({
      code: '23514',
      message: 'All milestones must be approved',
    });
    renderDashboard();

    fireEvent.click((await screen.findAllByText('اعتماد الاكتمال'))[0]);
    fireEvent.click((await screen.findAllByText('اعتماد الاكتمال')).at(-1));
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('shows cleanup-specific failure after upload and RPC failure', async () => {
    auth.user = { id: 'contractor-1' };
    auth.isLandowner = false;
    auth.isContractor = true;
    executionService.getMyExecutionPackages.mockResolvedValue([{
      ...selectedPackage,
      status: 'in_progress',
    }]);
    executionService.getMilestones.mockResolvedValue([{
      id: 'milestone-1',
      title: 'مرحلة التنفيذ',
      description: 'تنفيذ المرحلة',
      sequence_order: 1,
      status: 'in_progress',
      progress_updates: [],
    }]);
    executionService.submitProgressUpdate.mockRejectedValue({
      code: '23514',
      message: 'private submission failure',
    });
    storageService.deleteFile.mockRejectedValue({
      code: '42501',
      message: 'private cleanup failure',
    });
    storageService.uploadFile.mockResolvedValue({
      path: 'package-1/milestone-1/contractor-1-site.jpg',
    });
    renderDashboard();

    fireEvent.change(await screen.findByLabelText('ملاحظات التقدم'), { target: { value: 'تم إنجاز العمل المؤقت.' } });
    fireEvent.change(screen.getByLabelText('نسبة الاكتمال'), { target: { value: '40' } });
    const fileInput = screen.getByLabelText('صورة التقدم (اختياري)');
    const photo = new File(['photo'], 'site.jpg', { type: 'image/jpeg' });
    Object.defineProperty(fileInput, 'files', { configurable: true, value: [photo] });
    fireEvent.change(fileInput, {
      target: { files: [photo] },
    });
    fireEvent.click(screen.getByText('إرسال التقدم'));

    await waitFor(() => expect(storageService.uploadFile).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(executionService.submitProgressUpdate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(storageService.deleteFile).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/فشل إرسال التقدم وفشل تنظيف ملف الدليل المرفوع/)).toBeTruthy();
    expect(screen.queryByText(/تم إرسال التقدم/)).toBeNull();
  });
});
