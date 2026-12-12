import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const {
  getChangeRequests,
  submitChangeRequest,
  getPackageById,
  getMilestones,
  updateMilestoneStatus,
  submitProgressUpdate,
  requestHandover,
  approveCompletion,
  uploadFile,
  createSignedUrl,
  showNotification,
  authState,
} = vi.hoisted(() => ({
  getChangeRequests: vi.fn(),
  submitChangeRequest: vi.fn(),
  getPackageById: vi.fn(),
  getMilestones: vi.fn(),
  updateMilestoneStatus: vi.fn(),
  submitProgressUpdate: vi.fn(),
  requestHandover: vi.fn(),
  approveCompletion: vi.fn(),
  uploadFile: vi.fn(),
  createSignedUrl: vi.fn(),
  showNotification: vi.fn(),
  authState: { user: { id: 'x' }, role: 'landowner' },
}));

vi.mock('../../services/api/packageService', () => ({
  packageService: { getPackageById },
}));
vi.mock('../../services/api/executionService', () => ({
  executionService: {
    getChangeRequests,
    submitChangeRequest,
    getMilestones,
    updateMilestoneStatus,
    submitProgressUpdate,
    requestHandover,
    approveCompletion,
  },
}));
vi.mock('../../services/storage/storageService', () => ({
  BUCKETS: { PROGRESS_PHOTOS: 'progress-photos' },
  storageService: { uploadFile, createSignedUrl },
  validateStorageFile: (_bucket, file) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('type');
    return true;
  },
}));
vi.mock('../../context/NotificationContext', () => ({
  useNotification: () => ({ showNotification }),
}));
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => authState,
}));

import { ExecutionPackagePage } from './ExecutionPackagePage';

