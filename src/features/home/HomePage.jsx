import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ClipboardList, FileCheck2, HardHat } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ROUTES } from '../../constants/routes';
import { USER_ROLES } from '../../constants/roles';

const projectSteps = [
  {
    number: '01',
    title: 'انشر مشروعك',
    description: 'أضف تفاصيل المشروع ونطاق العمل الذي تريد تنفيذه.',
  },
  {
    number: '02',
    title: 'راجع العروض',
    description: 'قارن تفاصيل العروض المقدمة لمشروعك قبل اتخاذ القرار.',
  },
  {
    number: '03',
    title: 'تابع التنفيذ',
    description: 'تابع مراحل العمل من مساحة المشروع المخصصة لك.',
  },
];

export function HomePage() {
  return (
    <div dir="rtl" className="space-y-0">
      <section className="bg-foundation-primary text-white">
        <div className="mx-auto grid max-w-[1440px] items-center gap-8 px-5 py-12 sm:px-8 lg:grid-cols-[minmax(0,1fr)_472px] lg:gap-16 lg:px-20 lg:py-16">
          <div className="space-y-6">
            <p className="text-sm font-semibold text-white/80">منصة للمشروعات السكنية في مصر</p>
            <h1 className="text-[32px] font-bold leading-[1.4] sm:text-4xl">
              كل خطوة أوضح
              <br />
              لما مشروعك في مكان واحد.
            </h1>
            <p className="max-w-2xl text-base leading-[26px] text-white/90 sm:text-lg">
              نظّم تفاصيل مشروعك، وراجع عروض المقاولين، وتابع مراحل التنفيذ من مساحة واحدة.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link to={ROUTES.REGISTER} state={{ role: USER_ROLES.LANDOWNER }}>
                <Button
                  size="lg"
                  className="border border-white bg-white text-foundation-primary hover:bg-foundation-background"
                >
                  ابدأ كصاحب أرض
                  <ArrowLeft className="me-2 h-5 w-5" />
                </Button>
              </Link>
              <Link to={ROUTES.REGISTER} state={{ role: USER_ROLES.CONTRACTOR }}>
                <Button
                  variant="outline"
                  size="lg"
                  className="border-white text-white hover:bg-white/10"
                >
                  انضم كمقاول
                </Button>
              </Link>
            </div>
          </div>

          <Card className="rounded-2xl border-0 bg-foundation-surface p-6 text-foundation-text sm:p-8">
            <div className="space-y-5">
              {projectSteps.map((step) => (
                <div
                  key={step.number}
                  className="flex gap-4 rounded-xl bg-foundation-background p-4 sm:p-5"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-foundation-active-tint text-sm font-bold text-foundation-primary">
                    {step.number}
                  </span>
                  <div>
                    <h2 className="text-base font-bold text-foundation-text">{step.title}</h2>
                    <p className="mt-1 text-sm leading-[23px] text-foundation-secondary">
                      {step.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </section>

      <section id="how-it-works" className="bg-foundation-surface">
        <div className="mx-auto max-w-[1440px] px-5 py-12 sm:px-8 lg:px-20 lg:py-16">
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-foundation-accent-text">كيف تعمل المنصة</p>
            <h2 className="mt-2 text-2xl font-bold leading-[1.5] text-foundation-primary sm:text-[28px]">
              مساحة أوضح لكل طرف في المشروع
            </h2>
            <p className="mt-3 text-base leading-[26px] text-foundation-secondary">
              يختار كل مستخدم دوره، ثم يتابع المهام المتاحة له من حسابه.
            </p>
          </div>

          <div className="mt-8 grid gap-5 md:grid-cols-2">
            <Card className="rounded-2xl border-foundation-border bg-foundation-background p-6">
              <ClipboardList className="h-7 w-7 text-foundation-primary" />
              <h3 className="mt-4 text-xl font-bold text-foundation-text">لصاحب الأرض</h3>
              <p className="mt-2 text-sm leading-[23px] text-foundation-secondary">
                أنشئ مشروعًا، راجع عروض المقاولين، وتابع مشروعاتك ومراحل تنفيذها.
              </p>
              <Link
                to={ROUTES.REGISTER}
                state={{ role: USER_ROLES.LANDOWNER }}
                className="mt-5 inline-flex min-h-11 items-center gap-2 font-semibold text-foundation-primary hover:underline"
              >
                ابدأ كصاحب أرض
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </Card>

            <Card className="rounded-2xl border-foundation-border bg-foundation-background p-6">
              <HardHat className="h-7 w-7 text-foundation-primary" />
              <h3 className="mt-4 text-xl font-bold text-foundation-text">للمقاول</h3>
              <p className="mt-2 text-sm leading-[23px] text-foundation-secondary">
                أنشئ ملفك المهني، استعرض المشروعات المتاحة، وأدر العروض التي تقدمها.
              </p>
              <Link
                to={ROUTES.REGISTER}
                state={{ role: USER_ROLES.CONTRACTOR }}
                className="mt-5 inline-flex min-h-11 items-center gap-2 font-semibold text-foundation-primary hover:underline"
              >
                انضم كمقاول
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </Card>
          </div>
        </div>
      </section>

      <section className="bg-foundation-background">
        <div className="mx-auto grid max-w-[1440px] gap-8 px-5 py-12 sm:px-8 md:grid-cols-[auto_1fr] md:items-center lg:px-20 lg:py-16">
          <FileCheck2 className="h-10 w-10 text-foundation-accent-text" />
          <div>
            <h2 className="text-xl font-bold text-foundation-primary">اتفاق واضح بين الأطراف</h2>
            <p className="mt-2 text-sm leading-[23px] text-foundation-secondary">
              راجع نطاق العمل والتفاصيل مع الطرف الآخر قبل الاتفاق. المنصة أداة لإدارة المشروع، ولا تقدم خدمات الدفع أو ضمانًا ماليًا.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
