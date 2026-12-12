import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '../../components/ui/Button';
import { parseSupabaseError } from '../../utils/errors';
import { FormField } from './FormField';
import { projectFormSchema } from './projectFormSchema';

const steps = [
  { title: 'الأساسيات', fields: ['title', 'construction_type', 'description'] },
  { title: 'الموقع', fields: ['city', 'district', 'land_area_sqm', 'floors_count'] },
  { title: 'الميزانية', fields: ['estimated_budget', 'expected_start_date', 'expected_completion_date'] },
];

const constructionTypes = {
  concrete_skeleton: 'هيكل خرساني (عظم)',
  full_turnkey: 'تسليم مفتاح متكامل',
  finishing_only: 'تشطيبات وديكورات فقط',
  renovation: 'ترميم وتجديد شامل',
  structural_extension: 'تعلية وتوسعة إنشائية',
};

const inputClass = 'mt-1 w-full bg-transparent text-base text-slate-900 outline-none';
const buttonClass = 'h-12 w-full rounded-lg bg-blue-900 text-base hover:bg-blue-800 sm:w-56';

export function ProjectForm({ defaultValues, submitLabel, lockedFields = [], onSave, onCancel }) {
  const [step, setStep] = useState(0);
  const [serverError, setServerError] = useState('');

  const {
    register,
    handleSubmit,
    trigger,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(projectFormSchema),
    defaultValues,
  });

  const onSubmit = async (formData) => {
    setServerError('');

    const payload = Object.fromEntries(Object.entries(formData).filter(([field]) => !lockedFields.includes(field)));

    try {
      await onSave(payload);
    } catch (err) {
      setServerError(parseSupabaseError(err));
    }
  };

  const onInvalid = (formErrors) => {
    const errorStep = steps.findIndex((item) => item.fields.some((field) => formErrors[field]));
    if (errorStep !== -1) setStep(errorStep);
  };

  const isLocked = (field) => lockedFields.includes(field);

  const lockedValue = (field, label, value) => (
    <FormField id={field} label={label}>
      <p id={field} className="mt-1 text-base text-slate-600">{value || '—'}</p>
    </FormField>
  );

  const goNext = async () => {
    const isValid = await trigger(steps[step].fields);
    if (isValid) setStep(step + 1);
  };

  return (
    <form onSubmit={handleSubmit(onSubmit, onInvalid)} className="space-y-6" noValidate>
      <ol className="flex flex-wrap gap-4 text-sm">
        {steps.map((item, index) => (
          <li
            key={item.title}
            aria-current={index === step ? 'step' : undefined}
            className={index === step ? 'font-bold text-blue-900' : 'text-slate-600'}
          >
            {index + 1}. {item.title}
          </li>
        ))}
      </ol>
      <p className="text-sm text-slate-600">
        الخطوة {step + 1} من {steps.length}
      </p>

      {lockedFields.length > 0 && (
        <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
          بعد نشر المشروع لا يمكن تعديل نوع البناء والمساحة وعدد الأدوار والميزانية، حتى لا تتأثر العروض المقدمة.
        </p>
      )}

      {serverError && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {serverError}
        </p>
      )}

      <div className="space-y-4 rounded-lg bg-white p-4 sm:p-6">
        <h2 className="text-2xl font-bold text-slate-900">{steps[step].title}</h2>

        {step === 0 && (
          <>
            <FormField id="title" label="اسم المشروع *" error={errors.title?.message}>
              <input id="title" className={inputClass} placeholder="مثال: فيلا سكنية في القاهرة الجديدة" {...register('title')} />
            </FormField>
            {isLocked('construction_type')
              ? lockedValue('construction_type', 'نوع البناء', constructionTypes[defaultValues.construction_type])
              : (
                <FormField id="construction_type" label="نوع البناء *" error={errors.construction_type?.message}>
                  <select id="construction_type" className={inputClass} {...register('construction_type')}>
                    {Object.entries(constructionTypes).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </FormField>
              )}
            <FormField id="description" label="وصف المشروع *" error={errors.description?.message}>
              <textarea id="description" rows={4} className={inputClass} {...register('description')} />
            </FormField>
          </>
        )}

        {step === 1 && (
          <>
            <FormField id="city" label="المدينة *" error={errors.city?.message}>
              <input id="city" className={inputClass} {...register('city')} />
            </FormField>
            <FormField id="district" label="الحي / المنطقة" error={errors.district?.message}>
              <input id="district" className={inputClass} {...register('district')} />
            </FormField>
            {isLocked('land_area_sqm')
              ? lockedValue('land_area_sqm', 'مساحة الأرض (م²)', defaultValues.land_area_sqm)
              : (
                <FormField id="land_area_sqm" label="مساحة الأرض (م²) *" error={errors.land_area_sqm?.message}>
                  <input id="land_area_sqm" type="number" className={inputClass} {...register('land_area_sqm')} />
                </FormField>
              )}
            {isLocked('floors_count')
              ? lockedValue('floors_count', 'عدد الأدوار', defaultValues.floors_count)
              : (
                <FormField id="floors_count" label="عدد الأدوار *" error={errors.floors_count?.message}>
                  <input id="floors_count" type="number" min="1" className={inputClass} {...register('floors_count')} />
                </FormField>
              )}
          </>
        )}

        {step === 2 && (
          <>
            {isLocked('estimated_budget')
              ? lockedValue('estimated_budget', 'الميزانية التقديرية بالجنيه المصري', defaultValues.estimated_budget)
              : (
                <FormField id="estimated_budget" label="الميزانية التقديرية بالجنيه المصري" error={errors.estimated_budget?.message}>
                  <input id="estimated_budget" type="number" className={inputClass} {...register('estimated_budget')} />
                </FormField>
              )}
            <FormField id="expected_start_date" label="تاريخ البدء المتوقع" error={errors.expected_start_date?.message}>
              <input id="expected_start_date" type="date" className={inputClass} {...register('expected_start_date')} />
            </FormField>
            <FormField id="expected_completion_date" label="تاريخ الانتهاء المستهدف" error={errors.expected_completion_date?.message}>
              <input id="expected_completion_date" type="date" className={inputClass} {...register('expected_completion_date')} />
            </FormField>
          </>
        )}

        <p className="text-sm text-slate-600">* الحقول المطلوبة.</p>
      </div>

      <div className="flex flex-col gap-4 sm:flex-row">
        <Button type="submit" className={buttonClass} loading={isSubmitting}>
          {submitLabel}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-12 w-full sm:w-56"
          disabled={isSubmitting}
          onClick={() => (step === 0 ? onCancel() : setStep(step - 1))}
        >
          {step === 0 ? 'إلغاء' : 'رجوع'}
        </Button>
        {step < steps.length - 1 && (
          <Button type="button" className={buttonClass} disabled={isSubmitting} onClick={goNext}>
            متابعة
          </Button>
        )}
      </div>
    </form>
  );
}
