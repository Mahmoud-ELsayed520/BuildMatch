import React, { useCallback, useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { PageHeader } from '../../components/common/PageHeader';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Spinner } from '../../components/ui/Spinner';
import { EmptyState } from '../../components/common/EmptyState';
import { projectService } from '../../services/api/projectService';
import { packageService } from '../../services/api/packageService';
import { formatCurrency, formatArea } from '../../utils/formatters';
import { parseSupabaseError } from '../../utils/errors';
import { packageSchema } from '../../validations/projectSchemas';
import { Modal } from '../../components/ui/Modal';
import { Input } from '../../components/ui/Input';
import { useNotification } from '../../context/NotificationContext';
import { Plus, Layers, CheckCircle } from 'lucide-react';
import { projectStatusLabels } from './statusLabels';

const emptyPackage = {
  title: '', category: '', description: '', scope_of_work: '',
  estimated_budget: '', target_duration_days: '',
};

const packageCategories = [
  ['excavation_foundation', 'الحفر والأساسات'], ['concrete_skeleton', 'الهيكل الخرساني'],
  ['masonry', 'أعمال المباني'], ['plumbing_sanitary', 'السباكة والأعمال الصحية'],
  ['electrical', 'الأعمال الكهربائية'], ['hvac', 'التكييف والتهوية'], ['insulation', 'العزل'],
  ['plaster_gypsum', 'المحارة والجبس'], ['flooring_tiling', 'الأرضيات والبلاط'],
  ['painting', 'الدهانات'], ['carpentry_aluminum', 'النجارة والألوميتال'],
  ['facades', 'الواجهات'], ['turnkey', 'تسليم مفتاح'],
];

function packageValidationMessage(issue) {
  if (issue.path[0] === 'category') return 'يرجى اختيار تصنيف للحزمة.';
  if (issue.code === 'invalid_type' || issue.code === 'too_small' || issue.code === 'invalid_enum_value') {
    const limits = { title: 'يجب ألا يقل العنوان عن 5 أحرف.', description: 'يجب ألا يقل الوصف عن 10 أحرف.', scope_of_work: 'يجب ألا يقل نطاق العمل عن 15 حرفًا.' };
    return limits[issue.path[0]] || 'يرجى التحقق من قيمة هذا الحقل.';
  }
  if (issue.path[0] === 'estimated_budget') return 'يجب أن تكون الميزانية رقمًا موجبًا.';
  if (issue.path[0] === 'target_duration_days') return 'يجب أن تكون المدة عددًا صحيحًا موجبًا من الأيام.';
  return issue.message || 'يرجى التحقق من قيمة هذا الحقل.';
}

