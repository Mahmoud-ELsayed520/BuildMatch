import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { ROUTES } from '../../constants/routes';
import { Building2, LogOut, Menu, ShieldCheck } from 'lucide-react';
import { Button } from '../ui/Button';

export function Navbar({ onOpenMenu, navigationOpen = false }) {
  const { user, profile, logout, isLandowner, isContractor, isAdmin } = useAuth();
  const navigate = useNavigate();
  const logoDestination = !user
    ? ROUTES.HOME
    : isAdmin
      ? ROUTES.ADMIN_DASHBOARD
      : isContractor
        ? ROUTES.CONTRACTOR_DASHBOARD
        : isLandowner
          ? ROUTES.LANDOWNER_DASHBOARD
          : ROUTES.HOME;

  const handleLogout = async () => {
    try {
      await logout();
    } catch {
      // Auth state is cleared by AuthContext even if the provider request fails.
      // The route should still fail closed to login.
    } finally {
      navigate(ROUTES.LOGIN, { replace: true });
    }
  };

  return (
    <nav dir="rtl" className="sticky top-0 z-40 border-b border-foundation-border bg-foundation-surface">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex h-[68px] items-center justify-between md:h-[72px]">
          <div className="flex items-center gap-3">
            <Link to={logoDestination} className="flex items-center gap-2 text-lg font-bold text-foundation-primary sm:text-xl">
              <Building2 className="h-6 w-6 text-foundation-primary sm:h-7 sm:w-7" />
              <span>BuildMatch</span>
            </Link>
            <span className="hidden border-l border-foundation-border ps-3 text-xs font-medium text-foundation-secondary md:inline">
              ابنِ على اختيار واضح
            </span>
          </div>

          <div className="flex items-center gap-4">
            {onOpenMenu && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="lg:hidden"
                aria-controls="dashboard-navigation"
                aria-expanded={navigationOpen}
                onClick={onOpenMenu}
              >
                <Menu className="me-2 h-4 w-4" />
                القائمة
              </Button>
            )}
            {user ? (
              <div className="flex items-center gap-3">
                <div className="hidden text-right xl:block">
                  <div className="text-sm font-semibold text-foundation-text">
                    {profile?.full_name || user.email}
                  </div>
                  <div className="text-xs capitalize text-foundation-secondary">
                    {profile?.role || 'مستخدم'}
                  </div>
                </div>

                {isLandowner && (
                  <>
                    <Link to={ROUTES.CONTRACTOR_DIRECTORY} className="hidden text-sm font-medium text-foundation-secondary hover:text-foundation-primary xl:inline-flex">
                      دليل المقاولين
                    </Link>
                    <Link to={ROUTES.LANDOWNER_DASHBOARD} className="hidden text-sm font-medium text-foundation-secondary hover:text-foundation-primary xl:inline-flex">
                    لوحة المالك
                    </Link>
                  </>
                )}
                {isContractor && (
                  <Link to={ROUTES.CONTRACTOR_DASHBOARD} className="hidden text-sm font-medium text-foundation-secondary hover:text-foundation-primary xl:inline-flex">
                    لوحة المقاول
                  </Link>
                )}
                {isAdmin && (
                  <Link to={ROUTES.ADMIN_DASHBOARD} className="hidden items-center gap-1 text-sm font-medium text-foundation-primary hover:brightness-90 xl:inline-flex">
                    <ShieldCheck className="w-4 h-4" />
                    لوحة الإدارة
                  </Link>
                )}

                <Button variant="ghost" size="sm" onClick={handleLogout} className="text-foundation-danger hover:bg-foundation-danger-tint hover:text-foundation-danger">
                  <LogOut className="me-1 h-4 w-4" />
                  خروج
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Link to={`${ROUTES.HOME}#how-it-works`} className="hidden text-sm font-medium text-foundation-secondary hover:text-foundation-primary md:inline-flex">
                  كيف تعمل المنصة
                </Link>
                <Link to={ROUTES.CONTRACTOR_DIRECTORY} className="hidden text-sm font-medium text-foundation-secondary hover:text-foundation-primary md:inline-flex">
                  المقاولون
                </Link>
                <Link to={ROUTES.LOGIN}>
                  <Button variant="outline" size="sm">تسجيل الدخول</Button>
                </Link>
                <Link to={ROUTES.REGISTER}>
                  <Button variant="primary" size="sm">إنشاء حساب جديد</Button>
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>
    </nav>
  );
}
