import React, { useState } from 'react';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';

export function ReworkNotesModal({ isOpen, onClose, onSubmit, submitting = false }) {
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  const handleClose = () => {
    if (submitting) return;
    setNotes('');
    setError('');
    onClose();
  };

  const handleSubmit = () => {
    const trimmed = notes.trim();
    if (!trimmed) {
      setError('يرجى كتابة ملاحظات إعادة العمل.');
      return;
    }
    setError('');
    onSubmit(trimmed);
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="طلب إعادة عمل">
      <div className="space-y-4" dir="rtl">
        <div>
          <label htmlFor="rework-notes" className="block text-sm font-medium text-gray-700 mb-1">
            ملاحظات إعادة العمل
          </label>
          <textarea
            id="rework-notes"
            rows={4}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            aria-invalid={error ? 'true' : 'false'}
            className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg shadow-sm placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500"
            placeholder="اشرح للمقاول ما المطلوب تصحيحه"
          />
          {error && <p className="mt-1 text-xs text-red-600 font-medium">{error}</p>}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={handleClose} disabled={submitting}>
            إلغاء
          </Button>
          <Button onClick={handleSubmit} loading={submitting}>
            إرسال طلب إعادة العمل
          </Button>
        </div>
      </div>
    </Modal>
  );
}