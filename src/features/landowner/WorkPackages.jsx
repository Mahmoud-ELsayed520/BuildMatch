import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle, Layers, Plus } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Spinner } from '../../components/ui/Spinner';
import { EmptyState } from '../../components/common/EmptyState';
import { useNotification } from '../../context/NotificationContext';
import { packageService } from '../../services/api/packageService';
import { formatCurrency } from '../../utils/formatters';
import { parseSupabaseError } from '../../utils/errors';
import { ConfirmDialog } from './ConfirmDialog';
import { PackageFormModal } from './PackageFormModal';
import { packagePath } from './landownerPaths';
import { packageCategoryLabels } from './packageFormSchema';
import { packageStatusLabels } from './statusLabels';

export function WorkPackages({ projectId, projectStatus = 'draft' }) {
  const { showNotification } = useNotification();
  const [packages, setPackages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [modal, setModal] = useState(null);
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [publishingId, setPublishingId] = useState(null);
  const [publishError, setPublishError] = useState('');

  const loadPackages = useCallback(async () => {
    setLoading(true);
    setLoadError('');

    try {
      setPackages((await packageService.getPackagesByProject(projectId)) || []);
    } catch (err) {
      setLoadError(parseSupabaseError(err));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadPackages();
  }, [loadPackages, projectStatus]);

  const savePackage = async (formData) => {
    const editing = modal.pkg;

    if (editing) {
      const saved = await packageService.updatePackage(editing.id, formData);
      setPackages((current) => current.map((item) => (item.id === saved.id ? { ...item, ...saved } : item)));
      showNotification('تم حفظ تعديلات الحزمة.', 'success');
    } else {
      const saved = await packageService.createPackage(projectId, formData);
      setPackages((current) => [...current, { ...saved, proposals: [{ count: 0 }], assigned_contractor: null }]);
      showNotification('تمت إضافة حزمة العمل بنجاح.', 'success');
    }

    setModal(null);
  };

  const openPublishConfirmation = (pkg) => {
    setPublishError('');
    setConfirmTarget(pkg);
  };

  const closePublishConfirmation = () => {
    if (!publishingId) setConfirmTarget(null);
  };

  const publishPackage = async () => {
    if (publishingId) return;
    const pkg = confirmTarget;

    setPublishingId(pkg.id);
    setPublishError('');

    try {
      const published = await packageService.publishPackage(pkg.id);
      setPackages((current) => current.map((item) => (item.id === pkg.id ? { ...item, status: published.status } : item)));
      setConfirmTarget(null);
      showNotification('تم نشر الحزمة بنجاح.', 'success');
    } catch (err) {
      setPublishError(parseSupabaseError(err));
    } finally {
      setPublishingId(null);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2 text-base">
          <Layers className="h-5 w-5 text-brand-600" />
          حزم العمل التابعة للمشروع ({packages.length})
        </CardTitle>
        <Button
          variant="outline"
          size="sm"
          disabled={Boolean(publishingId) || projectStatus !== 'draft'}
          onClick={() => setModal({ pkg: null })}
          title={projectStatus !== 'draft' ? 'يمكن إضافة حزم العمل للمشروع المسودة فقط.' : undefined}
        >
          <Plus className="ml-1 h-4 w-4" />
          إضافة حزمة عمل جديدة
        </Button>
      </CardHeader>
      <CardContent>
        {loading && (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        )}

        {!loading && loadError && (
          <div role="alert" className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-4 text-center text-sm text-red-700">
            <p>{loadError}</p>
            <Button variant="outline" size="sm" onClick={loadPackages}>
              إعادة المحاولة
            </Button>
          </div>
        )}

        {!loading && !loadError && packages.length === 0 && (
          <EmptyState
            title="لم تقم بإضافة أي حزم عمل بعد"
            description="قسم مشروعك إلى حزم منفصلة (عظم، سباكة، تشطيبات) لتتمكن من مقارنة وترسية العروض."
          />
        )}

        {!loading && !loadError && packages.length > 0 && (
          <div className="space-y-4">
            {packages.map((pkg) => (
              <div
                key={pkg.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-gray-200 bg-white p-4 md:flex-row md:items-center"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-base font-bold text-gray-900">{pkg.title}</h4>
                    <Badge variant={pkg.status === 'assigned' ? 'success' : 'default'}>
                      {packageStatusLabels[pkg.status] || pkg.status}
                    </Badge>
                    {packageCategoryLabels[pkg.category] && (
                      <span className="text-xs text-gray-500">{packageCategoryLabels[pkg.category]}</span>
                    )}
                  </div>
                  <p className="line-clamp-1 text-xs text-gray-600">{pkg.description}</p>
                  <div className="flex flex-wrap gap-4 pt-1 text-xs text-gray-400">
                    <span>الميزانية: {formatCurrency(pkg.estimated_budget)}</span>
                    <span>المدة: {pkg.target_duration_days || '—'} يوم</span>
                    {pkg.assigned_contractor && (
                      <span className="flex items-center gap-1 font-semibold text-emerald-700">
                        <CheckCircle className="h-3.5 w-3.5" />
                        المقاول المسند: {pkg.assigned_contractor.business_name}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end md:self-center">
                  {projectStatus === 'cancelled' || pkg.status === 'cancelled' ? (
                    <span className="text-sm font-medium text-foundation-pending">الحزمة غير متاحة</span>
                  ) : pkg.status === 'draft' && projectStatus === 'draft' ? (
                    <>
                      <Button variant="outline" size="sm" disabled={Boolean(publishingId)} onClick={() => setModal({ pkg })}>
                        تعديل
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => openPublishConfirmation(pkg)}
                      >
                        نشر الحزمة
                      </Button>
                    </>
                  ) : (
                    <Link to={packagePath(pkg.id)}>
                      <Button size="sm">مقارنة العروض ({pkg.proposals?.[0]?.count || 0})</Button>
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      {confirmTarget && (
        <ConfirmDialog
          title="نشر حزمة العمل"
          message={`هل تريد نشر حزمة "${confirmTarget.title}"؟ لن تتمكن من تعديلها بعد النشر.`}
          confirmLabel="تأكيد النشر"
          busy={Boolean(publishingId)}
          error={publishError}
          onConfirm={publishPackage}
          onCancel={closePublishConfirmation}
        />
      )}

      {modal && <PackageFormModal pkg={modal.pkg} onClose={() => setModal(null)} onSave={savePackage} />}
    </Card>
  );
}