function renderPage(packageId = 'pkg-1') {
  return render(
    <MemoryRouter initialEntries={[`/execution/packages/${packageId}`]}>
      <Routes>
        <Route path="/execution/packages/:packageId" element={<ExecutionPackagePage />} />
        <Route path="/execution" element={<div>قائمة الحزم</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

const samplePackage = {
  id: 'pkg-1',
  title: 'الهيكل الخرساني',
  status: 'assigned',
  assigned_contractor_id: 'c-1',
  estimated_budget: 1200000,
  target_duration_days: 90,
  scope_of_work: 'صب القواعد والأعمدة والأسقف',
  projects: { id: 'prj-1', title: 'فيلا التجمع', city: 'القاهرة', district: 'التجمع الخامس', owner_id: 'o-1' },
  assigned_contractor: { id: 'c-1', business_name: 'شركة الأهرام للمقاولات', years_of_experience: 12 },
  milestones: [
    { id: 'm3', title: 'الأعمدة', status: 'pending', sequence_order: 3, payment_percentage: 30 },
    { id: 'm1', title: 'الحفر', status: 'approved', sequence_order: 1, payment_percentage: 20 },
    { id: 'm2', title: 'القواعد', status: 'in_progress', sequence_order: 2, payment_percentage: 25 },
  ],
};

const reviewPackage = {
  ...samplePackage,
  milestones: samplePackage.milestones.map((m) =>
    m.id === 'm2' ? { ...m, status: 'submitted_for_review' } : m,
  ),
};

// الحزمة من getPackageById والمراحل (مع progress_updates) من getMilestones.
function mockLoad(pkg) {
  getPackageById.mockResolvedValue(pkg);
  getMilestones.mockResolvedValue(pkg.milestones);
}

function setUser(id, role) {
  authState.user = { id };
  authState.role = role;
}

function resetAll() {
  [
    getChangeRequests,
    submitChangeRequest,
    getPackageById,
    getMilestones,
    updateMilestoneStatus,
    submitProgressUpdate,
    requestHandover,
    approveCompletion,
    uploadFile,
    createSignedUrl,
    showNotification,
  ].forEach((fn) => fn.mockReset());
}

describe('ExecutionPackagePage (BM-019 details)', () => {
  beforeEach(() => {
    resetAll();
    setUser('x', 'landowner');
  });

  it('shows a loading indicator while fetching', () => {
    const pending = new Promise(() => {});
    getPackageById.mockReturnValue(pending);
    getMilestones.mockReturnValue(pending);
    getChangeRequests.mockReturnValue(pending);
    renderPage();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('loads the package and its milestones by the route param', async () => {
    mockLoad(samplePackage);
    renderPage('pkg-1');
    await screen.findByText('بيانات الحزمة');
    expect(getPackageById).toHaveBeenCalledWith('pkg-1');
    expect(getMilestones).toHaveBeenCalledWith('pkg-1');
  });

  it('renders package, project, contractor and ordered milestones', async () => {
    mockLoad(samplePackage);
    renderPage();

    expect(await screen.findByRole('heading', { name: 'الهيكل الخرساني' })).toBeInTheDocument();
    expect(screen.getByText('تم التعيين')).toBeInTheDocument();
    expect(screen.getByText('فيلا التجمع')).toBeInTheDocument();
    expect(screen.getByText('شركة الأهرام للمقاولات')).toBeInTheDocument();
    expect(screen.getByText('1 من 3 مراحل معتمدة')).toBeInTheDocument();

    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('الحفر');
    expect(items[1]).toHaveTextContent('القواعد');
    expect(items[2]).toHaveTextContent('الأعمدة');
  });

  it('shows empty milestones and no-contractor messages', async () => {
    mockLoad({ ...samplePackage, assigned_contractor: null, milestones: [] });
    renderPage();

    expect(await screen.findByText('لم يتم تعيين مقاول بعد.')).toBeInTheDocument();
    expect(screen.getByText('لم يتم تحديد مراحل التنفيذ بعد.')).toBeInTheDocument();
  });

  it('shows the unavailable state when the package is missing or hidden by RLS', async () => {
    getPackageById.mockRejectedValue({ code: 'PGRST116' });
    getMilestones.mockResolvedValue([]);
    renderPage();

    expect(
      await screen.findByText('هذه الحزمة غير متاحة أو ليس لديك صلاحية الوصول إليها.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows an Arabic error and recovers on retry', async () => {
    getPackageById.mockRejectedValueOnce({ status: 0 });
    mockLoad(samplePackage);
    renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('تعذر الاتصال بالخدمة');

    fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByText('بيانات الحزمة')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('has a back link to the execution list', async () => {
    mockLoad(samplePackage);
    renderPage();

    const back = await screen.findByRole('link', { name: /العودة إلى قائمة الحزم/ });
    expect(back).toHaveAttribute('href', '/execution');
  });
});

describe('ExecutionPackagePage (BM-020 milestone actions)', () => {
  beforeEach(resetAll);

  it('shows no action buttons to an unrelated user', async () => {
    setUser('x', 'landowner');
    mockLoad(samplePackage);
    renderPage();
    await screen.findByText('بيانات الحزمة');
    expect(screen.queryByRole('button', { name: 'إرسال للمراجعة' })).toBeNull();
  });

  it('contractor submits an in_progress milestone, then the package reloads', async () => {
    setUser('c-1', 'contractor');
    mockLoad(samplePackage);
    updateMilestoneStatus.mockResolvedValue({});
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'إرسال للمراجعة' }));

    await waitFor(() =>
      expect(updateMilestoneStatus).toHaveBeenCalledWith('m2', 'submitted_for_review', null),
    );
    await waitFor(() => expect(getPackageById).toHaveBeenCalledTimes(2));
    expect(getMilestones).toHaveBeenCalledTimes(2);
    expect(showNotification).toHaveBeenCalledWith('تم إرسال المرحلة للمراجعة.', 'success');
  });

  it('contractor cannot start a pending milestone before the previous one is approved', async () => {
    setUser('c-1', 'contractor');
    mockLoad(samplePackage);
    renderPage();
    await screen.findByText('بيانات الحزمة');
    expect(screen.queryByRole('button', { name: 'بدء التنفيذ' })).toBeNull();
  });

  it('prevents double clicks while the request is running', async () => {
    setUser('c-1', 'contractor');
    mockLoad(samplePackage);
    updateMilestoneStatus.mockReturnValue(new Promise(() => {}));
    renderPage();

    const button = await screen.findByRole('button', { name: 'إرسال للمراجعة' });
    fireEvent.click(button);
    fireEvent.click(button);

    expect(updateMilestoneStatus).toHaveBeenCalledTimes(1);
  });

  it('shows an Arabic error notification when the RPC fails and does not reload', async () => {
    setUser('c-1', 'contractor');
    mockLoad(samplePackage);
    updateMilestoneStatus.mockRejectedValue({ code: '42501' });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'إرسال للمراجعة' }));

    await waitFor(() =>
      expect(showNotification).toHaveBeenCalledWith(
        expect.stringContaining('ليس لديك الصلاحيات الكافية'),
        'error',
      ),
    );
    expect(getPackageById).toHaveBeenCalledTimes(1);
  });

  it('owner approves a submitted milestone', async () => {
    setUser('o-1', 'landowner');
    mockLoad(reviewPackage);
    updateMilestoneStatus.mockResolvedValue({});
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'اعتماد المرحلة' }));

    await waitFor(() =>
      expect(updateMilestoneStatus).toHaveBeenCalledWith('m2', 'approved', null),
    );
  });

  it('owner must enter notes before requesting rework', async () => {
    setUser('o-1', 'landowner');
    mockLoad(reviewPackage);
    updateMilestoneStatus.mockResolvedValue({});
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'طلب إعادة عمل' }));
    fireEvent.click(screen.getByRole('button', { name: 'إرسال طلب إعادة العمل' }));

    expect(screen.getByText('يرجى كتابة ملاحظات إعادة العمل.')).toBeInTheDocument();
    expect(updateMilestoneStatus).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('ملاحظات إعادة العمل'), {
      target: { value: '  تصحيح تسليح القواعد  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'إرسال طلب إعادة العمل' }));

    await waitFor(() =>
      expect(updateMilestoneStatus).toHaveBeenCalledWith(
        'm2',
        'rework_required',
        'تصحيح تسليح القواعد',
      ),
    );
  });

  it('hides all actions when the package is pending_handover', async () => {
    setUser('o-1', 'landowner');
    mockLoad({ ...reviewPackage, status: 'pending_handover' });
    renderPage();
    await screen.findByText('بيانات الحزمة');
    expect(screen.queryByRole('button', { name: 'اعتماد المرحلة' })).toBeNull();
  });
});

