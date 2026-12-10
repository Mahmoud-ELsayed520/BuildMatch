import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { HandoverPanel } from './HandoverPanel';

describe('HandoverPanel (BM-023)', () => {
  it('renders nothing without a view', () => {
    const { container } = render(<HandoverPanel view={null} onConfirm={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows status messages without buttons', () => {
    const { rerender } = render(<HandoverPanel view="awaiting_owner" onConfirm={vi.fn()} />);
    expect(screen.getByText(/بانتظار اعتماد المالك/)).toBeInTheDocument();
    rerender(<HandoverPanel view="awaiting_in_progress" onConfirm={vi.fn()} />);
    expect(screen.getByText(/لم تنتقل لحالة قيد التنفيذ/)).toBeInTheDocument();
    rerender(<HandoverPanel view="completed" onConfirm={vi.fn()} />);
    expect(screen.getByText('تم اكتمال الحزمة.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('requires confirmation before calling onConfirm', async () => {
    const onConfirm = vi.fn().mockResolvedValue(true);
    render(<HandoverPanel view="can_request" onConfirm={onConfirm} />);

    fireEvent.click(screen.getByRole('button', { name: 'طلب الاستلام' }));
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'تأكيد طلب الاستلام' }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith('can_request'));
    await waitFor(() => expect(screen.queryByText('تأكيد طلب الاستلام', { selector: 'h3' })).toBeNull());
  });

  it('keeps the dialog open when the action fails', async () => {
    const onConfirm = vi.fn().mockResolvedValue(false);
    render(<HandoverPanel view="can_approve" onConfirm={onConfirm} />);

    fireEvent.click(screen.getByRole('button', { name: 'اعتماد اكتمال الحزمة' }));
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد الاعتماد' }));

    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith('can_approve'));
    expect(screen.getByRole('button', { name: 'تأكيد الاعتماد' })).toBeInTheDocument();
  });
});