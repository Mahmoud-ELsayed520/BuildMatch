import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { parseSupabaseError } from '../../utils/errors';
import { FormField } from './FormField';
import { packageCategoryLabels, packageFormSchema } from './packageFormSchema';

const inputClass = 'mt-1 w-full bg-transparent text-base text-slate-900 outline-none';

const emptyPackage = {
  title: '',
  category: '',
  description: '',
  scope_of_work: '',
  estimated_budget: '',
  target_duration_days: '',
};

const getDefaultValues = (pkg) => {
  if (!pkg) return emptyPackage;
  return Object.fromEntries(Object.keys(emptyPackage).map((field) => [field, pkg[field] ?? '']));
};

export function PackageFormModal({ pkg, onClose, onSave }) {
  const [serverError, setServerError] = useState('');
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(packageFormSchema),
    defaultValues: getDefaultValues(pkg),
  });

  const onSubmit = async (formData) => {
    setServerError('');

    try {
      await onSave(formData);
    } catch (err) {
      setServerError(parseSupabaseError(err));
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      closeDisabled={isSubmitting}
      title={pkg ? 'تعديل حزمة العمل' : 'إضافة حزمة عمل جديدة'}
      className="max-w-2xl"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" dir="rtl" noValidate>
        <FormField id="package-title" label="عنوان الحزمة *" error={errors.title?.message}>
          <input id="package-title" className={inputClass} placeholder="مثال: تنفيذ أعمال الأساسات" {...register('title')} />
        </FormField>
        <FormField id="package-category" label="التصنيف *" error={errors.category?.message}>
          <select id="package-category" className={inputClass} {...register('category')}>
            <option value="">اختر تصنيف الحزمة</option>
            {Object.entries(packageCategoryLabels).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </FormField>
        <FormField id="package-description" label="وصف الحزمة *" error={errors.description?.message}>
          <textarea id="package-description" rows={3} className={inputClass} {...register('description')} />
        </FormField>
        <FormField id="package-scope" label="نطاق العمل بالتفصيل *" error={errors.scope_of_work?.message}>
          <textarea id="package-scope" rows={4} className={inputClass} {...register('scope_of_work')} />
        </FormField>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField id="package-budget" label="الميزانية التقديرية (جنيه مصري)" error={errors.estimated_budget?.message}>
            <input id="package-budget" type="number" className={inputClass} placeholder="اختياري" {...register('estimated_budget')} />
          </FormField>
          <FormField id="package-duration" label="المدة المستهدفة (يوم)" error={errors.target_duration_days?.message}>
            <input id="package-duration" type="number" className={inputClass} placeholder="اختياري" {...register('target_duration_days')} />
          </FormField>
        </div>
        {serverError && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {serverError}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row">
          <Button type="submit" loading={isSubmitting}>
            {pkg ? 'حفظ التعديلات' : 'إضافة الحزمة'}
          </Button>
          <Button type="button" variant="outline" disabled={isSubmitting} onClick={onClose}>
            إلغاء
          </Button>
        </div>
      </form>
    </Modal>
  );
}
