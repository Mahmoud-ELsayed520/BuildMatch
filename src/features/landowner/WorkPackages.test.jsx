import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { WorkPackages } from './WorkPackages';
import { packageService } from '../../services/api/packageService';

const showNotification = vi.fn();

vi.mock('../../context/NotificationContext', () => ({
  useNotification: () => ({ showNotification }),
}));
vi.mock('../../services/api/packageService', () => ({
  packageService: {
    getPackagesByProject: vi.fn(),
    createPackage: vi.fn(),
    updatePackage: vi.fn(),
    publishPackage: vi.fn(),
  },
}));

const draftPackage = {
  id: 'p1',
  title: 'أعمال الأساسات',
  category: 'excavation_foundation',
  description: 'حفر وصب الأساسات للمبنى',
  scope_of_work: 'حفر وصب القواعد والأعمدة',
  estimated_budget: 100000,
  target_duration_days: 30,
  status: 'draft',
  proposals: [{ count: 0 }],
  assigned_contractor: null,
};

const openPackage = { ...draftPackage, id: 'p2', title: 'أعمال الكهرباء', status: 'open', proposals: [{ count: 2 }] };

const renderPackages = (projectStatus = 'draft') =>
  render(
    <MemoryRouter>
      <WorkPackages projectId="1" projectStatus={projectStatus} />
    </MemoryRouter>
  );

describe('WorkPackages', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    packageService.getPackagesByProject.mockResolvedValue([draftPackage, openPackage]);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows Arabic statuses and actions that match each status', async () => {
    renderPackages();
    expect(await screen.findByText('أعمال الأساسات')).toBeTruthy();
    expect(screen.getByText('مسودة')).toBeTruthy();
    expect(screen.getByText('مفتوحة')).toBeTruthy();
    expect(screen.getAllByText('تعديل')).toHaveLength(1);
    expect(screen.getAllByText('نشر الحزمة')).toHaveLength(1);
    expect(screen.getByText('مقارنة العروض (2)')).toBeTruthy();
  });

  it('does not offer package edits or additions after project publication', async () => {
    renderPackages('open_for_proposals');
    expect(await screen.findByText('أعمال الأساسات')).toBeTruthy();
    expect(screen.queryByText('تعديل')).toBeNull();
    expect(screen.queryByText('نشر الحزمة')).toBeNull();
    expect(screen.getByText('إضافة حزمة عمل جديدة').closest('button').disabled).toBe(true);
  });

  it('edits a draft package through the service', async () => {
    packageService.updatePackage.mockResolvedValue({ ...draftPackage, title: 'أعمال الأساسات المعدلة' });
    renderPackages();
    fireEvent.click(await screen.findByText('تعديل'));
    fireEvent.change(screen.getByLabelText('عنوان الحزمة *'), { target: { value: 'أعمال الأساسات المعدلة' } });
    fireEvent.click(screen.getByText('حفظ التعديلات'));

    expect(await screen.findByText('أعمال الأساسات المعدلة')).toBeTruthy();
    expect(packageService.updatePackage).toHaveBeenCalledWith('p1', expect.objectContaining({
      title: 'أعمال الأساسات المعدلة',
      estimated_budget: 100000,
      target_duration_days: 30,
    }));
    expect(showNotification).toHaveBeenCalledWith('تم حفظ تعديلات الحزمة.', 'success');
  });

  it('keeps the modal open with the error when saving fails', async () => {
    packageService.updatePackage.mockRejectedValue({ code: '42501' });
    renderPackages();
    fireEvent.click(await screen.findByText('تعديل'));
    fireEvent.click(screen.getByText('حفظ التعديلات'));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByLabelText('عنوان الحزمة *')).toBeTruthy();
    expect(showNotification).not.toHaveBeenCalled();
  });

  it('does not save an invalid package', async () => {
    packageService.getPackagesByProject.mockResolvedValue([]);
    renderPackages();
    fireEvent.click(await screen.findByText('إضافة حزمة عمل جديدة'));
    fireEvent.click(screen.getByText('إضافة الحزمة'));

    expect(await screen.findByText('يرجى اختيار تصنيف للحزمة.')).toBeTruthy();
    expect(packageService.createPackage).not.toHaveBeenCalled();
  });

  it('adds a package with empty optional fields as null', async () => {
    packageService.getPackagesByProject.mockResolvedValue([]);
    packageService.createPackage.mockResolvedValue({ ...draftPackage, estimated_budget: null, target_duration_days: null });
    renderPackages();
    fireEvent.click(await screen.findByText('إضافة حزمة عمل جديدة'));
    fireEvent.change(screen.getByLabelText('عنوان الحزمة *'), { target: { value: draftPackage.title } });
    fireEvent.change(screen.getByLabelText('التصنيف *'), { target: { value: 'excavation_foundation' } });
    fireEvent.change(screen.getByLabelText('وصف الحزمة *'), { target: { value: draftPackage.description } });
    fireEvent.change(screen.getByLabelText('نطاق العمل بالتفصيل *'), { target: { value: draftPackage.scope_of_work } });
    fireEvent.click(screen.getByText('إضافة الحزمة'));

    await waitFor(() => expect(packageService.createPackage).toHaveBeenCalledWith('1', expect.objectContaining({
      estimated_budget: null,
      target_duration_days: null,
    })));
    expect(await screen.findByText('أعمال الأساسات')).toBeTruthy();
  });

  it('publishes a package only after the service confirms', async () => {
    packageService.publishPackage.mockResolvedValue({ ...draftPackage, status: 'open' });
    renderPackages();
    fireEvent.click(await screen.findByText('نشر الحزمة'));
    fireEvent.click(await screen.findByText('تأكيد النشر'));

    await waitFor(() => expect(screen.queryByText('نشر الحزمة')).toBeNull());
    expect(packageService.publishPackage).toHaveBeenCalledWith('p1');
    expect(showNotification).toHaveBeenCalledWith('تم نشر الحزمة بنجاح.', 'success');
  });

  it('keeps the draft when publishing fails', async () => {
    packageService.publishPackage.mockRejectedValue({ code: '23514' });
    renderPackages();
    fireEvent.click(await screen.findByText('نشر الحزمة'));
    fireEvent.click(await screen.findByText('تأكيد النشر'));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('تأكيد النشر').closest('button').disabled).toBe(false);
    expect(showNotification).not.toHaveBeenCalled();
  });

  it('does not publish when the owner cancels the confirmation', async () => {
    renderPackages();
    fireEvent.click(await screen.findByText('نشر الحزمة'));
    fireEvent.click(await screen.findByText('إلغاء'));
    expect(screen.queryByText('تأكيد النشر')).toBeNull();
    expect(packageService.publishPackage).not.toHaveBeenCalled();
  });

  it('shows a load error and retries', async () => {
    packageService.getPackagesByProject.mockRejectedValueOnce({ code: 'PGRST301' });
    renderPackages();
    expect(await screen.findByText('إعادة المحاولة')).toBeTruthy();
    fireEvent.click(screen.getByText('إعادة المحاولة'));
    expect(await screen.findByText('أعمال الأساسات')).toBeTruthy();
  });
});
