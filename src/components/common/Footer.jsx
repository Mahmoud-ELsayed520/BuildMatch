import React from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '../../constants/routes';

export function Footer() {
  return (
    <footer className="mt-auto border-t border-foundation-border bg-foundation-surface py-6">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-4 px-5 text-sm text-foundation-secondary sm:px-8 md:flex-row md:items-center md:justify-between lg:px-20">
        <p>© 2026 BuildMatch. منصة لتنظيم مشروعات البناء السكنية.</p>
        <nav aria-label="روابط التذييل" className="flex flex-wrap gap-x-5 gap-y-2">
          <Link to={`${ROUTES.HOME}#how-it-works`} className="min-h-11 inline-flex items-center hover:text-foundation-primary">
            كيف تعمل المنصة
          </Link>
          <Link to={ROUTES.LOGIN} className="min-h-11 inline-flex items-center hover:text-foundation-primary">
            تسجيل الدخول
          </Link>
        </nav>
        <p className="text-xs leading-5">
          لا تقدم المنصة خدمات الدفع الإلكتروني أو ضمانًا ماليًا.
        </p>
      </div>
    </footer>
  );
}
