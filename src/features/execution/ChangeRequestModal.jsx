import React, { useState } from 'react';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';

const TEXTAREA_CLASS =
  'w-full px-3 py-2 text-sm border border-gray-300 rounded-lg shadow-sm placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500';

export function ChangeRequestModal({ isOpen, onClose, onSubmit, submitting = false }) {
  const [title, setTitle] = useState('');
  const [reason, setReason] = useState('');
  const [scope, setScope] = useState('');
  const [cost, setCost] = useState('0');
  const [days, setDays] = useState('0');
  const [errors, setErrors] = useState({});

  const handleClose = () => {
    if (submitting) return;
    onClose();
  };

  const handleSubmit = () => {
    const next = {};
    const costValue = cost.trim() === '' ? 0 : Number(cost);
    const daysValue = days.trim() === '' ? 0 : Number(days);

    if (!title.trim()) next.title = 'يرجى كتابة عنوان الطلب.';
    if (!reason.trim()) next.reason = 'يرجى كتابة سبب التغيير.';
    if (!scope.trim()) next.scope = 'يرجى كتابة وصف التغيير.';
    if (!Number.isFinite(costValue)) next.cost = 'يرجى إدخال مبلغ صحيح.';
    if (!Number.isInteger(daysValue)) next.days = 'يرجى إدخال عدد أيام صحيح.';

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    onSubmit({
      title: title.trim(),
      reason: reason.trim(),
      scope_change_description: scope.trim(),
      cost_impact: costValue,
      time_impact_days: daysValue,
    });
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="إنشاء طلب تغيير">
      <div className="space-y-4" dir="rtl">
        <Input
          label="عنوان الطلب"
          name="cr-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          error={errors.title}
        />

        <div>
          <label htmlFor="cr-reason" className="block text-sm font-medium text-gray-700 mb-1">
            سبب التغيير
          </label>
          <textarea
            id="cr-reason"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={TEXTAREA_CLASS}
          />
          {errors.reason && <p className="mt-1 text-xs text-red-600 font-medium">{errors.reason}</p>}
        </div>

        <div>
          <label htmlFor="cr-scope" className="block text-sm font-medium text-gray-700 mb-1">
            وصف التغيير في النطاق
          </label>
          <textarea
            id="cr-scope"
            rows={3}
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            className={TEXTAREA_CLASS}
          />
          {errors.scope && <p className="mt-1 text-xs text-red-600 font-medium">{errors.scope}</p>}
        </div>

        <Input
          label="الأثر المالي بالجنيه (يمكن أن يكون سالبًا)"
          name="cr-cost"
          type="number"
          step="any"
          value={cost}
          onChange={(e) => setCost(e.target.value)}
          error={errors.cost}
        />

        <Input
          label="الأثر الزمني بالأيام (يمكن أن يكون سالبًا)"
          name="cr-days"
          type="number"
          step="1"
          value={days}
          onChange={(e) => setDays(e.target.value)}
          error={errors.days}
        />

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={handleClose} disabled={submitting}>
            إلغاء
          </Button>
          <Button onClick={handleSubmit} loading={submitting}>
            إرسال طلب التغيير
          </Button>
        </div>
      </div>
    </Modal>
  );
}