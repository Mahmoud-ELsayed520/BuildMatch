import React, { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { formatCurrency } from '../../utils/formatters';

export function ChangeDecisionModal({ request, decision, busy, error, onConfirm, onCancel }) {
  const [notes, setNotes] = useState('');
  const approving = decision === 'approved';

  return (
    <Modal
      isOpen
      onClose={onCancel}
      closeDisabled={busy}
      title={approving ? 'الموافقة على طلب التغيير' : 'رفض طلب التغيير'}
      className="max-w-lg"
    >
      <div className="space-y-4" dir="rtl">
        <p className="text-sm font-bold text-slate-900">{request.title}</p>
        <p className="text-sm leading-relaxed text-slate-600">
          {approving
            ? `عند الموافقة ستتم إضافة ${formatCurrency(request.cost_impact)} إلى ميزانية الحزمة و${request.time_impact_days} يوم إلى مدتها المستهدفة.`
            : 'عند الرفض لن تتغير ميزانية الحزمة أو مدتها.'}
        </p>
        <div>
          <label htmlFor="decision-notes" className="block text-sm text-slate-600">
            ملاحظات القرار (اختياري)
          </label>
          <textarea
            id="decision-notes"
            rows={3}
            value={notes}
            disabled={busy}
            onChange={(event) => setNotes(event.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900"
          />
        </div>
        {error && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row">
          <Button loading={busy} disabled={busy} onClick={() => onConfirm(notes.trim() || null)}>
            {approving ? 'تأكيد الموافقة' : 'تأكيد الرفض'}
          </Button>
          <Button variant="outline" disabled={busy} onClick={onCancel}>
            إلغاء
          </Button>
        </div>
      </div>
    </Modal>
  );
}
