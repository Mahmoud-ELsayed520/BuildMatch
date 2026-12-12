import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { ROUTES } from '../../constants/routes';
import { Building2, LogOut, ShieldCheck } from 'lucide-react';
import { Button } from '../ui/Button';

export function Navbar() {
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
    <nav dir="rtl" className="bg-foundation-surface border-b border-foundation-border sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between h-16">
          <div className="flex items-center gap-3">
            <Link to={logoDestination} className="flex items-center gap-2 font-bold text-xl text-foundation-primary">
              <Building2 className="w-7 h-7 text-foundation-primary" />
              <span>BuildMatch</span>
            </Link>
            <span className="hidden md:inline text-xs text-gray-400 font-medium border-l border-gray-200 pl-3">
              منصة مطابقة وإدارة مشاريع البناء
            </span>
          </div>

          <div className="flex items-center gap-4">
            {user ? (
              <div className="flex items-center gap-3">
                <div className="text-right hidden sm:block">
                  <div className="text-sm font-semibold text-gray-800">
                    {profile?.full_name || user.email}
                  </div>
                  <div className="text-xs text-brand-600 capitalize">
                    {profile?.role || 'مستخدم'}
                  </div>
                </div>

                {isLandowner && (
                  <>
                    <Link to={ROUTES.CONTRACTOR_DIRECTORY} className="text-sm text-foundation-secondary hover:text-foundation-primary font-medium">
                      دليل المقاولين
                    </Link>
                    <Link to={ROUTES.LANDOWNER_DASHBOARD} className="text-sm text-foundation-secondary hover:text-foundation-primary font-medium">
                    لوحة المالك
                    </Link>
                  </>
                )}
                {isContractor && (
                  <Link to={ROUTES.CONTRACTOR_DASHBOARD} className="text-sm text-foundation-secondary hover:text-foundation-primary font-medium">
                    لوحة المقاول
                  </Link>
                )}
                {isAdmin && (
                  <Link to={ROUTES.ADMIN_DASHBOARD} className="text-sm text-foundation-primary hover:brightness-90 font-medium flex items-center gap-1">
                    <ShieldCheck className="w-4 h-4" />
                    لوحة الإدارة
                  </Link>
                )}

                <Button variant="ghost" size="sm" onClick={handleLogout} className="text-red-600 hover:text-red-700 hover:bg-red-50">
                  <LogOut className="w-4 h-4 ml-1" />
                  خروج
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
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
