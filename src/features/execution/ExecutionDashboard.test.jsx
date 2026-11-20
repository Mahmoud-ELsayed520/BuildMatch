import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { getMyExecutionPackages } = vi.hoisted(() => ({ getMyExecutionPackages: vi.fn() }));
vi.mock('../../services/api/executionService', () => ({
  executionService: { getMyExecutionPackages },
}));

import { ExecutionDashboard } from './ExecutionDashboard';

function renderPage() {
  return render(
    <MemoryRouter>
      <ExecutionDashboard />
    </MemoryRouter>,
  );
}

const samplePackages = [
  {
    id: 'pkg-1',
    title: 'الهيكل الخرساني',
    status: 'in_progress',
    assigned_contractor_id: 'c-1',
    project: { id: 'prj-1', title: 'فيلا التجمع', owner_id: 'o-1' },
    milestones: [
      { id: 'm1', status: 'approved', sequence_order: 1 },
      { id: 'm2', status: 'in_progress', sequence_order: 2 },
      { id: 'm3', status: 'pending', sequence_order: 3 },
    ],
  },
  {
    id: 'pkg-2',
    title: 'أعمال الكهرباء',
    status: 'assigned',
    assigned_contractor_id: 'c-1',
    project: { id: 'prj-1', title: 'فيلا التجمع', owner_id: 'o-1' },
    milestones: [],
  },
];

describe('ExecutionDashboard (BM-019 list)', () => {
  beforeEach(() => {
    getMyExecutionPackages.mockReset();
  });

  it('shows a loading indicator while fetching', () => {
    getMyExecutionPackages.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('shows the empty state when there are no packages', async () => {
    getMyExecutionPackages.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('لا توجد حزم عمل قيد التنفيذ حالياً')).toBeInTheDocument();
  });

  it('shows an Arabic error and recovers on retry', async () => {
    getMyExecutionPackages.mockRejectedValueOnce({ code: '42501' });
    getMyExecutionPackages.mockResolvedValueOnce(samplePackages);
    renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ليس لديك الصلاحيات الكافية');

    fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByText('الهيكل الخرساني')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('renders packages with status, milestone progress and a detail link', async () => {
    getMyExecutionPackages.mockResolvedValue(samplePackages);
    renderPage();

    expect(await screen.findByText('الهيكل الخرساني')).toBeInTheDocument();
    expect(screen.getByText('قيد التنفيذ')).toBeInTheDocument();
    expect(screen.getByText('1 من 3 مراحل معتمدة')).toBeInTheDocument();
    expect(screen.getByText('لم يتم تحديد مراحل التنفيذ بعد.')).toBeInTheDocument();

    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute('href', '/execution/packages/pkg-1');
  });
});
