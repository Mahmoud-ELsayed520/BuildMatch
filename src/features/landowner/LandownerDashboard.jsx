import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Spinner } from '../../components/ui/Spinner';
import { EmptyState } from '../../components/common/EmptyState';
import { useAuth } from '../../hooks/useAuth';
import { parseSupabaseError } from '../../utils/errors';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { ROUTES } from '../../constants/routes';
import { projectStatusLabels, packageStatusLabels } from './statusLabels';
import { getDashboardData } from './dashboardData';
import { executionPath, packagePath, projectPath } from './landownerPaths';

const linkClass = 'inline-flex min-h-12 w-full items-center justify-center rounded-lg bg-foundation-primary px-5 py-2 text-center text-base text-white hover:brightness-90 sm:w-56';

function getProposalsCount(packages) {
  return packages.reduce((total, pkg) => total + (pkg.proposals?.[0]?.count || 0), 0);
}

function getStatusSummary(packages) {
  return Object.keys(packageStatusLabels)
    .map((status) => ({
      status,
      count: packages.filter((pkg) => pkg.status === status).length,
    }))
    .filter((item) => item.count > 0);
}

export function LandownerDashboard() {
  const { profile } = useAuth();
  const [data, setData] = useState({ projects: [], reviews: [], changes: [], activities: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const requestSequence = useRef(0);

  useEffect(() => {
    async function loadData() {
      const sequence = ++requestSequence.current;
      setLoading(true);
      setError('');

      try {
        const nextData = await getDashboardData();
        if (sequence === requestSequence.current) setData(nextData);
      } catch (err) {
        if (sequence === requestSequence.current) setError(parseSupabaseError(err));
      } finally {
        if (sequence === requestSequence.current) setLoading(false);
      }
    }

    loadData();
  }, [reload]);

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="lg" />
      </div>
    );
  }

  if (error) {
    return (
      <div dir="rtl" role="alert" className="space-y-4 rounded-2xl border border-foundation-danger bg-foundation-danger-tint p-6 text-center">
        <p className="text-foundation-danger">{error}</p>
        <Button variant="outline" onClick={() => setReload(reload + 1)}>
          إعادة المحاولة
        </Button>
      </div>
    );
  }

  const { projects, reviews, changes, activities } = data;
  const allPackages = projects.flatMap((project) => project.packages);
  const activeProjects = projects.filter(
    (project) => !['draft', 'completed', 'cancelled', 'closed'].includes(project.status)
  );

  const recentProjects = projects.slice(0, 3);
  const featuredProject = activeProjects[0] || projects[0];
  const review = reviews[0];
  const change = changes[0];

  const metrics = [
    { title: 'مشروعات نشطة', value: activeProjects.length },
    { title: 'حزم مفتوحة', value: allPackages.filter((pkg) => pkg.status === 'open').length },
    { title: 'عروض مستلمة', value: getProposalsCount(allPackages) },
    { title: 'مراحل بانتظار المراجعة', value: reviews.length },
  ];

  return (
    <div dir="rtl" className="space-y-6 text-right">
      <div>
        <p className="text-sm font-medium text-foundation-secondary">مساحة المالك</p>
        <h1 className="mt-2 text-[32px] font-bold leading-[52px] text-foundation-primary">لوحة التحكم</h1>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map((metric) => (
          <Card key={metric.title} className="rounded-2xl border-foundation-border px-5 py-4 shadow-none">
            <p className="text-sm text-foundation-secondary">{metric.title}</p>
            <p className="mt-2 text-2xl font-bold text-foundation-text">{metric.value}</p>
          </Card>
        ))}
      </div>

      <section className="space-y-4 rounded-2xl border border-foundation-border bg-foundation-surface p-6">
        <h2 className="text-2xl font-bold text-foundation-text">
          أهلاً{profile?.full_name ? `، ${profile.full_name}` : ''}. خلّينا نتابع مشروعك.
        </h2>
        {featuredProject && (
          <>
            <p className="text-xl font-bold text-foundation-text">
              {featuredProject.title} • {featuredProject.city}
            </p>
            <p className="text-foundation-secondary">
              {projectStatusLabels[featuredProject.status] || featuredProject.status}
              {featuredProject.expected_completion_date &&
                ` • مستهدف الانتهاء ${formatDate(featuredProject.expected_completion_date)}`}
            </p>
            <Link to={projectPath(featuredProject.id)} className={linkClass}>
              متابعة المشروع
            </Link>
          </>
        )}
      </section>

      {(change || review) && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {change && (
            <section className="space-y-4 rounded-2xl border border-foundation-border bg-foundation-surface p-6">
              <h2 className="text-xl font-bold text-foundation-text">طلب تغيير بانتظار قرارك</h2>
              <p className="text-foundation-secondary">
                {change.title} • التكلفة: {formatCurrency(change.cost_impact)} • المدة:{' '}
                <span dir="ltr">{change.time_impact_days}</span> يوم
              </p>
              <Link to={packagePath(change.package_id)} className={linkClass}>
                مراجعة طلب التغيير
              </Link>
            </section>
          )}
          {review && (
            <section className="space-y-4 rounded-2xl border border-foundation-border bg-foundation-surface p-6">
              <h2 className="text-xl font-bold text-foundation-text">مرحلة جاهزة للمراجعة</h2>
              <p className="text-foundation-secondary">
                {review.title} • {review.packageTitle}
              </p>
              <Link to={executionPath(review.packageId)} className={linkClass}>
                مراجعة المرحلة
              </Link>
            </section>
          )}
        </div>
      )}

      <section className="space-y-4 rounded-2xl border border-foundation-border bg-foundation-surface p-6">
        <h2 className="text-2xl font-bold text-foundation-text">آخر النشاط</h2>
        {activities.length === 0 ? (
          <p className="text-foundation-secondary">لا يوجد نشاط حتى الآن.</p>
        ) : (
          <ul className="space-y-4">
            {activities.map((activity) => (
              <li key={activity.id} className="space-y-2 rounded-xl border border-foundation-border px-5 py-4">
                <h3 className="text-xl font-bold text-foundation-text">{activity.title}</h3>
                <p className="text-foundation-secondary">
                  {formatDate(activity.date)} • {activity.packageTitle}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-4 rounded-2xl border border-foundation-border bg-foundation-surface p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-2xl font-bold text-foundation-text">أحدث مشروعاتي</h2>
          {projects.length > recentProjects.length && (
            <Link to={ROUTES.LANDOWNER_PROJECTS} className="text-sm font-bold text-foundation-primary hover:underline">
              عرض كل المشاريع
            </Link>
          )}
        </div>

        {projects.length === 0 ? (
          <EmptyState
            title="لم تقم بإضافة أي مشاريع بعد"
            description="ابدأ بإنشاء أول مشروع ثم قسمه إلى حزم عمل."
          />
        ) : (
          recentProjects.map((project) => (
            <article key={project.id} className="space-y-3 rounded-xl border border-foundation-border p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xl font-bold text-foundation-text">{project.title}</h3>
                <span className="rounded-full bg-foundation-background px-3 py-1 text-xs text-foundation-secondary">
                  {projectStatusLabels[project.status] || project.status}
                </span>
              </div>
              <p className="text-foundation-secondary">
                {project.city} • الميزانية:{' '}
                {project.estimated_budget ? formatCurrency(project.estimated_budget) : 'غير محددة'}
              </p>
              <p className="text-sm text-foundation-secondary">
                حزم العمل: {project.packages.length} • العروض المستلمة: {getProposalsCount(project.packages)}
              </p>
              {project.packages.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {getStatusSummary(project.packages).map((item) => (
                    <li key={item.status} className="rounded-lg border border-foundation-border px-3 py-1 text-xs text-foundation-secondary">
                      {packageStatusLabels[item.status]}: {item.count}
                    </li>
                  ))}
                </ul>
              )}
              <Link to={projectPath(project.id)} className={linkClass}>
                فتح المشروع
              </Link>
            </article>
          ))
        )}
      </section>

      <Link to={ROUTES.LANDOWNER_CREATE_PROJECT} className={linkClass}>
        إنشاء مشروع جديد
      </Link>
    </div>
  );
}
