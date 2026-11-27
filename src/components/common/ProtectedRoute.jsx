import React, { useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { ROUTES } from '../../constants/routes';
import { Spinner } from '../ui/Spinner';

export function ProtectedRoute({ children }) {
  const { user, loading, profileStatus, reloadProfile, logout } = useAuth();
  const location = useLocation();
  const [busy, setBusy] = useState(false);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Spinner size="lg" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to={ROUTES.LOGIN} state={{ from: location }} replace />;
  }

  if (profileStatus === 'missing' || profileStatus === 'error') {
    const retry = async () => {
      setBusy(true);
      await reloadProfile();
      setBusy(false);
    };
    const signOut = async () => {
      setBusy(true);
      try { await logout(); } finally { setBusy(false); }
    };

    return (
      <main className="min-h-screen bg-gray-50 flex items-center justify-center px-4" dir="rtl">
        <section className="w-full max-w-lg rounded-xl border border-amber-200 bg-white p-6 shadow-sm" aria-labelledby="profile-required-title">
          <h1 id="profile-required-title" className="text-lg font-bold text-gray-900">تعذر التحقق من بيانات الحساب</h1>
          <p role="alert" className="mt-3 text-sm leading-6 text-gray-700">
            {profileStatus === 'missing'
              ? 'تم تسجيل الدخول، لكن ملف الحساب غير متاح. لا تنشئ حسابًا جديدًا؛ سجّل الخروج وأعد المحاولة، وإذا استمرت المشكلة تواصل مع الدعم.'
              : 'تعذر تحميل ملف الحساب بسبب مشكلة اتصال أو صلاحيات. أعد المحاولة أو سجّل الخروج.'}
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button type="button" disabled={busy} onClick={retry} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              إعادة المحاولة
            </button>
            <button type="button" disabled={busy} onClick={signOut} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 disabled:opacity-50">
              تسجيل الخروج
            </button>
          </div>
        </section>
      </main>
    );
  }

  return children;
}
