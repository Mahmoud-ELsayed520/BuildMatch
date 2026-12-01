import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Spinner } from '../../components/ui/Spinner';
import { EmptyState } from '../../components/common/EmptyState';
import { useAuth } from '../../hooks/useAuth';
import { projectService } from '../../services/api/projectService';
import { packageService } from '../../services/api/packageService';
import { executionService } from '../../services/api/executionService';
import { parseSupabaseError } from '../../utils/errors';
import { formatCurrency } from '../../utils/formatters';
import { ROUTES } from '../../constants/routes';
import { projectStatusLabels, packageStatusLabels } from './statusLabels';

const linkClass = 'inline-flex min-h-12 w-full items-center justify-center rounded-lg bg-blue-900 px-5 py-2 text-center text-base text-white hover:bg-blue-800 sm:w-56';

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
  const [projects, setProjects] = useState([]);
  const [reviewCount, setReviewCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      setError('');

      try {
        const myProjects = await projectService.getMyProjects();
        const projectsWithPackages = await Promise.all(
          myProjects.map(async (project) => {
            const packages = await packageService.getPackagesByProject(project.id);
            return { ...project, packages };
          })
        );
        const executionPackages = await executionService.getMyExecutionPackages();
        const projectIds = myProjects.map((project) => project.id);
        const milestones = executionPackages
          .filter((pkg) => projectIds.includes(pkg.project.id))
          .flatMap((pkg) => pkg.milestones);

        setProjects(projectsWithPackages);
        setReviewCount(milestones.filter((item) => item.status === 'submitted_for_review').length);
      } catch (err) {
        setError(parseSupabaseError(err));
      } finally {
        setLoading(false);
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
      <div dir="rtl" role="alert" className="space-y-4 rounded-lg border border-red-200 bg-red-50 p-6 text-center">
        <p className="text-red-700">{error}</p>
        <Button variant="outline" onClick={() => setReload(reload + 1)}>
          إعادة المحاولة
        </Button>
      </div>
    );
  }

  const allPackages = projects.flatMap((project) => project.packages);
  const activeProjects = projects.filter(
    (project) => !['draft', 'completed', 'cancelled', 'closed'].includes(project.status)
  );

  const metrics = [
    { title: 'مشروعات نشطة', value: activeProjects.length },
    { title: 'حزم مفتوحة', value: allPackages.filter((pkg) => pkg.status === 'open').length },
    { title: 'عروض مستلمة', value: getProposalsCount(allPackages) },
    { title: 'مراحل بانتظار المراجعة', value: reviewCount },
  ];

  return (
    <div dir="rtl" className="space-y-6 text-right">
      <div>
        <p className="text-xs text-slate-600">مساحة المالك</p>
        <h1 className="mt-2 text-3xl font-bold text-slate-900">لوحة التحكم</h1>
        <p className="mt-2 text-slate-600">
          أهلاً{profile?.full_name ? `، ${profile.full_name}` : ''}. خلّينا نتابع مشروعاتك.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric) => (
          <Card key={metric.title} className="rounded-lg border-slate-200 px-5 py-4 shadow-none">
            <p className="text-sm text-slate-900">{metric.title}</p>
            <p className="mt-2 text-slate-600">{metric.value}</p>
          </Card>
        ))}
      </div>

      <section className="space-y-4 rounded-lg bg-white p-4 sm:p-6">
        <h2 className="text-2xl font-bold text-slate-900">مشروعاتي</h2>

        {projects.length === 0 ? (
          <EmptyState
            title="لم تقم بإضافة أي مشاريع بعد"
            description="ابدأ بإنشاء أول مشروع ثم قسمه إلى حزم عمل."
          />
        ) : (
          projects.map((project) => (
            <article key={project.id} className="space-y-3 rounded-lg border border-slate-200 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xl font-bold text-slate-900">{project.title}</h3>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700">
                  {projectStatusLabels[project.status] || project.status}
                </span>
              </div>
              <p className="text-slate-600">
                {project.city} • الميزانية:{' '}
                {project.estimated_budget ? formatCurrency(project.estimated_budget) : 'غير محددة'}
              </p>
              <p className="text-sm text-slate-600">
                حزم العمل: {project.packages.length} • العروض المستلمة: {getProposalsCount(project.packages)}
              </p>
              {project.packages.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {getStatusSummary(project.packages).map((item) => (
                    <li key={item.status} className="rounded-lg border border-slate-200 px-3 py-1 text-xs text-slate-600">
                      {packageStatusLabels[item.status]}: {item.count}
                    </li>
                  ))}
                </ul>
              )}
              <Link to={`/landowner/projects/${project.id}`} className={linkClass}>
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
