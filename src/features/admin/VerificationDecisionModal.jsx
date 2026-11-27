import React, { useState } from 'react';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';

const COPY = {
  approved: {
    title: 'اعتماد المقاول',
    label: 'ملاحظات (اختياري)',
    confirm: 'تأكيد الاعتماد',
    required: false,
  },
  rejected: {
    title: 'رفض طلب التوثيق',
    label: 'سبب الرفض (إجباري)',
    confirm: 'تأكيد الرفض',
    required: true,
  },
};

export function VerificationDecisionModal({
  isOpen,
  decision,
  businessName,
  onClose,
  onSubmit,
  submitting = false,
}) {
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const copy = COPY[decision] || COPY.approved;

  const handleClose = () => {
    if (submitting) return;
    onClose();
  };

  const handleSubmit = () => {
    const trimmed = notes.trim();
    if (copy.required && !trimmed) {
      setError('يرجى كتابة سبب الرفض.');
      return;
    }
    setError('');
    onSubmit(trimmed || null);
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title={copy.title}>
      <div className="space-y-4" dir="rtl">
        {businessName && <p className="text-sm text-gray-700">{businessName}</p>}
        <div>
          <label htmlFor="verification-notes" className="block text-sm font-medium text-gray-700 mb-1">
            {copy.label}
          </label>
          <textarea
            id="verification-notes"
            rows={4}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg shadow-sm placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500"
          />
          {error && <p className="mt-1 text-xs text-red-600 font-medium">{error}</p>}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={handleClose} disabled={submitting}>
            إلغاء
          </Button>
          <Button
            variant={decision === 'rejected' ? 'danger' : 'primary'}
            onClick={handleSubmit}
            loading={submitting}
          >
            {copy.confirm}
          </Button>
        </div>
      </div>
    </Modal>
  );
}