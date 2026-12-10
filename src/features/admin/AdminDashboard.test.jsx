import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { getPlatformStats, getPendingVerifications, getAuditLogs } = vi.hoisted(() => ({
  getPlatformStats: vi.fn(),
  getPendingVerifications: vi.fn(),
  getAuditLogs: vi.fn(),
}));
vi.mock('../../services/api/adminService', () => ({
  adminService: { getPlatformStats, getPendingVerifications, getAuditLogs },
}));

import { AdminDashboard } from './AdminDashboard';

const ar = (n) => n.toLocaleString('ar-EG');
const stats = { totalProjects: 7, totalContractors: 12, totalPackages: 20 };
const pendingItem = (i) => ({
  id: `c-${i}`,
  business_name: `شركة ${i}`,
  profiles: { full_name: `مهندس ${i}`, phone: '0100000000' },
  verification_documents: [{ id: 'd1' }, { id: 'd2' }],
});

const renderDash = () =>
  render(
    <MemoryRouter>
      <AdminDashboard />
    </MemoryRouter>,
  );

describe('AdminDashboard (BM-024 / BM-026)', () => {
  beforeEach(() => {
    getPlatformStats.mockReset();
    getPendingVerifications.mockReset();
    getAuditLogs.mockReset();
    getAuditLogs.mockResolvedValue([]);
  });

  it('shows loading indicators while fetching', () => {
    getPlatformStats.mockReturnValue(new Promise(() => {}));
    getPendingVerifications.mockReturnValue(new Promise(() => {}));
    getAuditLogs.mockReturnValue(new Promise(() => {}));
    renderDash();
    expect(screen.getAllByRole('status')).toHaveLength(3);
  });

  it('renders platform stats and the pending count', async () => {
    getPlatformStats.mockResolvedValue(stats);
    getPendingVerifications.mockResolvedValue([pendingItem(1), pendingItem(2)]);
    renderDash();

    expect(await screen.findByText(ar(12))).toBeInTheDocument();
    expect(screen.getByText(ar(7))).toBeInTheDocument();
    expect(screen.getByText(ar(20))).toBeInTheDocument();
    expect(screen.getByText(ar(2))).toBeInTheDocument();
  });

  it('lists pending contractors without decision buttons', async () => {
    getPlatformStats.mockResolvedValue(stats);
    getPendingVerifications.mockResolvedValue([pendingItem(1)]);
    renderDash();

    expect(await screen.findByText('شركة 1')).toBeInTheDocument();
    expect(screen.getByText(/مهندس 1/)).toBeInTheDocument();
    expect(screen.getByText(`${ar(2)} مستند مرفق`)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /اعتماد/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'رفض' })).toBeNull();
  });

  it('shows the empty state when there are no pending requests', async () => {
    getPlatformStats.mockResolvedValue(stats);
    getPendingVerifications.mockResolvedValue([]);
    renderDash();
    expect(await screen.findByText('لا توجد طلبات توثيق معلقة حالياً.')).toBeInTheDocument();
  });

  it('previews only the latest 5 pending requests', async () => {
    getPlatformStats.mockResolvedValue(stats);
    getPendingVerifications.mockResolvedValue(Array.from({ length: 7 }, (_, i) => pendingItem(i + 1)));
    renderDash();

    await screen.findByText('شركة 1');
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    expect(screen.getByText(`عرض أحدث ${ar(5)} من ${ar(7)} طلبات`)).toBeInTheDocument();
  });

  it('a stats failure does not hide the pending list, and retry recovers', async () => {
    getPlatformStats.mockRejectedValueOnce(Object.assign(new Error('denied'), { code: '42501' }));
    getPlatformStats.mockResolvedValueOnce(stats);
    getPendingVerifications.mockResolvedValue([pendingItem(1)]);
    renderDash();

    expect(await screen.findByRole('alert')).toHaveTextContent('ليس لديك الصلاحيات الكافية');
    expect(screen.getByText('شركة 1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByText(ar(12))).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('a pending-list failure shows its own error and retry recovers', async () => {
    getPlatformStats.mockResolvedValue(stats);
    getPendingVerifications.mockRejectedValueOnce({ status: 0 });
    getPendingVerifications.mockResolvedValueOnce([pendingItem(1)]);
    renderDash();

    expect(await screen.findByRole('alert')).toHaveTextContent('تعذر الاتصال بالخدمة');
    expect(await screen.findByText(ar(12))).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByText('شركة 1')).toBeInTheDocument();
  });

  it('loads audit logs independently and shows their error without hiding the rest', async () => {
    getPlatformStats.mockResolvedValue(stats);
    getPendingVerifications.mockResolvedValue([pendingItem(1)]);
    getAuditLogs.mockRejectedValue(Object.assign(new Error('denied'), { code: '42501' }));
    renderDash();

    expect(await screen.findByRole('alert')).toHaveTextContent('ليس لديك الصلاحيات الكافية');
    expect(screen.getByText('شركة 1')).toBeInTheDocument();
    expect(getAuditLogs).toHaveBeenCalledTimes(1);
  });
});