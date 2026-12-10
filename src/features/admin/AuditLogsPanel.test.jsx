import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AuditLogsPanel } from './AuditLogsPanel';

const logs = [
  {
    id: 'l1',
    action: 'ADMIN_VERIFY_CONTRACTOR',
    entity_type: 'contractor_profiles',
    details: { decision: 'approved' },
    created_at: '2026-11-20T10:00:00Z',
    actor: { full_name: 'مدير النظام', role: 'admin' },
  },
  {
    id: 'l2',
    action: 'CUSTOM_ACTION',
    entity_type: 'other_table',
    details: {},
    created_at: '2026-11-21T10:00:00Z',
    actor: null,
  },
];

describe('AuditLogsPanel (BM-026)', () => {
  it('shows loading', () => {
    render(<AuditLogsPanel logs={null} loading />);
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('shows error with retry', () => {
    const onRetry = vi.fn();
    render(<AuditLogsPanel logs={null} errorMessage="حدث خطأ" onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('حدث خطأ');
    fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('shows the empty state', () => {
    render(<AuditLogsPanel logs={[]} />);
    expect(screen.getByText('لا توجد سجلات تدقيق حالياً.')).toBeInTheDocument();
  });

  it('renders translated and raw actions, actor fallback, and details only when present', () => {
    render(<AuditLogsPanel logs={logs} />);
    expect(screen.getByText('قرار توثيق مقاول')).toBeInTheDocument();
    expect(screen.getByText('CUSTOM_ACTION')).toBeInTheDocument();
    expect(screen.getByText(/مدير النظام/)).toBeInTheDocument();
    expect(screen.getByText(/غير معروف/)).toBeInTheDocument();
    expect(screen.getAllByText('عرض التفاصيل')).toHaveLength(1);
    expect(screen.getByText(/"decision": "approved"/)).toBeInTheDocument();
  });

  it('is read-only: no buttons', () => {
    render(<AuditLogsPanel logs={logs} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});