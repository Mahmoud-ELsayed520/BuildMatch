import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useNotification } from '../../context/NotificationContext';
import { projectService } from '../../services/api/projectService';
import { ROUTES } from '../../constants/routes';
import { ProjectForm } from './ProjectForm';
import { projectPath } from './landownerPaths';

const emptyProject = {
  title: '',
  description: '',
  construction_type: 'concrete_skeleton',
  city: 'Cairo',
  district: '',
  land_area_sqm: '',
  floors_count: 1,
  estimated_budget: '',
  expected_start_date: '',
  expected_completion_date: '',
};

export function CreateProjectPage() {
  const navigate = useNavigate();
  const { showNotification } = useNotification();

  const createProject = async (formData) => {
    const project = await projectService.createProject(formData);
    showNotification('تم حفظ المشروع كمسودة.', 'success');
    navigate(projectPath(project.id));
  };

  return (
    <div dir="rtl" className="mx-auto max-w-4xl space-y-6 text-right">
      <div>
        <p className="text-xs text-slate-600">مساحة المالك</p>
        <h1 className="mt-2 text-3xl font-bold text-slate-900">إنشاء مشروع جديد</h1>
        <p className="mt-2 text-sm text-slate-600">
          المشروع يتحفظ كمسودة، وبعدها تضيف حزم العمل وتنشره من صفحة المشروع.
        </p>
      </div>
      <ProjectForm
        defaultValues={emptyProject}
        submitLabel="حفظ مسودة"
        onSave={createProject}
        onCancel={() => navigate(ROUTES.LANDOWNER_DASHBOARD)}
      />
    </div>
  );
}
