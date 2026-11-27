import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { useAuth } from '../../hooks/useAuth';
import { ROUTES } from '../../constants/routes';
import { parseSupabaseError } from '../../utils/errors';

const schema = z.object({
  password: z.string().min(8, 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل'),
  confirmPassword: z.string(),
}).refine((values) => values.password === values.confirmPassword, {
  message: 'كلمتا المرور غير متطابقتين', path: ['confirmPassword'],
});

export function ResetPasswordPage() {
  const { updatePassword, passwordRecovery, loading } = useAuth();
  const [updated, setUpdated] = useState(false);
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const [error, setError] = useState(query.has('error') || query.has('error_code') || hash.has('error') || hash.has('error_code')
    ? 'رابط الاستعادة غير صالح أو انتهت صلاحيته. اطلب رابطاً جديداً.' : null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema) });

  const onSubmit = async ({ password }) => {
    setError(null);
    try {
      await updatePassword(password);
      setUpdated(true);
    } catch (cause) {
      setError(parseSupabaseError(cause));
    }
  };

  return (
    <div className="space-y-5" dir="rtl">
      <div className="text-center">
        <h2 className="text-xl font-bold text-gray-900">تعيين كلمة مرور جديدة</h2>
        <p className="mt-1 text-sm text-gray-600">استخدم كلمة مرور قوية لا تقل عن 8 أحرف.</p>
      </div>
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {updated ? (
        <div className="space-y-4"><p role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">تم تحديث كلمة المرور بنجاح. يمكنك تسجيل الدخول الآن.</p><Link to={ROUTES.LOGIN} className="block text-center font-semibold text-brand-600">تسجيل الدخول</Link></div>
      ) : passwordRecovery ? (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <Input autoComplete="new-password" label="كلمة المرور الجديدة" type="password" error={errors.password?.message} {...register('password')} />
          <Input autoComplete="new-password" label="تأكيد كلمة المرور" type="password" error={errors.confirmPassword?.message} {...register('confirmPassword')} />
          <Button type="submit" className="w-full" loading={isSubmitting}>حفظ كلمة المرور</Button>
        </form>
      ) : (
        <div className="space-y-3"><p role="status" className="text-center text-sm text-gray-600">{loading ? 'جارٍ التحقق من رابط الاستعادة...' : 'يلزم فتح رابط استعادة صالح لتعيين كلمة المرور.'}</p><Link to={ROUTES.FORGOT_PASSWORD} className="block text-center text-sm font-semibold text-brand-600">طلب رابط جديد</Link></div>
      )}
    </div>
  );
}
