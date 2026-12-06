import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Spinner } from '../../components/ui/Spinner';
import { useAuth } from '../../hooks/useAuth';
import { useNotification } from '../../context/NotificationContext';
import { projectService } from '../../services/api/projectService';
import { parseSupabaseError } from '../../utils/errors';
import { ROUTES } from '../../constants/routes';
import { ProjectForm } from './ProjectForm';
import { projectPath } from './landownerPaths';
import { editableProjectStatuses, fieldsLockedAfterPublish } from './projectEditRules';

function getFormValues(project) {
  return {
    title: project.title,
    description: project.description,
    construction_type: project.construction_type,
    city: project.city,
    district: project.district || '',
    land_area_sqm: project.land_area_sqm,
    floors_count: project.floors_count,
    estimated_budget: project.estimated_budget || '',
    expected_start_date: project.expected_start_date || '',
    expected_completion_date: project.expected_completion_date || '',
  };
}

export function EditProjectPage() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { showNotification } = useNotification();
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    async function loadProject() {
      setLoading(true);
      setError('');

      try {
        setProject(await projectService.getProjectById(projectId));
      } catch (err) {
        setError(parseSupabaseError(err));
      } finally {
        setLoading(false);
      }
    }

    loadProject();
  }, [projectId, reload]);

  const updateProject = async (formData) => {
    await projectService.updateProject(projectId, formData);
    showNotification('تم حفظ التعديلات.', 'success');
    navigate(projectPath(projectId));
  };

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

  const isOwner = project.owner_id === profile?.id;

  if (!isOwner || !editableProjectStatuses.includes(project.status)) {
    return (
      <div dir="rtl" role="alert" className="space-y-4 rounded-lg bg-white p-6 text-center">
        <p className="text-slate-900">
          {isOwner ? 'لا يمكن تعديل المشروع في حالته الحالية.' : 'غير مسموح لك بتعديل هذا المشروع.'}
        </p>
        <Link to={ROUTES.LANDOWNER_DASHBOARD} className="inline-block text-blue-900 underline">
          الرجوع للوحة التحكم
        </Link>
      </div>
    );
  }

  return (
    <div dir="rtl" className="mx-auto max-w-4xl space-y-6 text-right">
      <div>
        <p className="text-xs text-slate-600">مساحة المالك</p>
        <h1 className="mt-2 text-3xl font-bold text-slate-900">تعديل المشروع</h1>
      </div>
      <ProjectForm
        defaultValues={getFormValues(project)}
        submitLabel="حفظ التعديلات"
        lockedFields={project.status === 'draft' ? [] : fieldsLockedAfterPublish}
        onSave={updateProject}
        onCancel={() => navigate(projectPath(projectId))}
      />
    </div>
  );
}
