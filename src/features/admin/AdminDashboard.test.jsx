import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { adminService, storageService } = vi.hoisted(() => ({
  adminService: {
    getPlatformStats: vi.fn(),
    getPendingVerifications: vi.fn(),
    verifyContractor: vi.fn(),
    getUsers: vi.fn(),
    getUserById: vi.fn(),
  },
  storageService: {
    createSignedUrl: vi.fn(),
  },
}));

vi.mock('../../services/api/adminService', () => ({ adminService }));
vi.mock('../../services/storage/storageService', () => ({
  BUCKETS: { VERIFICATION_DOCS: 'verification-docs' },
  storageService,
}));

import { AdminDashboard } from './AdminDashboard';

function renderAdminDashboard(path = '/admin') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AdminDashboard />
    </MemoryRouter>,
  );
}

const verification = {
  id: 'contractor-1',
  business_name: 'Example Contracting',
  verification_documents: [{
    id: 'document-1',
    document_type: 'tax_card',
    file_name: 'tax-card.pdf',
    file_path: 'contractor-1/tax-card.pdf',
  }],
};

const dashboardMetrics = {
  counts: {
    totalUsers: 12,
    totalLandowners: 4,
    totalContractors: 6,
    pendingVerifications: 2,
    approvedContractors: 3,
    rejectedVerifications: 1,
    totalProjects: 5,
    openProjects: 2,
    projectsInProgress: 1,
    completedProjects: 1,
    pendingReports: 0,
    investigatingReports: 0,
    resolvedReports: 0,
    dismissedReports: 0,
  },
  recentActivity: [],
};

