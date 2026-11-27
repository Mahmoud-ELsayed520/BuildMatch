import React from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '../../constants/routes';
import { useAuth } from '../../hooks/useAuth';
import { getRoleHomePath } from '../../utils/authRedirects';
import { ResendConfirmationForm } from './ResendConfirmationForm';

export function EmailConfirmedPage() {
  const { emailConfirmed, loading, profile, profileStatus } = useAuth();
  const params = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const linkError = params.has('error') || params.has('error_code') || hash.has('error') || hash.has('error_code');
  return (
    <div className="space-y-5" dir="rtl">
      <h1 className="text-center text-xl font-bold text-gray-900">تأكيد البريد الإلكتروني</h1>
      {linkError ? <p role="alert" className="text-sm text-red-700">رابط التأكيد غير صالح أو انتهت صلاحيته. يمكنك طلب رابط جديد.</p>
        : emailConfirmed ? <p role="status" className="text-sm text-green-800">تم تأكيد البريد. يمكنك المتابعة بعد تحميل ملف الحساب.</p>
          : <p role="status" className="text-sm text-gray-700">{loading ? 'جارٍ التحقق من التأكيد...' : 'لم يتم تأكيد البريد في هذه الجلسة. افتح رابط التأكيد أو اطلب إرساله مجدداً.'}</p>}
      {emailConfirmed && profileStatus === 'ready' && <Link className="block text-center font-semibold text-brand-600" to={getRoleHomePath(profile?.role)}>المتابعة إلى الحساب</Link>}
      {emailConfirmed && (profileStatus === 'missing' || profileStatus === 'error') && <p role="alert" className="text-sm text-red-700">تأكد البريد لكن ملف الحساب غير متاح. لا تنشئ حساباً جديداً؛ تواصل مع الدعم.</p>}
      {!emailConfirmed && <ResendConfirmationForm />}
      <Link className="block text-center text-sm text-brand-600" to={ROUTES.LOGIN}>العودة لتسجيل الدخول</Link>
    </div>
  );
}
