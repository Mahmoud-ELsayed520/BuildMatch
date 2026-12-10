import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { parseSupabaseError } from '../../utils/errors';
import { contractorProfileSchema, SPECIALIZATION_OPTIONS } from './contractorProfileSchema';


export function ContractorProfileForm({ profile, onSave, onCancel }) {

  
  const [serverError, setServerError] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
  } = useForm({
    resolver: zodResolver(contractorProfileSchema),
    defaultValues: {
      business_name: profile?.business_name ?? '',
      bio: profile?.bio ?? '',
      years_of_experience: profile?.years_of_experience ?? 0,
      specializations: profile?.specializations ?? [],
    },
  });

  const onSubmit = async (values) => {
    setServerError('');
    try {
      await onSave(values);
    } catch (err) {
      setServerError(parseSupabaseError(err));
    }
  };




  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      {serverError && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {serverError}
        </div>
      )}

      <Input
        label="اسم الكيان / المقاول"
        error={errors.business_name?.message}
        aria-invalid={Boolean(errors.business_name)}
        {...register('business_name')}
      />

      <Input
        label="سنوات الخبرة"
        type="number"
        min={0}
        inputMode="numeric"
        error={errors.years_of_experience?.message}
        aria-invalid={Boolean(errors.years_of_experience)}
        {...register('years_of_experience')}
      />

      <div>
        <label htmlFor="contractor-bio" className="block text-sm font-medium text-gray-700 mb-1">
          نبذة تعريفية
        </label>
        <textarea
          id="contractor-bio"
          rows={4}
          placeholder="عرّف بخبرتك وأنواع المشاريع السكنية التي نفذتها..."
          aria-invalid={Boolean(errors.bio)}
          className={`w-full px-3 py-2 text-sm border rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-500 ${
            errors.bio ? 'border-red-400' : 'border-gray-300'
          }`}
          {...register('bio')}
        />
        {errors.bio && <p className="mt-1 text-xs text-red-600 font-medium">{errors.bio.message}</p>}
      </div>

      <fieldset>
        <legend className="block text-sm font-medium text-gray-700 mb-2">التخصصات</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {SPECIALIZATION_OPTIONS.map(([value, label]) => (
            <label
              key={value}
              className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 cursor-pointer"
            >
              <input
                type="checkbox"
                value={value}
                className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                {...register('specializations')}
              />
              {label}
            </label>
          ))}
        </div>
        {errors.specializations && (
          <p role="alert" className="mt-1 text-xs text-red-600 font-medium">
            {errors.specializations.message}
          </p>
        )}
      </fieldset>

      <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
        <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={isSubmitting}>
          إلغاء
        </Button>
        <Button type="submit" variant="primary" size="sm" loading={isSubmitting} disabled={!isDirty}>
          حفظ التعديلات
        </Button>
      </div>
    </form>
  );
}
