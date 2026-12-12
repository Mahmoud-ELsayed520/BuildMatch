import React, { useState } from 'react';
import { Flag } from 'lucide-react';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { reportService } from '../../services/api/reportService';
import { parseSupabaseError } from '../../utils/errors';

export function ReportButton({ reportedType, reportedId, label = 'الإبلاغ' }) {
  const [isOpen, setIsOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const closeDialog = () => {
    if (!saving) {
      setIsOpen(false);
      setError('');
    }
  };

  const submitReport = async (event) => {
    event.preventDefault();
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      setError('اكتب سبب البلاغ قبل الإرسال.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await reportService.submitReport({ reportedType, reportedId, reason: trimmedReason });
      setReason('');
      setIsOpen(false);
      setSuccess(true);
    } catch (submitError) {
      setError(parseSupabaseError(submitError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={success}
        onClick={() => {
          setError('');
          setSuccess(false);
          setIsOpen(true);
        }}
      >
        <Flag className="ml-1 h-4 w-4" />
        {label}
      </Button>
      {success && (
        <p role="status" className="mt-2 text-sm text-emerald-700">
          تم إرسال البلاغ للمراجعة.
        </p>
      )}
      <Modal
        isOpen={isOpen}
        onClose={closeDialog}
        closeDisabled={saving}
        title="إرسال بلاغ"
      >
        <form className="space-y-4" dir="rtl" onSubmit={submitReport}>
          <label htmlFor="report-reason" className="block text-sm font-medium text-foundation-text">
            سبب البلاغ
          </label>
          <textarea
            id="report-reason"
            rows={4}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            className="w-full rounded-[4px] border border-foundation-border px-3 py-2 text-sm leading-[23px] focus:outline-none focus:ring-2 focus:ring-foundation-primary"
            aria-invalid={Boolean(error)}
          />
          {error && <p role="alert" className="text-sm text-foundation-danger">{error}</p>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="submit" loading={saving}>إرسال البلاغ</Button>
            <Button type="button" variant="outline" disabled={saving} onClick={closeDialog}>إلغاء</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