describe('AdminDashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    adminService.getPlatformStats.mockResolvedValue(dashboardMetrics);
    adminService.getPendingVerifications.mockResolvedValue([verification]);
    adminService.getUsers.mockResolvedValue({
      users: [{
        id: 'landowner-1',
        full_name: 'User One',
        email: 'user@example.com',
        phone: '01000000000',
        city: 'Cairo',
        role: 'landowner',
        created_at: '2026-12-01T00:00:00.000Z',
      }],
      total: 1,
      page: 1,
      pageSize: 20,
    });
    adminService.getUserById.mockResolvedValue({
      id: 'landowner-1',
      full_name: 'User One',
      email: 'user@example.com',
      phone: '01000000000',
      city: 'Cairo',
      role: 'landowner',
      created_at: '2026-12-01T00:00:00.000Z',
    });
    storageService.createSignedUrl.mockResolvedValue('https://signed.example/document');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lets admins open verification files through short-lived signed URLs', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    renderAdminDashboard();

    fireEvent.click(await screen.findByRole('button', { name: 'عرض المستند' }));

    await waitFor(() => {
      expect(storageService.createSignedUrl).toHaveBeenCalledWith(
        'verification-docs',
        'contractor-1/tax-card.pdf',
        300,
      );
      expect(open).toHaveBeenCalledWith(
        'https://signed.example/document',
        '_blank',
        'noopener,noreferrer',
      );
    });
  });

  it('rejects a verification record that points outside the contractor folder', async () => {
    adminService.getPendingVerifications.mockResolvedValue([{
      ...verification,
      verification_documents: [{
        ...verification.verification_documents[0],
        file_path: 'another-contractor/tax-card.pdf',
      }],
    }]);
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    renderAdminDashboard();

    fireEvent.click(await screen.findByRole('button', { name: 'عرض المستند' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('مساره لا يطابق مجلد المقاول');
    expect(storageService.createSignedUrl).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it('rejects backslashes in a verification object path', async () => {
    adminService.getPendingVerifications.mockResolvedValue([{
      ...verification,
      verification_documents: [{
        ...verification.verification_documents[0],
        file_path: 'contractor-1/..\\outside.pdf',
      }],
    }]);
    renderAdminDashboard();

    fireEvent.click(await screen.findByRole('button', { name: 'عرض المستند' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('مساره لا يطابق مجلد المقاول');
    expect(storageService.createSignedUrl).not.toHaveBeenCalled();
  });

  it('surfaces a safe retryable error when dashboard data cannot load', async () => {
    adminService.getPendingVerifications.mockRejectedValue({
      code: '42501',
      message: 'private database diagnostic',
    });
    renderAdminDashboard();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ليس لديك الصلاحيات الكافية');
    expect(alert).not.toHaveTextContent('private database diagnostic');
    expect(screen.getByRole('button', { name: 'إعادة المحاولة' })).toBeInTheDocument();
  });

  it('shows persisted metrics, explicit definitions, and the scoped empty activity state', async () => {
    renderAdminDashboard();

    const userMetric = await screen.findByText('حسابات المستخدمين');
    expect(userMetric.parentElement).toHaveTextContent('12');
    expect(screen.getByText('حالتها open_for_proposals.')).toBeInTheDocument();
    expect(screen.getByText('آخر نشاط إداري موثق')).toBeInTheDocument();
    expect(screen.getByText('لا توجد أحداث إدارية موثقة ضمن هذا النطاق.')).toBeInTheDocument();
    expect(screen.getByText(/ليس سجلًا كاملًا لكل نشاط المنصة/)).toBeInTheDocument();
    expect(screen.getByText('بلاغات معلقة').parentElement).toHaveTextContent('0');
  });

  it('renders only the safe summary for a recorded Admin activity event', async () => {
    adminService.getPlatformStats.mockResolvedValue({
      ...dashboardMetrics,
      recentActivity: [{
        action: 'ADMIN_RESOLVE_REPORT',
        actorName: 'Admin User',
        createdAt: '2026-12-12T00:00:00.000Z',
      }],
    });
    renderAdminDashboard();

    expect(await screen.findByText('سُجّل تحديث حالة بلاغ.')).toBeInTheDocument();
    expect(screen.getByText(/Admin User/)).toBeInTheDocument();
  });

  it('keeps successful metrics visible when verification data fails', async () => {
    adminService.getPendingVerifications.mockRejectedValue({
      code: '42501',
      message: 'private permission details',
    });
    renderAdminDashboard();

    expect(await screen.findByText('حسابات المستخدمين')).toBeInTheDocument();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ليس لديك الصلاحيات الكافية');
    expect(alert).not.toHaveTextContent('private permission details');
    expect(screen.queryByText('لا توجد طلبات توثيق معلقة حاليًا.')).toBeNull();
  });

  it('does not render zero metrics when the metrics RPC fails', async () => {
    adminService.getPlatformStats.mockRejectedValue({
      code: '42501',
      message: 'private permission details',
    });
    renderAdminDashboard();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ليس لديك الصلاحيات الكافية');
    expect(screen.queryByText('حسابات المستخدمين')).toBeNull();
  });

  it('does not expose raw errors when saving a verification decision fails', async () => {
    adminService.verifyContractor.mockRejectedValue(new Error('private database diagnostic'));
    renderAdminDashboard();

    fireEvent.click(await screen.findByRole('button', { name: 'اعتماد' }));
    fireEvent.click(await screen.findByRole('button', { name: 'اعتماد نهائي' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('حدث خطأ أثناء معالجة الطلب');
    expect(alert).not.toHaveTextContent('private database diagnostic');
  });

  it('requires a rejection reason before rejecting a contractor', async () => {
    renderAdminDashboard('/admin/verifications');

    fireEvent.click(await screen.findByRole('button', { name: 'رفض' }));
    fireEvent.click(await screen.findByRole('button', { name: 'تأكيد الرفض' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('سبب واضح');
    expect(adminService.verifyContractor).not.toHaveBeenCalled();
  });

  it('loads and filters the user directory with search, role, and verification status', async () => {
    renderAdminDashboard('/admin/users');

    expect(await screen.findByText('User One')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('البحث بالاسم أو البريد أو الهاتف'), { target: { value: 'user@example.com' } });
    fireEvent.change(screen.getByLabelText('الدور'), { target: { value: 'contractor' } });
    fireEvent.change(screen.getByLabelText('حالة التوثيق'), { target: { value: 'approved' } });

    await waitFor(() => expect(adminService.getUsers).toHaveBeenLastCalledWith({
      search: 'user@example.com',
      role: 'contractor',
      verificationStatus: 'approved',
      page: 1,
      pageSize: 20,
    }));
  });

  it('opens a user detail view through the admin-only service', async () => {
    renderAdminDashboard('/admin/users');

    fireEvent.click(await screen.findByRole('button', { name: 'عرض التفاصيل' }));

    expect(await screen.findByRole('heading', { name: 'تفاصيل المستخدم' })).toBeInTheDocument();
    expect(adminService.getUserById).toHaveBeenCalledWith('landowner-1');
    expect(await screen.findByText('user@example.com')).toBeInTheDocument();
  });

  it('shows an empty state for a directory with no matching users', async () => {
    adminService.getUsers.mockResolvedValue({ users: [], total: 0, page: 1, pageSize: 20 });
    renderAdminDashboard('/admin/users');

    expect(await screen.findByText('لا توجد حسابات مطابقة لبحثك.')).toBeInTheDocument();
  });
});
