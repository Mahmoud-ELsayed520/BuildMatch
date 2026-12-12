import React from 'react';
import { Outlet } from 'react-router-dom';
import { Building2 } from 'lucide-react';
import { Navbar } from '../../components/common/Navbar';
import { Footer } from '../../components/common/Footer';

export function AuthLayout() {
  return (
    <div dir="rtl" className="flex min-h-screen flex-col bg-foundation-background">
      <Navbar />
      <main className="w-full flex-1">
        <div className="mx-auto grid w-full max-w-[1120px] grid-cols-1 items-center gap-6 px-5 py-8 sm:px-8 lg:grid-cols-2 lg:gap-16 lg:py-16">
          <section className="rounded-2xl border border-foundation-border bg-foundation-surface p-6 sm:p-10">
            <Outlet />
          </section>
          <aside className="hidden space-y-6 rounded-2xl bg-foundation-primary p-6 text-right text-white sm:p-10 lg:block">
            <div className="flex items-center gap-3 text-xl font-bold">
              <Building2 className="h-7 w-7" />
              <span>BuildMatch</span>
            </div>
            <h1 className="text-2xl font-bold leading-[1.6]">
              كل خطوة أوضح
              <br />
              لما مشروعك في مكان واحد.
            </h1>
            <p className="text-base leading-[26px]">
              تابع مشروعك وعروضك إذا كنت صاحب أرض، أو أدر ملفك وفرصك إذا كنت مقاولًا.
            </p>
            <p className="text-sm leading-[23px] text-white/90">
              ابدأ من حساب واحد، وتابع الأدوات المرتبطة بدورك.
            </p>
          </aside>
        </div>
      </main>
      <Footer />
    </div>
  );
}
