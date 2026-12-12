import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ChangeRequestsPanel } from './ChangeRequestsPanel';

const requests = [
  {
    id: 'cr-1',
    title: 'تعميق القواعد',
    status: 'submitted',
    reason: 'طبيعة التربة',
    scope_change_description: 'زيادة العمق متر',
    cost_impact: 50000,
    time_impact_days: 7,
    decision_notes: null,
    created_at: '2026-11-20T10:00:00Z',
    requester: { full_name: 'أحمد المقاول' },
  },
  {
    id: 'cr-2',
    title: 'تغيير الخامة',
    status: 'rejected',
    reason: 'سبب',
    scope_change_description: 'وصف',
    cost_impact: 0,
    time_impact_days: 0,
    decision_notes: 'التكلفة مرتفعة',
    created_at: '2026-11-21T10:00:00Z',
    requester: null,
  },
];

describe('ChangeRequestsPanel (BM-022)', () => {
  it('shows a loading indicator', () => {
    render(<ChangeRequestsPanel requests={[]} loading />);
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('shows an error with retry', () => {
    const onRetry = vi.fn();
    render(<ChangeRequestsPanel requests={[]} errorMessage="حدث خطأ" onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('حدث خطأ');
    fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('shows the empty state', () => {
    render(<ChangeRequestsPanel requests={[]} />);
    expect(screen.getByText('لا توجد طلبات تغيير لهذه الحزمة.')).toBeInTheDocument();
  });

  it('renders requests, requester fallback, status and decision notes, without decision buttons', () => {
    render(<ChangeRequestsPanel requests={requests} />);
    expect(screen.getByText('تعميق القواعد')).toBeInTheDocument();
    expect(screen.getByText('بانتظار قرار المالك')).toBeInTheDocument();
    expect(screen.getByText(/أحمد المقاول/)).toBeInTheDocument();
    expect(screen.getByText(/غير معروف/)).toBeInTheDocument();
    expect(screen.getByText(/التكلفة مرتفعة/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows the create button only when allowed', () => {
    const onCreate = vi.fn();
    const { rerender } = render(<ChangeRequestsPanel requests={[]} canCreate onCreate={onCreate} />);
    fireEvent.click(screen.getByRole('button', { name: 'طلب تغيير جديد' }));
    expect(onCreate).toHaveBeenCalled();
    rerender(<ChangeRequestsPanel requests={[]} canCreate={false} onCreate={onCreate} />);
    expect(screen.queryByRole('button', { name: 'طلب تغيير جديد' })).toBeNull();
  });
});