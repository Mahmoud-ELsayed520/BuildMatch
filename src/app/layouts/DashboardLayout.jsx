import React, { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Navbar } from '../../components/common/Navbar';
import { Sidebar } from '../../components/common/Sidebar';

export function DashboardLayout() {
  const [navigationOpen, setNavigationOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setNavigationOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!navigationOpen) return undefined;

    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setNavigationOpen(false);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [navigationOpen]);

  return (
    <div dir="rtl" className="flex min-h-screen flex-col bg-foundation-background">
      <Navbar
        onOpenMenu={() => setNavigationOpen((open) => !open)}
        navigationOpen={navigationOpen}
      />
      <div className="relative mx-auto flex w-full max-w-[1440px] flex-1 gap-6 px-5 py-6 md:px-8 md:py-8">
        <Sidebar mobileOpen={navigationOpen} onNavigate={() => setNavigationOpen(false)} />
        <main className="min-w-0 flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
