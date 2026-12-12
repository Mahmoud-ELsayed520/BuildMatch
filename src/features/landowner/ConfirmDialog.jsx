import React from 'react';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  confirmVariant = 'primary',
  busy,
  error,
  onConfirm,
  onCancel,
  children,
}) {
  return (
    <Modal isOpen onClose={onCancel} closeDisabled={busy} title={title} className="max-w-lg">
      <div className="space-y-4" dir="rtl">
        <p className="text-sm leading-relaxed text-slate-900">{message}</p>
        {children}
        {error && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row">
          <Button variant={confirmVariant} loading={busy} disabled={busy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
          <Button variant="outline" disabled={busy} onClick={onCancel}>
            إلغاء
          </Button>
        </div>
      </div>
    </Modal>
  );
}
