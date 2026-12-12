import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ChangeRequestModal } from './ChangeRequestModal';

function setup() {
  const onSubmit = vi.fn();
  render(<ChangeRequestModal isOpen onClose={() => {}} onSubmit={onSubmit} />);
  return onSubmit;
}

const send = () => fireEvent.click(screen.getByRole('button', { name: 'إرسال طلب التغيير' }));
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('ChangeRequestModal (BM-022)', () => {
  it('requires title, reason and scope description', () => {
    const onSubmit = setup();
    send();
    expect(screen.getByText('يرجى كتابة عنوان الطلب.')).toBeInTheDocument();
    expect(screen.getByText('يرجى كتابة سبب التغيير.')).toBeInTheDocument();
    expect(screen.getByText('يرجى كتابة وصف التغيير.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('rejects a non-integer number of days', () => {
    const onSubmit = setup();
    type('عنوان الطلب', 'عنوان');
    type('سبب التغيير', 'سبب');
    type('وصف التغيير في النطاق', 'وصف');
    type('الأثر الزمني بالأيام (يمكن أن يكون سالبًا)', '2.5');
    send();
    expect(screen.getByText('يرجى إدخال عدد أيام صحيح.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits trimmed text with default zero impacts', () => {
    const onSubmit = setup();
    type('عنوان الطلب', '  تعديل  ');
    type('سبب التغيير', '  سبب  ');
    type('وصف التغيير في النطاق', '  وصف  ');
    send();
    expect(onSubmit).toHaveBeenCalledWith({
      title: 'تعديل',
      reason: 'سبب',
      scope_change_description: 'وصف',
      cost_impact: 0,
      time_impact_days: 0,
    });
  });

  it('accepts negative cost and days', () => {
    const onSubmit = setup();
    type('عنوان الطلب', 'خصم');
    type('سبب التغيير', 'سبب');
    type('وصف التغيير في النطاق', 'وصف');
    type('الأثر المالي بالجنيه (يمكن أن يكون سالبًا)', '-1500.5');
    type('الأثر الزمني بالأيام (يمكن أن يكون سالبًا)', '-3');
    send();
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ cost_impact: -1500.5, time_impact_days: -3 }),
    );
  });
});