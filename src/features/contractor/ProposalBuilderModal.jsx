import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Modal } from '../../components/ui/Modal';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { Spinner } from '../../components/ui/Spinner';
import { ROUTES } from '../../constants/routes';
import { useAuth } from '../../hooks/useAuth';
import { useNotification } from '../../context/NotificationContext';
import { contractorService } from '../../services/api/contractorService';
import { proposalService } from '../../services/api/proposalService';
import { BoqItemsEditor } from './BoqItemsEditor';
import { proposalFormSchema } from './proposalFormSchema';
import {
  buildProposalPayload,
  getDefaultProposalValues,
  getProposalErrorMessage,
  SERVICE_UNAVAILABLE_CODE,
} from './proposalBoq';

const textareaClass = 'w-full px-3 py-2 text-sm border rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-500';

function FormTextArea({ id, label, helperText, error, rows = 3, placeholder, registration }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      <textarea
        id={id}
        rows={rows}
        placeholder={placeholder}
        aria-invalid={Boolean(error)}
        className={`${textareaClass} ${error ? 'border-red-400' : 'border-gray-300'}`}
        {...registration}
      />
      {error && <p className="mt-1 text-xs text-red-600 font-medium">{error}</p>}
      {!error && helperText && <p className="mt-1 text-xs text-gray-500">{helperText}</p>}
    </div>
  );
}

/**
 * BM-017: structured proposal with a BOQ. Only approved contractors see the form.
 * Saving goes through proposalService.submitProposalWithBoq (one atomic call, added by the Project Leader).
 */
export function ProposalBuilderModal({ isOpen, onClose, packageId, onSubmitted }) {
  const { user } = useAuth();
  const { showNotification } = useNotification();
  const [eligibility, setEligibility] = useState('checking'); // checking | approved | blocked | error
  const [attempt, setAttempt] = useState(0);
  const [serverError, setServerError] = useState('');

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(proposalFormSchema),
    defaultValues: getDefaultProposalValues(),
  });

  // Every time the modal opens: start with a clean form and re-check the contractor's verification.
  useEffect(() => {
    if (!isOpen || !user) return undefined;
    let cancelled = false;
    reset(getDefaultProposalValues());
    setServerError('');
    setEligibility('checking');
    contractorService.getMyProfile(user.id)
      .then((profile) => {
        if (!cancelled) setEligibility(profile?.verification_status === 'approved' ? 'approved' : 'blocked');
      })
      .catch(() => {
        if (!cancelled) setEligibility('error');
      });
    return () => { cancelled = true; };
  }, [isOpen, user, attempt, reset]);

  const onSubmit = async (values) => {
    setServerError('');
    try {
      if (typeof proposalService.submitProposalWithBoq !== 'function') {
        throw Object.assign(new Error('submitProposalWithBoq is not available'), { code: SERVICE_UNAVAILABLE_CODE });
      }
      const { proposal, items } = buildProposalPayload(values);
      const created = await proposalService.submitProposalWithBoq(packageId, proposal, items);
      showNotification('تم إرسال عرضك إلى مالك المشروع بنجاح', 'success');
      reset(getDefaultProposalValues());
      onSubmitted?.(created);
      onClose();
    } catch (err) {
      setServerError(getProposalErrorMessage(err));
    }
  };

  const renderBody = () => {
    if (eligibility === 'checking') {
      return <div className="flex justify-center py-10"><Spinner size="lg" /></div>;
    }
    if (eligibility === 'error') {
      return (
        <div role="alert" className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <p>تعذر التحقق من حالة توثيق حسابك. حاول مرة أخرى.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>إعادة المحاولة</Button>
        </div>
      );
    }
    if (eligibility === 'blocked') {
      return (
        <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          تقديم العروض يتطلب حساباً موثقاً من إدارة المنصة.{' '}
          <Link to={ROUTES.CONTRACTOR_PROFILE} className="font-semibold underline">أكمل التوثيق من ملفك المهني</Link>
        </div>
      );
    }

    return (
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
        {serverError && (
          <div role="alert" className="p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg">{serverError}</div>
        )}

        <Input
          label="مدة التنفيذ المقترحة (بالأيام)"
          type="number"
          min={1}
          inputMode="numeric"
          placeholder="مثال: 60"
          error={errors.proposed_duration_days?.message}
          {...register('proposed_duration_days')}
        />

        <FormTextArea
          id="proposal-scope"
          label="ملخص نطاق الأعمال وطريقة التنفيذ"
          placeholder="توضيح العمالة والمعدات والإشراف الهندسي المتبع..."
          error={errors.scope_summary?.message}
          registration={register('scope_summary')}
        />

        <BoqItemsEditor control={control} register={register} errors={errors} />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormTextArea
            id="proposal-included"
            label="ما يشمله العرض"
            helperText="المواد والخامات والخدمات المشمولة في السعر."
            placeholder="مثال: أسمنت مقاوم، حديد تسليح، عمالة، إشراف هندسي"
            error={errors.included_materials?.message}
            registration={register('included_materials')}
          />
          <FormTextArea
            id="proposal-excluded"
            label="ما لا يشمله العرض (المستبعدات)"
            helperText="أي أعمال أو رسوم خارج السعر، حتى لا يحدث خلاف لاحقاً."
            placeholder="مثال: رسوم تراخيص الحي، أعمال الردم"
            error={errors.excluded_work?.message}
            registration={register('excluded_work')}
          />
        </div>

        <FormTextArea
          id="proposal-payment"
          label="جدول وشروط الدفعات المالية"
          rows={2}
          placeholder="مثال: 15% دفعة مقدمة، 30% بعد صب القواعد، 35% بعد سقف الدور، 20% عند الاستلام"
          error={errors.payment_schedule_terms?.message}
          registration={register('payment_schedule_terms')}
        />

        <FormTextArea
          id="proposal-notes"
          label="ملاحظات إضافية (اختياري)"
          rows={2}
          error={errors.notes?.message}
          registration={register('notes')}
        />

        <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isSubmitting}>إلغاء</Button>
          <Button type="submit" variant="primary" size="sm" loading={isSubmitting}>إرسال العرض للمالك</Button>
        </div>
      </form>
    );
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="تقديم عرض سعر هندسي لحزمة العمل"
      className="max-w-3xl"
      closeDisabled={isSubmitting}
    >
      {renderBody()}
    </Modal>
  );
}