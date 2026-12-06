import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Spinner } from '../../components/ui/Spinner';
import { EmptyState } from '../../components/common/EmptyState';
import { projectService } from '../../services/api/projectService';
import { parseSupabaseError } from '../../utils/errors';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { ROUTES } from '../../constants/routes';
import { projectStatusLabels } from './statusLabels';
import { projectPath } from './landownerPaths';

const linkClass = 'inline-flex min-h-12 items-center justify-center rounded-lg bg-blue-900 px-5 py-2 text-center text-base text-white hover:bg-blue-800';

export function MyProjectsPage() {
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [status, setStatus] = useState('all');

  useEffect(() => {
    async function loadProjects() {
      setLoading(true);
      setError('');

      try {
        setProjects(await projectService.getMyProjects());
      } catch (err) {
        setError(parseSupabaseError(err));
      } finally {
        setLoading(false);
      }
    }

    loadProjects();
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

  const usedStatuses = Object.keys(projectStatusLabels).filter((key) =>
    projects.some((project) => project.status === key)
  );
  const visibleProjects = status === 'all' ? projects : projects.filter((project) => project.status === status);

  return (
    <div dir="rtl" className="space-y-6 text-right">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-600">مساحة المالك</p>
          <h1 className="mt-2 text-3xl font-bold text-slate-900">مشاريعي</h1>
        </div>
        <Link to={ROUTES.LANDOWNER_CREATE_PROJECT} className={linkClass}>
          إنشاء مشروع جديد
        </Link>
      </div>

      {projects.length === 0 ? (
        <EmptyState
          title="لم تقم بإضافة أي مشاريع بعد"
          description="ابدأ بإنشاء أول مشروع ثم قسمه إلى حزم عمل."
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="project-status-filter" className="text-sm text-slate-700">
              تصفية بالحالة
            </label>
            <select
              id="project-status-filter"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
            >
              <option value="all">كل الحالات</option>
              {usedStatuses.map((key) => (
                <option key={key} value={key}>
                  {projectStatusLabels[key]}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {visibleProjects.map((project) => (
              <article key={project.id} className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xl font-bold text-slate-900">{project.title}</h2>
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700">
                    {projectStatusLabels[project.status] || project.status}
                  </span>
                </div>
                <p className="text-slate-600">
                  {project.city} • الميزانية:{' '}
                  {project.estimated_budget ? formatCurrency(project.estimated_budget) : 'غير محددة'}
                </p>
                <p className="text-sm text-slate-600">
                  حزم العمل: {project.project_packages?.[0]?.count || 0} • أنشئ في {formatDate(project.created_at)}
                </p>
                <Link to={projectPath(project.id)} className={linkClass}>
                  فتح المشروع
                </Link>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
