import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Modal } from '../../components/ui/Modal';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { useNotification } from '../../context/NotificationContext';
import { proposalService } from '../../services/api/proposalService';
import { formatCurrency } from '../../utils/formatters';
import { proposalEditSchema } from './proposalEditSchema';
import { getProposalActionError, isStatusConflictError } from './proposalStatus';

const textareaClass = 'w-full px-3 py-2 text-sm border rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-500';

function FormTextArea({ id, label, error, rows = 3, registration }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      <textarea
        id={id}
        rows={rows}
        aria-invalid={Boolean(error)}
        className={`${textareaClass} ${error ? 'border-red-400' : 'border-gray-300'}`}
        {...registration}
      />
      {error && <p className="mt-1 text-xs text-red-600 font-medium">{error}</p>}
    </div>
  );
}

/**
 * BM-018: edit a proposal that is still draft/submitted. The parent mounts it with key={proposal.id}
 * only for editable proposals; the database re-checks the status (RLS) on save.
 */
export function EditProposalModal({ proposal, onClose, onSaved, onStale }) {
  const { showNotification } = useNotification();
  const [serverError, setServerError] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
  } = useForm({
    resolver: zodResolver(proposalEditSchema),
    defaultValues: {
      proposed_duration_days: String(proposal.proposed_duration_days ?? ''),
      scope_summary: proposal.scope_summary ?? '',
      included_materials: proposal.included_materials ?? '',
      excluded_work: proposal.excluded_work ?? '',
      payment_schedule_terms: proposal.payment_schedule_terms ?? '',
      notes: proposal.notes ?? '',
    },
  });

  const onSubmit = async (values) => {
    setServerError('');
    try {
      const updated = await proposalService.updateMyProposal(proposal.id, {
        proposed_duration_days: values.proposed_duration_days,
        scope_summary: values.scope_summary,
        included_materials: values.included_materials || null,
        excluded_work: values.excluded_work || null,
        payment_schedule_terms: values.payment_schedule_terms,
        notes: values.notes || null,
      });
      showNotification('تم حفظ تعديلات العرض', 'success');
      onSaved(updated);
      onClose();
    } catch (err) {
      setServerError(getProposalActionError(err));
      if (isStatusConflictError(err)) onStale?.();
    }
  };

  return (
    <Modal isOpen onClose={onClose} title="تعديل العرض" className="max-w-2xl" closeDisabled={isSubmitting}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        {serverError && (
          <div role="alert" className="p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg">{serverError}</div>
        )}

        <div className="rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
          <div>
            إجمالي العرض: <span className="font-bold text-gray-900">{formatCurrency(proposal.total_price)}</span>
          </div>
          <p className="mt-1 text-xs text-gray-500">
            السعر وبنود جدول الكميات لا يمكن تعديلها بعد الإرسال. لتغييرها اسحب العرض وقدّم عرضاً جديداً.
          </p>
        </div>

        <Input
          label="مدة التنفيذ المقترحة (بالأيام)"
          type="number"
          min={1}
          inputMode="numeric"
          error={errors.proposed_duration_days?.message}
          {...register('proposed_duration_days')}
        />
        <FormTextArea id="edit-scope" label="ملخص نطاق الأعمال وطريقة التنفيذ" error={errors.scope_summary?.message} registration={register('scope_summary')} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormTextArea id="edit-included" label="ما يشمله العرض" error={errors.included_materials?.message} registration={register('included_materials')} />
          <FormTextArea id="edit-excluded" label="ما لا يشمله العرض (المستبعدات)" error={errors.excluded_work?.message} registration={register('excluded_work')} />
        </div>
        <FormTextArea id="edit-payment" label="جدول وشروط الدفعات المالية" rows={2} error={errors.payment_schedule_terms?.message} registration={register('payment_schedule_terms')} />
        <FormTextArea id="edit-notes" label="ملاحظات إضافية (اختياري)" rows={2} error={errors.notes?.message} registration={register('notes')} />

        <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isSubmitting}>إلغاء</Button>
          <Button type="submit" variant="primary" size="sm" loading={isSubmitting} disabled={!isDirty}>حفظ التعديلات</Button>
        </div>
      </form>
    </Modal>
  );
}
