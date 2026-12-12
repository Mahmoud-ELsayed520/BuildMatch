import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { PageHeader } from '../../components/common/PageHeader';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Spinner } from '../../components/ui/Spinner';
import { projectService } from '../../services/api/projectService';
import { formatCurrency, formatArea } from '../../utils/formatters';
import { parseSupabaseError } from '../../utils/errors';
import { useNotification } from '../../context/NotificationContext';
import { ConfirmDialog } from './ConfirmDialog';
import { WorkPackages } from './WorkPackages';
import { projectEditPath } from './landownerPaths';
import { editableProjectStatuses } from './projectEditRules';
import { projectStatusLabels } from './statusLabels';

export function ProjectDetailPage() {
  const { projectId } = useParams();
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const { showNotification } = useNotification();
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState('');
  const [confirmingPublish, setConfirmingPublish] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [confirmingCancellation, setConfirmingCancellation] = useState(false);

  const closePublishConfirmation = () => {
    if (!publishing) setConfirmingPublish(false);
  };

  const publishProject = async () => {
    if (publishing) return;
    setPublishing(true);
    setPublishError('');

    try {
      const published = await projectService.publishProject(project.id);
      setProject((current) => ({ ...current, status: published.status }));
      setConfirmingPublish(false);
      showNotification('تم نشر المشروع بنجاح.', 'success');
    } catch (err) {
      setPublishError(
        err?.code === 'PGRST202'
          ? 'تعذر نشر المشروع لأن خاصية النشر غير متاحة في قاعدة البيانات المنشورة حاليًا.'
          : err?.code === '23514'
            ? 'لا يمكن نشر المشروع. تأكد أن المشروع مسودة وأن به حزمة عمل واحدة على الأقل.'
            : parseSupabaseError(err)
      );
    } finally {
      setPublishing(false);
    }
  };

  const cancelProject = async () => {
    if (cancelling) return;
    setCancelling(true);
    setCancelError('');

    try {
      const cancelled = await projectService.cancelProject(project.id);
      setProject((current) => ({ ...current, status: cancelled.status }));
      setConfirmingCancellation(false);
      showNotification('تم إلغاء المشروع وحزم العمل غير المسندة.', 'success');
    } catch (err) {
      setCancelError(
        err?.code === 'PGRST202'
          ? 'تعذر إلغاء المشروع لأن خاصية الإلغاء غير متاحة في قاعدة البيانات المنشورة حاليًا.'
          : err?.code === '23514'
            ? 'لا يمكن إلغاء المشروع بعد إسناد أي حزمة أو بدء التنفيذ.'
            : parseSupabaseError(err)
      );
    } finally {
      setCancelling(false);
    }
  };

  useEffect(() => {
    async function fetchProjectData() {
      try {
        setLoading(true);
        setProject(await projectService.getProjectById(projectId));
      } catch (err) {
        setError(parseSupabaseError(err));
      } finally {
        setLoading(false);
      }
    }
    fetchProjectData();
  }, [projectId]);

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="lg" />
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="p-6 bg-red-50 border border-red-200 text-red-700 rounded-xl text-center">
        {error || 'لم يتم العثور على المشروع المطلوب.'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={project.title}
        description={`الموقع: ${project.city} ${project.district ? '• ' + project.district : ''}`}
        action={
          <div className="flex flex-wrap gap-2">
            <Badge variant="brand">{projectStatusLabels[project.status] || project.status}</Badge>
            {editableProjectStatuses.includes(project.status) && (
              <Link
                to={projectEditPath(project.id)}
                className="inline-flex items-center rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
              >
                تعديل المشروع
              </Link>
            )}
            {project.status === 'draft' && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setPublishError('');
                  setConfirmingPublish(true);
                }}
              >
                نشر المشروع وتلقي العروض
              </Button>
            )}
            {['draft', 'open_for_proposals', 'under_review'].includes(project.status)
              && !(project.project_packages || []).some((pkg) => (
                pkg.assigned_contractor_id
                || pkg.assigned_proposal_id
                || ['assigned', 'in_progress', 'pending_handover', 'completed', 'closed'].includes(pkg.status)
              )) && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    setCancelError('');
                    setConfirmingCancellation(true);
                  }}
                >
                  إلغاء المشروع
                </Button>
              )}
          </div>
        }
      />

      {confirmingPublish && (
        <ConfirmDialog
          title="نشر المشروع"
          message="هل تريد نشر المشروع؟ بعد النشر لن تتمكن من تعديل نوع البناء والمساحة وعدد الأدوار والميزانية."
          confirmLabel="تأكيد النشر"
          busy={publishing}
          error={publishError}
          onConfirm={publishProject}
          onCancel={closePublishConfirmation}
        />
      )}
      {confirmingCancellation && (
        <ConfirmDialog
          title="إلغاء المشروع"
          message="سيُلغى المشروع وحزم العمل غير المسندة، مع الاحتفاظ بالعروض وسجلاتها. لا يمكن التراجع عن هذا الإجراء."
          confirmLabel="تأكيد الإلغاء"
          confirmVariant="danger"
          busy={cancelling}
          error={cancelError}
          onConfirm={cancelProject}
          onCancel={() => { if (!cancelling) setConfirmingCancellation(false); }}
        />
      )}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="text-xs text-gray-500 font-medium">مساحة الأرض</div>
          <div className="text-xl font-bold text-gray-900 mt-1">
            {formatArea(project.land_area_sqm)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-gray-500 font-medium">عدد الأدوار</div>
          <div className="text-xl font-bold text-gray-900 mt-1">{project.floors_count}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-gray-500 font-medium">نوع البناء</div>
          <div className="text-base font-bold text-gray-900 mt-1 capitalize">
            {project.construction_type?.replace('_', ' ')}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-gray-500 font-medium">الميزانية التقديرية</div>
          <div className="text-xl font-bold text-brand-600 mt-1">
            {formatCurrency(project.estimated_budget)}
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">الوصف والاشتراطات الهندسية</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-gray-700 leading-relaxed">{project.description}</p>
        </CardContent>
      </Card>

      <WorkPackages projectId={project.id} projectStatus={project.status} />
    </div>
  );
}
