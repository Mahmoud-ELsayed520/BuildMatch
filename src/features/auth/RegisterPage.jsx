import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { registerSchema } from '../../validations/authSchemas';
import { useAuth } from '../../hooks/useAuth';
import { USER_ROLES } from '../../constants/roles';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { ROUTES } from '../../constants/routes';
import { parseSupabaseError } from '../../utils/errors';
import { ResendConfirmationForm } from './ResendConfirmationForm';
import { getRoleHomePath } from '../../utils/authRedirects';

export function RegisterPage() {
  const { register: signup } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState(null);
  const [registrationNotice, setRegistrationNotice] = useState(null);
  const [pendingEmail, setPendingEmail] = useState('');
  const initialRole = location.state?.role === USER_ROLES.CONTRACTOR
    ? USER_ROLES.CONTRACTOR
    : USER_ROLES.LANDOWNER;

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      role: initialRole,
      city: 'Cairo',
    },
  });

  const selectedRole = watch('role');

  const onSubmit = async (data) => {
    try {
      setServerError(null);
      setRegistrationNotice(null);
      const result = await signup(data);
      if (!result?.session) {
        setPendingEmail(data.email);
        setRegistrationNotice('إذا كان هذا بريداً جديداً، فتحقق من صندوق الوارد بحثاً عن رابط التأكيد.');
        return;
      }
      if (result.profileStatus !== 'ready' || !result.profile?.role) {
        setRegistrationNotice('تم إنشاء جلسة الحساب لكن ملفه غير متاح. لا تعاود التسجيل؛ سجّل الخروج وأعد المحاولة لاحقاً أو تواصل مع الدعم.');
        return;
      }
      navigate(getRoleHomePath(result.profile.role), { replace: true });
    } catch (err) {
      setServerError(parseSupabaseError(err));
    }
  };

  return (
    <div dir="rtl" className="space-y-6 text-right">
      <div>
        <h2 className="text-[28px] font-bold leading-[1.6] text-foundation-primary">ابدأ بالدور المناسب لك</h2>
        <p className="mt-1 text-base text-foundation-secondary">اختر كيف ستستخدم بيلد ماتش. ستكمل بعدها بيانات حسابك.</p>
      </div>

      {serverError && (
        <div role="alert" className="rounded-lg border border-foundation-danger bg-foundation-danger-tint p-3 text-sm text-foundation-danger">
          {serverError}
        </div>
      )}

      {registrationNotice && (
        <div role="status" className="rounded-lg border border-foundation-success bg-foundation-success-tint p-3 text-sm text-foundation-success-text">
          {registrationNotice}
        </div>
      )}
      {pendingEmail && <ResendConfirmationForm defaultEmail={pendingEmail} />}

      <div role="group" aria-label="اختر نوع الحساب" className="grid gap-3 md:grid-cols-2">
        <button
          type="button"
          onClick={() => setValue('role', USER_ROLES.LANDOWNER)}
          aria-pressed={selectedRole === USER_ROLES.LANDOWNER}
          className={`min-h-11 rounded-2xl border p-5 text-right transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foundation-active ${
            selectedRole === USER_ROLES.LANDOWNER
              ? 'border-foundation-primary bg-foundation-surface'
              : 'border-foundation-border bg-foundation-surface hover:bg-foundation-background'
          }`}
        >
          <span className="block text-sm font-semibold text-foundation-review-text">لديك أرض أو مشروع؟</span>
          <span className="mt-3 block text-xl font-bold text-foundation-text">أنا صاحب أرض</span>
          <span className="mt-3 block text-sm leading-[23px] text-foundation-secondary">
            انشر احتياجك، واكتشف مقاولين مناسبين، وقارن العروض على أساس واضح.
          </span>
          <span className="mt-3 block text-sm leading-[23px] text-foundation-secondary">
            تفاصيل مشروع في مكان واحد<br />
            مقارنة منظمة بين العروض<br />
            قرار مبني على النطاق والخبرة
          </span>
        </button>
        <button
          type="button"
          onClick={() => setValue('role', USER_ROLES.CONTRACTOR)}
          aria-pressed={selectedRole === USER_ROLES.CONTRACTOR}
          className={`min-h-11 rounded-2xl border p-5 text-right transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foundation-active ${
            selectedRole === USER_ROLES.CONTRACTOR
              ? 'border-foundation-primary bg-foundation-surface'
              : 'border-foundation-border bg-foundation-surface hover:bg-foundation-background'
          }`}
        >
          <span className="block text-sm font-semibold text-foundation-review-text">لديك خبرة تنفيذ؟</span>
          <span className="mt-3 block text-xl font-bold text-foundation-text">أنا مقاول</span>
          <span className="mt-3 block text-sm leading-[23px] text-foundation-secondary">
            اعرض تخصصك وخبراتك وقدّم عروضًا على مشروعات تناسب نطاق عملك.
          </span>
          <span className="mt-3 block text-sm leading-[23px] text-foundation-secondary">
            ملف مهني وسابقة أعمال<br />
            تحديد مناطق الخدمة والتخصصات<br />
            عرض واضح للنطاق والمدة والتكلفة
          </span>
        </button>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <Input
          label="الاسم الكامل أو اسم الكيان التجاري"
          placeholder="مثال: أحمد عبد الله أو شركة الصرح"
          error={errors.fullName?.message}
          {...register('fullName')}
        />

        <Input
          label="البريد الإلكتروني"
          type="email"
          placeholder="name@example.eg"
          error={errors.email?.message}
          {...register('email')}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="رقم الهاتف (مصر)"
            placeholder="01012345678"
            error={errors.phone?.message}
            {...register('phone')}
          />
          <Input
            label="المدينة"
            placeholder="القاهرة، الجيزة، الإسكندرية..."
            error={errors.city?.message}
            {...register('city')}
          />
        </div>

        <Input
          label="كلمة المرور"
          type="password"
          placeholder="8 أحرف على الأقل"
          error={errors.password?.message}
          {...register('password')}
        />

        <Input
          label="تأكيد كلمة المرور"
          type="password"
          placeholder="أعد إدخال كلمة المرور"
          error={errors.confirmPassword?.message}
          {...register('confirmPassword')}
        />

        <Button type="submit" variant="primary" className="w-full mt-2" loading={isSubmitting}>
          إنشاء الحساب
        </Button>
      </form>

      <div className="border-t border-foundation-border pt-4 text-sm text-foundation-secondary">
        لديك حساب بالفعل؟{' '}
        <Link to={ROUTES.LOGIN} className="font-semibold text-foundation-primary hover:underline">
          تسجيل الدخول
        </Link>
      </div>
    </div>
  );
}
