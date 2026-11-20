import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const { getPackageById } = vi.hoisted(() => ({ getPackageById: vi.fn() }));
vi.mock('../../services/api/packageService', () => ({
  packageService: { getPackageById },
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

describe('ExecutionPackagePage (BM-019 details)', () => {
  beforeEach(() => {
    getPackageById.mockReset();
  });

  it('shows a loading indicator while fetching', () => {
    getPackageById.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('loads the package by the route param', async () => {
    getPackageById.mockResolvedValue(samplePackage);
    renderPage('pkg-1');
    await screen.findByText('بيانات الحزمة');
    expect(getPackageById).toHaveBeenCalledWith('pkg-1');
  });

  it('renders package, project, contractor and ordered milestones', async () => {
    getPackageById.mockResolvedValue(samplePackage);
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
    getPackageById.mockResolvedValue({ ...samplePackage, assigned_contractor: null, milestones: [] });
    renderPage();

    expect(await screen.findByText('لم يتم تعيين مقاول بعد.')).toBeInTheDocument();
    expect(screen.getByText('لم يتم تحديد مراحل التنفيذ بعد.')).toBeInTheDocument();
  });

  it('shows the unavailable state when the package is missing or hidden by RLS', async () => {
    getPackageById.mockRejectedValue({ code: 'PGRST116' });
    renderPage();

    expect(
      await screen.findByText('هذه الحزمة غير متاحة أو ليس لديك صلاحية الوصول إليها.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows an Arabic error and recovers on retry', async () => {
    getPackageById.mockRejectedValueOnce({ status: 0 });
    getPackageById.mockResolvedValueOnce(samplePackage);
    renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('تعذر الاتصال بالخدمة');

    fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByText('بيانات الحزمة')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('has a back link to the execution list', async () => {
    getPackageById.mockResolvedValue(samplePackage);
    renderPage();

    const back = await screen.findByRole('link', { name: /العودة إلى قائمة الحزم/ });
    expect(back).toHaveAttribute('href', '/execution');
  });
});