describe('ExecutionPackagePage (BM-021 progress updates)', () => {
  beforeEach(resetAll);

  const photo = () => new File(['x'], 'photo.jpg', { type: 'image/jpeg' });

  function fillForm(file) {
    fireEvent.change(screen.getByLabelText('ملاحظات التقدم'), { target: { value: '  تم صب القواعد  ' } });
    fireEvent.change(screen.getByLabelText('نسبة الإنجاز (من 0 إلى 100)'), { target: { value: '50' } });
    if (file) fireEvent.change(screen.getByLabelText('صور الموقع (اختياري)'), { target: { files: [file] } });
  }

  it('shows the add-update button only to the assigned contractor on an in_progress milestone', async () => {
    setUser('o-1', 'landowner');
    mockLoad(samplePackage);
    const { unmount } = renderPage();
    await screen.findByText('بيانات الحزمة');
    expect(screen.queryByRole('button', { name: 'إضافة تحديث تقدم' })).toBeNull();
    unmount();

    setUser('c-1', 'contractor');
    renderPage();
    expect(await screen.findAllByRole('button', { name: 'إضافة تحديث تقدم' })).toHaveLength(1);
  });

  it('uploads photos first, then saves paths (not URLs) and reloads', async () => {
    setUser('c-1', 'contractor');
    mockLoad(samplePackage);
    uploadFile.mockResolvedValue({});
    submitProgressUpdate.mockResolvedValue({});
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'إضافة تحديث تقدم' }));
    const file = photo();
    fillForm(file);
    fireEvent.click(screen.getByRole('button', { name: 'حفظ التحديث' }));

    await waitFor(() => expect(submitProgressUpdate).toHaveBeenCalledTimes(1));
    expect(uploadFile).toHaveBeenCalledWith(
      'progress-photos',
      expect.stringMatching(/^pkg-1\/m2\/\d+-0-photo\.jpg$/),
      file,
    );
    const [milestoneId, payload] = submitProgressUpdate.mock.calls[0];
    expect(milestoneId).toBe('m2');
    expect(payload).toEqual({
      notes: 'تم صب القواعد',
      percentage: 50,
      photos: [expect.stringMatching(/^pkg-1\/m2\/\d+-0-photo\.jpg$/)],
    });
    expect(payload).not.toHaveProperty('contractor_id');
    expect(showNotification).toHaveBeenCalledWith('تم حفظ تحديث التقدم.', 'success');
    await waitFor(() => expect(getMilestones).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByLabelText('ملاحظات التقدم')).toBeNull());
  });

  it('saves an update without photos and without uploading', async () => {
    setUser('c-1', 'contractor');
    mockLoad(samplePackage);
    submitProgressUpdate.mockResolvedValue({});
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'إضافة تحديث تقدم' }));
    fillForm(null);
    fireEvent.click(screen.getByRole('button', { name: 'حفظ التحديث' }));

    await waitFor(() =>
      expect(submitProgressUpdate).toHaveBeenCalledWith('m2', {
        notes: 'تم صب القواعد',
        percentage: 50,
        photos: [],
      }),
    );
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it('keeps the form open and shows an error when saving fails after upload', async () => {
    setUser('c-1', 'contractor');
    mockLoad(samplePackage);
    uploadFile.mockResolvedValue({});
    submitProgressUpdate.mockRejectedValue({ code: '42501' });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'إضافة تحديث تقدم' }));
    fillForm(photo());
    fireEvent.click(screen.getByRole('button', { name: 'حفظ التحديث' }));

    await waitFor(() =>
      expect(showNotification).toHaveBeenCalledWith(
        expect.stringContaining('تم رفع بعض الصور لكن لم يتم حفظ التحديث'),
        'error',
      ),
    );
    expect(screen.getByLabelText('ملاحظات التقدم')).toBeInTheDocument();
    expect(getPackageById).toHaveBeenCalledTimes(1);
  });

  it('shows previous updates from getMilestones and loads signed photo URLs on demand', async () => {
    setUser('x', 'landowner');
    const withUpdates = {
      ...samplePackage,
      milestones: samplePackage.milestones.map((m) =>
        m.id === 'm2'
          ? {
              ...m,
              progress_updates: [
                {
                  id: 'u1',
                  notes: 'تم صب القواعد',
                  percentage_completed: 60,
                  photos: ['pkg-1/m2/a.jpg'],
                  created_at: '2026-11-20T10:00:00Z',
                },
              ],
            }
          : m,
      ),
    };
    mockLoad(withUpdates);
    createSignedUrl.mockResolvedValue('https://signed.test/a.jpg');
    renderPage();

    expect(await screen.findByText('تم صب القواعد')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'عرض الصور (1)' }));

    expect(await screen.findByAltText('صورة تقدم 1')).toHaveAttribute('src', 'https://signed.test/a.jpg');
    expect(createSignedUrl).toHaveBeenCalledWith('progress-photos', 'pkg-1/m2/a.jpg', 300);
  });
});

