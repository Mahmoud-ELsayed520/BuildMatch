import React, { useState } from 'react';
import { CheckCircle2, Clock, Info } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { HANDOVER_VIEW } from './executionStatus';

const CONFIRM_COPY = {
  [HANDOVER_VIEW.CAN_REQUEST]: {
    button: 'طلب الاستلام',
    title: 'تأكيد طلب الاستلام',
    message: 'سيتم إرسال طلب استلام الحزمة إلى المالك. هل تريد المتابعة؟',
    confirm: 'تأكيد طلب الاستلام',
  },
  [HANDOVER_VIEW.CAN_APPROVE]: {
    button: 'اعتماد اكتمال الحزمة',
    title: 'تأكيد اعتماد الاكتمال',
    message: 'اعتماد الاكتمال قرار نهائي ولا يمكن التراجع عنه. هل تريد المتابعة؟',
    confirm: 'تأكيد الاعتماد',
  },
};

export function HandoverPanel({ view, onConfirm, submitting = false }) {
  const [confirmOpen, setConfirmOpen] = useState(false);

  if (!view) return null;

  if (view === HANDOVER_VIEW.COMPLETED) {
    return (
      <p className="flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
        <CheckCircle2 className="w-4 h-4" />
        تم اكتمال الحزمة.
      </p>
    );
  }
  if (view === HANDOVER_VIEW.AWAITING_OWNER) {
    return (
      <p className="flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
        <Clock className="w-4 h-4" />
        تم إرسال طلب الاستلام، بانتظار اعتماد المالك.
      </p>
    );
  }
  if (view === HANDOVER_VIEW.AWAITING_STATUS) {
    return (
      <p className="flex items-center gap-2 rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
        <Info className="w-4 h-4" />
        الحزمة لم تنتقل لحالة قيد التنفيذ بعد، لذلك لا يمكن طلب الاستلام الآن.
      </p>
    );
  }

  const copy = CONFIRM_COPY[view];
  if (!copy) return null;

  const handleClose = () => {
    if (!submitting) setConfirmOpen(false);
  };

  const handleConfirm = async () => {
    const ok = await onConfirm(view);
    if (ok) setConfirmOpen(false);
  };

  return (
    <>
      <Button disabled={submitting} onClick={() => setConfirmOpen(true)}>
        {copy.button}
      </Button>
      <Modal isOpen={confirmOpen} onClose={handleClose} title={copy.title}>
        <div className="space-y-4" dir="rtl">
          <p className="text-sm text-gray-700">{copy.message}</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={handleClose} disabled={submitting}>
              إلغاء
            </Button>
            <Button onClick={handleConfirm} loading={submitting}>
              {copy.confirm}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}