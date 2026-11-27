import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { useAuth } from '../../hooks/useAuth';
import { parseSupabaseError } from '../../utils/errors';

const schema = z.object({ email: z.string().email('يرجى إدخال بريد إلكتروني صحيح') });

export function ResendConfirmationForm({ defaultEmail = '' }) {
  const { resendSignupConfirmation } = useAuth();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema), defaultValues: { email: defaultEmail } });

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = window.setTimeout(() => setCooldown((current) => current - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const onSubmit = async ({ email }) => {
    setError('');
    setMessage('');
    try {
      await resendSignupConfirmation(email);
      setMessage('إذا كان لهذا البريد تأكيد معلّق، فتحقق من صندوق الوارد والرسائل غير المرغوب فيها. قبول الطلب لا يؤكد وصول الرسالة.');
      setCooldown(60);
    } catch (cause) {
      setError(parseSupabaseError(cause));
      if (cause?.status === 429) setCooldown(60);
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-3" dir="rtl">
      <Input label="البريد الإلكتروني" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
      {message && <p role="status" className="text-sm text-green-800">{message}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <Button type="submit" className="w-full" loading={isSubmitting} disabled={isSubmitting || cooldown > 0}>
        {cooldown > 0 ? `انتظر ${cooldown} ثانية` : 'إعادة إرسال رسالة التأكيد'}
      </Button>
    </form>
  );
}
