import React from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { ROUTES } from '../../constants/routes';
import {
  FolderKanban,
  PlusCircle,
  Search,
  FileText,
  Hammer,
  ShieldCheck,
  LayoutDashboard,
  UserCheck,
  Users,
  FolderKanban as ProjectsIcon,
  ScrollText,
  Building2,
  Flag,
  X,
} from 'lucide-react';

export function Sidebar({ mobileOpen = false, onNavigate }) {
  const { isLandowner, isContractor, isAdmin } = useAuth();

  const navItemClass = ({ isActive }) =>
    `flex min-h-11 items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foundation-active ${
      isActive
        ? isAdmin
          ? 'bg-white/15 font-semibold text-white'
          : 'bg-foundation-active-tint font-semibold text-foundation-primary'
        : isAdmin
          ? 'text-white hover:bg-white/10'
          : 'text-foundation-secondary hover:bg-foundation-background hover:text-foundation-text'
    }`;

  return (
    <>
      {mobileOpen && (
        <button
          type="button"
          aria-label="إغلاق قائمة التنقل"
          className="fixed inset-0 z-30 cursor-default bg-slate-950/40 lg:hidden"
          onClick={onNavigate}
        />
      )}
      <aside
        id="dashboard-navigation"
        dir="rtl"
        aria-label="التنقل الرئيسي"
        className={`${mobileOpen
          ? 'fixed bottom-0 right-0 top-[68px] z-50 flex w-[min(18rem,calc(100vw-2rem))] shadow-xl md:top-[72px] lg:static lg:z-auto lg:w-[252px] lg:shadow-none'
          : 'hidden lg:static lg:flex lg:w-[252px]'} min-h-[calc(100vh-4.5rem)] shrink-0 flex-col justify-between overflow-y-auto border-l border-foundation-border bg-foundation-surface p-4 text-foundation-text lg:min-h-[calc(100vh-4.5rem)] ${isAdmin ? 'border-transparent bg-foundation-primary text-white' : ''}`}
      >
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-2 px-3">
            <h2 className="text-base font-bold text-current">
              {isAdmin ? 'إدارة المنصة' : isContractor ? 'مساحة المقاول' : 'مساحة المالك'}
            </h2>
            <button
              type="button"
              aria-label="إغلاق قائمة التنقل"
              className="rounded-lg p-2 text-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foundation-active lg:hidden"
              onClick={onNavigate}
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {isLandowner && (
            <nav className="space-y-1">
              <NavLink to={ROUTES.LANDOWNER_DASHBOARD} end className={navItemClass} onClick={onNavigate}>
                <LayoutDashboard className="h-5 w-5 shrink-0 text-current" />
                <span>نظرة عامة</span>
              </NavLink>
              <NavLink to={ROUTES.LANDOWNER_PROJECTS} end className={navItemClass} onClick={onNavigate}>
                <FolderKanban className="h-5 w-5 shrink-0 text-current" />
                <span>مشاريعي</span>
              </NavLink>
              <NavLink to={ROUTES.LANDOWNER_CREATE_PROJECT} className={navItemClass} onClick={onNavigate}>
                <PlusCircle className="h-5 w-5 shrink-0 text-current" />
                <span>نشر مشروع جديد</span>
              </NavLink>
              <NavLink to={ROUTES.CONTRACTOR_DIRECTORY} className={navItemClass} onClick={onNavigate}>
                <Building2 className="h-5 w-5 shrink-0 text-current" />
                <span>دليل المقاولين</span>
              </NavLink>
              <NavLink to={ROUTES.EXECUTION_DASHBOARD} className={navItemClass} onClick={onNavigate}>
                <Hammer className="h-5 w-5 shrink-0 text-current" />
                <span>متابعة التنفيذ</span>
              </NavLink>
            </nav>
          )}

          {isContractor && (
            <nav className="space-y-1">
              <NavLink to={ROUTES.CONTRACTOR_DASHBOARD} end className={navItemClass} onClick={onNavigate}>
                <LayoutDashboard className="h-5 w-5 shrink-0 text-current" />
                <span>لوحة التحكم</span>
              </NavLink>
              <NavLink to={ROUTES.CONTRACTOR_DISCOVERY} className={navItemClass} onClick={onNavigate}>
                <Search className="h-5 w-5 shrink-0 text-current" />
                <span>تصفح المشاريع المفتوحة</span>
              </NavLink>
              <NavLink to={ROUTES.CONTRACTOR_PROPOSALS} className={navItemClass} onClick={onNavigate}>
                <FileText className="h-5 w-5 shrink-0 text-current" />
                <span>عروضي المقدمة</span>
              </NavLink>
              <NavLink to={ROUTES.EXECUTION_DASHBOARD} className={navItemClass} onClick={onNavigate}>
                <Hammer className="h-5 w-5 shrink-0 text-current" />
                <span>حزم العمل قيد التنفيذ</span>
              </NavLink>
              <NavLink to={ROUTES.CONTRACTOR_PROFILE} className={navItemClass} onClick={onNavigate}>
                <UserCheck className="h-5 w-5 shrink-0 text-current" />
                <span>ملفي المهني والتوثيق</span>
              </NavLink>
            </nav>
          )}

          {isAdmin && (
            <nav className="space-y-1">
              <NavLink to={ROUTES.ADMIN_DASHBOARD} end className={navItemClass} onClick={onNavigate}>
                <ShieldCheck className="h-5 w-5 shrink-0 text-current" />
                <span>لوحة الرقابة العامة</span>
              </NavLink>
              <NavLink to={ROUTES.ADMIN_VERIFICATIONS} className={navItemClass} onClick={onNavigate}>
                <UserCheck className="h-5 w-5 shrink-0 text-current" />
                <span>طلبات توثيق المقاولين</span>
              </NavLink>
              <NavLink to={ROUTES.ADMIN_USERS} className={navItemClass} onClick={onNavigate}>
                <Users className="h-5 w-5 shrink-0 text-current" />
                <span>إدارة المستخدمين</span>
              </NavLink>
              <NavLink to={ROUTES.ADMIN_PROJECTS} className={navItemClass} onClick={onNavigate}>
                <ProjectsIcon className="h-5 w-5 shrink-0 text-current" />
                <span>مشاريع المنصة</span>
              </NavLink>
              <NavLink to={ROUTES.ADMIN_REPORTS} className={navItemClass} onClick={onNavigate}>
                <Flag className="h-5 w-5 shrink-0 text-current" />
                <span>بلاغات المستخدمين</span>
              </NavLink>
              <NavLink to={ROUTES.ADMIN_AUDIT_LOGS} className={navItemClass} onClick={onNavigate}>
                <ScrollText className="h-5 w-5 shrink-0 text-current" />
                <span>سجل التدقيق</span>
              </NavLink>
            </nav>
          )}
        </div>

        <div className={`border-t pt-4 px-2 text-xs ${isAdmin ? 'border-white/20 text-white/75' : 'border-foundation-border text-foundation-secondary'}`}>
          BuildMatch v0.1.0 (MVP)
        </div>
      </aside>
    </>
  );
}