describe('ExecutionPackagePage (BM-023 handover)', () => {
  beforeEach(resetAll);

  const allApproved = (status) => ({
    ...samplePackage,
    status,
    milestones: samplePackage.milestones.map((m) => ({ ...m, status: 'approved' })),
  });

  it('contractor requests handover after confirmation, then the package reloads', async () => {
    setUser('c-1', 'contractor');
    mockLoad(allApproved('in_progress'));
    requestHandover.mockResolvedValue({});
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'طلب الاستلام' }));
    expect(requestHandover).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد طلب الاستلام' }));

    await waitFor(() => expect(requestHandover).toHaveBeenCalledWith('pkg-1'));
    expect(showNotification).toHaveBeenCalledWith('تم إرسال طلب الاستلام إلى المالك.', 'success');
    await waitFor(() => expect(getPackageById).toHaveBeenCalledTimes(2));
  });

  it('shows a notice without a button when the package is still assigned', async () => {
    setUser('c-1', 'contractor');
    mockLoad(allApproved('assigned'));
    renderPage();

    expect(await screen.findByText(/لم تنتقل لحالة قيد التنفيذ/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'طلب الاستلام' })).toBeNull();
  });

  it('owner approves completion when pending_handover', async () => {
    setUser('o-1', 'landowner');
    mockLoad(allApproved('pending_handover'));
    approveCompletion.mockResolvedValue({});
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'اعتماد اكتمال الحزمة' }));
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد الاعتماد' }));

    await waitFor(() => expect(approveCompletion).toHaveBeenCalledWith('pkg-1'));
    expect(showNotification).toHaveBeenCalledWith('تم اعتماد اكتمال الحزمة.', 'success');
  });

  it('contractor sees a waiting message and no approve button', async () => {
    setUser('c-1', 'contractor');
    mockLoad(allApproved('pending_handover'));
    renderPage();

    expect(await screen.findByText(/بانتظار اعتماد المالك/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'اعتماد اكتمال الحزمة' })).toBeNull();
  });

  it('shows an Arabic error and keeps the dialog open when the RPC fails', async () => {
    setUser('c-1', 'contractor');
    mockLoad(allApproved('in_progress'));
    requestHandover.mockRejectedValue(Object.assign(new Error('denied'), { code: '42501' }));
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'طلب الاستلام' }));
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد طلب الاستلام' }));

    await waitFor(() =>
      expect(showNotification).toHaveBeenCalledWith(
        expect.stringContaining('ليس لديك الصلاحيات الكافية'),
        'error',
      ),
    );
    expect(screen.getByRole('button', { name: 'تأكيد طلب الاستلام' })).toBeInTheDocument();
    expect(getPackageById).toHaveBeenCalledTimes(1);
  });

  it('shows the completed message for a completed package', async () => {
    setUser('o-1', 'landowner');
    mockLoad(allApproved('completed'));
    renderPage();
    expect(await screen.findByText('تم اكتمال الحزمة.')).toBeInTheDocument();
  });
});

