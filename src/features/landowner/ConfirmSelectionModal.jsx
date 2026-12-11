import React from 'react';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { formatCurrency } from '../../utils/formatters';

export function ConfirmSelectionModal({ proposal, busy, error, onConfirm, onCancel }) {
  return (
    <Modal isOpen onClose={onCancel} closeDisabled={busy} title="تأكيد ترسية الحزمة" className="max-w-lg">
      <div className="space-y-4" dir="rtl">
        <p className="text-sm leading-relaxed text-slate-900">
          سيتم اعتماد عرض <strong>{proposal.contractor?.business_name || 'المقاول'}</strong> بسعر{' '}
          <strong>{formatCurrency(proposal.total_price)}</strong> لمدة <strong>{proposal.proposed_duration_days} يوم</strong>.
        </p>
        <p className="text-sm leading-relaxed text-slate-600">
          الترسية نهائية: ستغلق التنافس على هذه الحزمة وسيتم رفض بقية العروض تلقائيًا.
        </p>
        {error && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row">
          <Button loading={busy} disabled={busy} onClick={onConfirm}>
            تأكيد الترسية
          </Button>
          <Button variant="outline" disabled={busy} onClick={onCancel}>
            إلغاء
          </Button>
        </div>
      </div>
    </Modal>
  );
}