export function ProjectDetailPage() {
  const { projectId } = useParams();
  const [project, setProject] = useState(null);
  const [packages, setPackages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isPackageModalOpen, setPackageModalOpen] = useState(false);
  const [packageForm, setPackageForm] = useState(emptyPackage);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submissionError, setSubmissionError] = useState('');
  const [savingPackage, setSavingPackage] = useState(false);
  const { showNotification } = useNotification();
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState('');

  const publishProject = async () => {
    if (!window.confirm('هل تريد نشر المشروع؟ لن تتمكن من تعديل بياناته من هنا بعد النشر.')) return;
    setPublishing(true);
    setPublishError('');

    try {
      const published = await projectService.publishProject(project.id);
      setProject((current) => ({ ...current, status: published.status }));
      showNotification('تم نشر المشروع بنجاح.', 'success');
    } catch (err) {
      setPublishError(parseSupabaseError(err));
    } finally {
      setPublishing(false);
    }
  };

  const closePackageModal = useCallback(() => {
    if (savingPackage) return;
    setPackageModalOpen(false);
    setFieldErrors({});
    setSubmissionError('');
  }, [savingPackage]);

  const submitPackage = async (event) => {
    event.preventDefault();
    if (savingPackage) return;
    setFieldErrors({});
    setSubmissionError('');
    const candidate = {
      ...packageForm,
      estimated_budget: packageForm.estimated_budget.trim() === '' ? undefined : packageForm.estimated_budget,
      target_duration_days: packageForm.target_duration_days.trim() === '' ? undefined : packageForm.target_duration_days,
    };
    const parsed = packageSchema.safeParse(candidate);
    if (!parsed.success) {
      setFieldErrors(parsed.error.issues.reduce((errors, issue) => {
        const field = issue.path[0];
        if (field) errors[field] = packageValidationMessage(issue);
        return errors;
      }, {}));
      return;
    }
    const packageData = {
      ...parsed.data,
      estimated_budget: parsed.data.estimated_budget ?? null,
      target_duration_days: parsed.data.target_duration_days ?? null,
    };
    setSavingPackage(true);
    try {
      const createdPackage = await packageService.createPackage(project.id, packageData);
      let refreshed = true;
      try {
        const updatedPackages = await packageService.getPackagesByProject(project.id);
        setPackages(updatedPackages || []);
      } catch (refreshError) {
        refreshed = false;
        setPackages((current) => [...current, { ...createdPackage, proposals: [], assigned_contractor: null }]);
        if (import.meta.env.DEV) console.error('Package created but package list refresh failed', { code: refreshError?.code, status: refreshError?.status });
      }
      setPackageForm(emptyPackage);
      setPackageModalOpen(false);
      showNotification(refreshed ? 'تمت إضافة حزمة العمل بنجاح.' : 'تمت إضافة الحزمة، تعذر تحديث القائمة من الخادم.', refreshed ? 'success' : 'info');
    } catch (err) {
      if (import.meta.env.DEV) console.error('Failed to create work package', { code: err?.code, status: err?.status });
      setSubmissionError(parseSupabaseError(err));
    } finally {
      setSavingPackage(false);
    }
  };

  useEffect(() => {
    async function fetchProjectData() {
      try {
        setLoading(true);
        const [projData, pkgsData] = await Promise.all([
          projectService.getProjectById(projectId),
          packageService.getPackagesByProject(projectId),
        ]);
        setProject(projData);
        setPackages(pkgsData || []);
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
          <div className="flex gap-2">
            <Badge variant="brand">{projectStatusLabels[project.status] || project.status}</Badge>
            {project.status === 'draft' && (
              <>
                <Link
                  to={`/landowner/projects/${project.id}/edit`}
                  className="inline-flex items-center rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                >
                  تعديل المشروع
                </Link>
                <Button variant="primary" size="sm" loading={publishing} onClick={publishProject}>
                  نشر المشروع وتلقي العروض
                </Button>
              </>
            )}
          </div>
        }
      />

      {publishError && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {publishError}
        </p>
      )}

      {/* Project Overview Details */}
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

      {/* Project Description */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">الوصف والاشتراطات الهندسية</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-gray-700 leading-relaxed">{project.description}</p>
        </CardContent>
      </Card>

      {/* Work Packages Section */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base flex items-center gap-2">
            <Layers className="w-5 h-5 text-brand-600" />
            حزم العمل التابعة للمشروع ({packages.length})
          </CardTitle>
          <Button variant="outline" size="sm" onClick={() => { setPackageForm(emptyPackage); setFieldErrors({}); setSubmissionError(''); setPackageModalOpen(true); }}>
            <Plus className="w-4 h-4 ml-1" />
            إضافة حزمة عمل جديدة
          </Button>
        </CardHeader>
        <CardContent>
          {packages.length === 0 ? (
            <EmptyState
              title="لم تقم بإضافة أي حزم عمل بعد"
              description="قسم مشروعك إلى حزم منفصلة (عظم، سباكة، تشطيبات) لتتمكن من مقارنة وترسية العروض."
            />
          ) : (
            <div className="space-y-4">
              {packages.map((pkg) => (
                <div
                  key={pkg.id}
                  className="p-4 border border-gray-200 rounded-xl hover:border-brand-300 transition-colors bg-white flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h4 className="text-base font-bold text-gray-900">{pkg.title}</h4>
                      <Badge variant={pkg.status === 'assigned' ? 'success' : 'default'}>
                        {pkg.status}
                      </Badge>
                    </div>
                    <p className="text-xs text-gray-600 line-clamp-1">{pkg.description}</p>
                    <div className="text-xs text-gray-400 flex gap-4 pt-1">
                      <span>الميزانية: {formatCurrency(pkg.estimated_budget)}</span>
                      <span>المدة: {pkg.target_duration_days || '—'} يوم</span>
                      {pkg.assigned_contractor && (
                        <span className="text-emerald-700 font-semibold flex items-center gap-1">
                          <CheckCircle className="w-3.5 h-3.5" />
                          المقاول المسند: {pkg.assigned_contractor.business_name}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end md:self-center">
                    <Link to={`/landowner/packages/${pkg.id}`}>
                      <Button variant="primary" size="sm">
                        مقارنة العروض ({pkg.proposals?.[0]?.count || 0})
                      </Button>
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      <Modal isOpen={isPackageModalOpen} onClose={closePackageModal} title="إضافة حزمة عمل جديدة" className="max-w-2xl" closeDisabled={savingPackage}>
        <form onSubmit={submitPackage} className="space-y-4" dir="rtl" noValidate>
          <Input name="title" label="عنوان الحزمة" placeholder="مثال: تنفيذ أعمال الأساسات" value={packageForm.title} error={fieldErrors.title} disabled={savingPackage} onChange={(e) => setPackageForm({ ...packageForm, title: e.target.value })} />
          <div>
            <label htmlFor="package-category" className="mb-1 block text-sm font-medium text-gray-700">التصنيف</label>
            <select id="package-category" name="category" value={packageForm.category} disabled={savingPackage} aria-invalid={Boolean(fieldErrors.category)} aria-describedby={fieldErrors.category ? 'package-category-error' : undefined} onChange={(e) => setPackageForm({ ...packageForm, category: e.target.value })} className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 ${fieldErrors.category ? 'border-red-400' : 'border-gray-300'}`}>
              <option value="">اختر تصنيف الحزمة</option>
              {packageCategories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            {fieldErrors.category && <p id="package-category-error" className="mt-1 text-xs font-medium text-red-600" role="alert">{fieldErrors.category}</p>}
          </div>
          <div>
            <label htmlFor="package-description" className="mb-1 block text-sm font-medium text-gray-700">وصف الحزمة</label>
            <textarea id="package-description" name="description" rows="3" value={packageForm.description} disabled={savingPackage} aria-invalid={Boolean(fieldErrors.description)} onChange={(e) => setPackageForm({ ...packageForm, description: e.target.value })} className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 ${fieldErrors.description ? 'border-red-400' : 'border-gray-300'}`} placeholder="اكتب وصفًا مختصرًا للأعمال المطلوبة" />
            {fieldErrors.description && <p className="mt-1 text-xs font-medium text-red-600" role="alert">{fieldErrors.description}</p>}
          </div>
          <div>
            <label htmlFor="package-scope" className="mb-1 block text-sm font-medium text-gray-700">نطاق العمل بالتفصيل</label>
            <textarea id="package-scope" name="scope_of_work" rows="4" value={packageForm.scope_of_work} disabled={savingPackage} aria-invalid={Boolean(fieldErrors.scope_of_work)} onChange={(e) => setPackageForm({ ...packageForm, scope_of_work: e.target.value })} className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 ${fieldErrors.scope_of_work ? 'border-red-400' : 'border-gray-300'}`} placeholder="اذكر الأعمال والمواد والتفاصيل المشمولة" />
            {fieldErrors.scope_of_work && <p className="mt-1 text-xs font-medium text-red-600" role="alert">{fieldErrors.scope_of_work}</p>}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input name="estimated_budget" type="number" min="0.01" step="0.01" label="الميزانية التقديرية (جنيه مصري)" placeholder="اختياري" value={packageForm.estimated_budget} error={fieldErrors.estimated_budget} disabled={savingPackage} onChange={(e) => setPackageForm({ ...packageForm, estimated_budget: e.target.value })} />
            <Input name="target_duration_days" type="number" min="1" step="1" label="المدة المستهدفة (يوم)" placeholder="اختياري" value={packageForm.target_duration_days} error={fieldErrors.target_duration_days} disabled={savingPackage} onChange={(e) => setPackageForm({ ...packageForm, target_duration_days: e.target.value })} />
          </div>
          {submissionError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{submissionError}</p>}
          <div className="flex flex-col-reverse gap-2 border-t border-gray-100 pt-4 sm:flex-row sm:justify-start">
            <Button type="submit" loading={savingPackage} disabled={savingPackage}>{savingPackage ? 'جارٍ الحفظ...' : 'إضافة الحزمة'}</Button>
            <Button type="button" variant="outline" disabled={savingPackage} onClick={closePackageModal}>إلغاء</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