describe('ExecutionPackagePage (BM-022 change requests)', () => {
  beforeEach(resetAll);

  const sampleRequests = [
    {
      id: 'cr-1',
      title: 'تعميق القواعد',
      status: 'submitted',
      reason: 'طبيعة التربة',
      scope_change_description: 'زيادة العمق',
      cost_impact: 50000,
      time_impact_days: 7,
      decision_notes: null,
      created_at: '2026-11-20T10:00:00Z',
      requester: { full_name: 'أحمد المقاول' },
    },
  ];

  const inProgress = { ...samplePackage, status: 'in_progress' };

  function fillRequest() {
    fireEvent.change(screen.getByLabelText('عنوان الطلب'), { target: { value: '  تعميق القواعد  ' } });
    fireEvent.change(screen.getByLabelText('سبب التغيير'), { target: { value: 'طبيعة التربة' } });
    fireEvent.change(screen.getByLabelText('وصف التغيير في النطاق'), { target: { value: 'زيادة العمق' } });
    fireEvent.change(screen.getByLabelText('الأثر المالي بالجنيه (يمكن أن يكون سالبًا)'), {
      target: { value: '50000' },
    });
    fireEvent.change(screen.getByLabelText('الأثر الزمني بالأيام (يمكن أن يكون سالبًا)'), {
      target: { value: '7' },
    });
  }

  it('shows existing change requests with the requester name', async () => {
    setUser('x', 'landowner');
    mockLoad(inProgress);
    getChangeRequests.mockResolvedValue(sampleRequests);
    renderPage();

    expect(await screen.findByText('تعميق القواعد')).toBeInTheDocument();
    expect(screen.getByText(/أحمد المقاول/)).toBeInTheDocument();
    expect(getChangeRequests).toHaveBeenCalledWith('pkg-1');
  });

  it('contractor creates a request, then the list reloads', async () => {
    setUser('c-1', 'contractor');
    mockLoad(inProgress);
    getChangeRequests.mockResolvedValue([]);
    submitChangeRequest.mockResolvedValue({});
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'طلب تغيير جديد' }));
    fillRequest();
    fireEvent.click(screen.getByRole('button', { name: 'إرسال طلب التغيير' }));

    await waitFor(() =>
      expect(submitChangeRequest).toHaveBeenCalledWith('pkg-1', {
        title: 'تعميق القواعد',
        reason: 'طبيعة التربة',
        scope_change_description: 'زيادة العمق',
        cost_impact: 50000,
        time_impact_days: 7,
      }),
    );
    expect(showNotification).toHaveBeenCalledWith(
      'تم إرسال طلب التغيير، بانتظار قرار المالك.',
      'success',
    );
    await waitFor(() => expect(getChangeRequests).toHaveBeenCalledTimes(2));
  });

  it('owner can create too, but admin and strangers cannot', async () => {
    setUser('o-1', 'landowner');
    mockLoad(inProgress);
    getChangeRequests.mockResolvedValue([]);
    const { unmount } = renderPage();
    expect(await screen.findByRole('button', { name: 'طلب تغيير جديد' })).toBeInTheDocument();
    unmount();

    setUser('a-1', 'admin');
    renderPage();
    await screen.findByText('طلبات التغيير');
    expect(screen.queryByRole('button', { name: 'طلب تغيير جديد' })).toBeNull();
  });

  it('hides the create button on a completed package', async () => {
    setUser('c-1', 'contractor');
    mockLoad({ ...samplePackage, status: 'completed' });
    getChangeRequests.mockResolvedValue([]);
    renderPage();
    await screen.findByText('طلبات التغيير');
    expect(screen.queryByRole('button', { name: 'طلب تغيير جديد' })).toBeNull();
  });

  it('keeps the form open and shows an Arabic error when creating fails', async () => {
    setUser('c-1', 'contractor');
    mockLoad(inProgress);
    getChangeRequests.mockResolvedValue([]);
    submitChangeRequest.mockRejectedValue(Object.assign(new Error('denied'), { code: '42501' }));
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'طلب تغيير جديد' }));
    fillRequest();
    fireEvent.click(screen.getByRole('button', { name: 'إرسال طلب التغيير' }));

    await waitFor(() =>
      expect(showNotification).toHaveBeenCalledWith(
        expect.stringContaining('ليس لديك الصلاحيات الكافية'),
        'error',
      ),
    );
    expect(screen.getByLabelText('عنوان الطلب')).toBeInTheDocument();
    expect(getChangeRequests).toHaveBeenCalledTimes(1);
  });

  it('shows the error inside the card only and the page still works, then recovers on retry', async () => {
    setUser('x', 'landowner');
    mockLoad(inProgress);
    getChangeRequests.mockRejectedValueOnce({ code: '42501' });
    getChangeRequests.mockResolvedValueOnce(sampleRequests);
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('ليس لديك الصلاحيات الكافية');
    expect(screen.getByText('بيانات الحزمة')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByText('تعميق القواعد')).toBeInTheDocument();
  });
});