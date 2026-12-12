import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { loginSchema } from '../../validations/authSchemas';
import { useAuth } from '../../hooks/useAuth';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { ROUTES } from '../../constants/routes';
import { getSafeAuthDiagnostic, parseSupabaseError } from '../../utils/errors';
import { getRoleHomePath, getSafeReturnPath } from '../../utils/authRedirects';
import { Eye, EyeOff } from 'lucide-react';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [serverError, setServerError] = useState(null);
  const [passwordVisible, setPasswordVisible] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (data) => {
    try {
      setServerError(null);
      const result = await login(data);
      const destination = getSafeReturnPath(location.state?.from?.pathname) || getRoleHomePath(result.profile?.role);
      navigate(destination, { replace: true });
    } catch (err) {
      if (import.meta.env.DEV) {
        console.error('Supabase sign-in failed', getSafeAuthDiagnostic(err));
      }
      setServerError(parseSupabaseError(err));
    }
  };

  return (
    <div dir="rtl" className="space-y-6 text-right">
      <div>
        <h2 className="text-[32px] font-bold leading-[52px] text-foundation-primary">تسجيل الدخول</h2>
        <p className="mt-1 text-base text-foundation-secondary">أهلًا بعودتك إلى بيلد ماتش</p>
      </div>

      {serverError && (
        <div role="alert" className="rounded-lg border border-foundation-danger bg-foundation-danger-tint p-3 text-sm text-foundation-danger">
          {serverError}
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <Input
          label="البريد الإلكتروني"
          type="email"
          placeholder="example@buildmatch.eg"
          error={errors.email?.message}
          {...register('email')}
        />

        <Input
          label="كلمة المرور"
          type={passwordVisible ? 'text' : 'password'}
          placeholder="••••••••"
          error={errors.password?.message}
          {...register('password')}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-pressed={passwordVisible}
          onClick={() => setPasswordVisible((visible) => !visible)}
        >
          {passwordVisible ? <EyeOff className="me-2 h-4 w-4" /> : <Eye className="me-2 h-4 w-4" />}
          {passwordVisible ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
        </Button>

        <Button type="submit" variant="primary" className="mt-2 w-full" loading={isSubmitting}>
          تسجيل الدخول
        </Button>
      </form>

      <div className="border-t border-foundation-border pt-4 text-sm text-foundation-secondary">
        <Link to={ROUTES.FORGOT_PASSWORD} className="mb-3 block font-semibold text-foundation-primary hover:underline">
          نسيت كلمة المرور؟
        </Link>
        ليس لديك حساب؟{' '}
        <Link to={ROUTES.REGISTER} className="font-semibold text-foundation-primary hover:underline">
          سجل الآن مجاناً
        </Link>
      </div>
    </div>
  );
}
