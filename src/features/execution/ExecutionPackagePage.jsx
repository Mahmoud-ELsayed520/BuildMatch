import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, ChevronRight, ShieldAlert } from 'lucide-react';
import { PageHeader } from '../../components/common/PageHeader';
import { EmptyState } from '../../components/common/EmptyState';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Spinner } from '../../components/ui/Spinner';
import { ROUTES } from '../../constants/routes';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { packageService } from '../../services/api/packageService';
import { executionService } from '../../services/api/executionService';
import { BUCKETS, storageService } from '../../services/storage/storageService';
import { parseSupabaseError } from '../../utils/errors';
import {
  HANDOVER_VIEW,
  MILESTONE_ACTIONS,
  canAddProgressUpdate,
  canCreateChangeRequest,
  getAllowedMilestoneActions,
  getHandoverView,
  getPackageStatusLabel,
  getPackageStatusVariant,
} from './executionStatus';
import { PackageMilestoneList } from './PackageMilestoneList';
import { ReworkNotesModal } from './ReworkNotesModal';
import { ProgressUpdateModal } from './ProgressUpdateModal';
import { HandoverPanel } from './HandoverPanel';
import { ChangeRequestModal } from './ChangeRequestModal';
import { ChangeRequestsPanel } from './ChangeRequestsPanel';

const MILESTONE_REWORK_ACTION = MILESTONE_ACTIONS.REQUEST_REWORK;

// .single() يرجّع PGRST116 لما الصف غير موجود أو الـ RLS يمنع قراءته (الحالتين متشابهتين).
const UNAVAILABLE_CODES = ['PGRST116', '42501'];

function formatMoney(value) {
  return value == null ? 'غير محدد' : `${Number(value).toLocaleString('ar-EG')} ج.م`;
}

function formatDays(value) {
  return value == null ? 'غير محددة' : `${Number(value).toLocaleString('ar-EG')} يوم`;
}

// اسم الملف في الـ Storage: حروف لاتينية وأرقام فقط، والتفرد من الـ timestamp والترتيب.
function safeFileName(name) {
  return String(name || 'photo').replace(/[^A-Za-z0-9._-]/g, '_');
}

async function fetchPackageAndMilestones(packageId) {
  const [packageData, milestoneData] = await Promise.all([
    packageService.getPackageById(packageId),
    executionService.getMilestones(packageId),
  ]);
  return { packageData, milestoneData: milestoneData || [] };
}

function DetailRow({ label, children }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 text-sm">
      <dt className="text-gray-500 shrink-0">{label}</dt>
      <dd className="text-gray-900 text-start">{children}</dd>
    </div>
  );
}

export function ExecutionPackagePage() {
  const { packageId } = useParams();
  const { user, role } = useAuth();
  const { showNotification } = useNotification();
  const [pkg, setPkg] = useState(null);
  const [milestones, setMilestones] = useState([]);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [busyMilestoneId, setBusyMilestoneId] = useState(null);
  const [reworkTarget, setReworkTarget] = useState(null);
  const [progressTarget, setProgressTarget] = useState(null);
  const [submittingProgress, setSubmittingProgress] = useState(false);
  const [submittingHandover, setSubmittingHandover] = useState(false);
  const busyRef = useRef(false);
  const [changeRequests, setChangeRequests] = useState([]);
  const [crLoading, setCrLoading] = useState(true);
  const [crError, setCrError] = useState('');
  const [crReloadKey, setCrReloadKey] = useState(0);
  const [crModalOpen, setCrModalOpen] = useState(false);
  const [submittingCr, setSubmittingCr] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadPackage() {
      setLoading(true);
      setPkg(null);
      setMilestones([]);
      setUnavailable(false);
      setErrorMessage('');
      try {
        const { packageData, milestoneData } = await fetchPackageAndMilestones(packageId);
        if (cancelled) return;
        if (packageData) {
          setPkg(packageData);
          setMilestones(milestoneData);
        } else {
          setUnavailable(true);
        }
      } catch (err) {
        if (cancelled) return;
        if (UNAVAILABLE_CODES.includes(err?.code)) setUnavailable(true);
        else setErrorMessage(parseSupabaseError(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadPackage();
    return () => {
      cancelled = true;
    };
  }, [packageId, reloadKey]);

  // BM-022: تحميل طلبات التغيير باستدعاء مستقل، وفشله لا يوقع الصفحة.
  useEffect(() => {
    let cancelled = false;

    async function loadChangeRequests() {
      setCrLoading(true);
      setCrError('');
      try {
        const data = await executionService.getChangeRequests(packageId);
        if (!cancelled) setChangeRequests(data || []);
      } catch (err) {
        if (!cancelled) setCrError(parseSupabaseError(err));
      } finally {
        if (!cancelled) setCrLoading(false);
      }
    }

    loadChangeRequests();
    return () => {
      cancelled = true;
    };
  }, [packageId, reloadKey, crReloadKey]);

  const handleRetry = useCallback(() => setReloadKey((k) => k + 1), []);

  // إعادة تحميل هادئة بعد نجاح العملية (من غير ما الصفحة ترجع لحالة التحميل).
  const refreshPackage = useCallback(async () => {
    const { packageData, milestoneData } = await fetchPackageAndMilestones(packageId);
    setPkg(packageData);
    setMilestones(milestoneData);
  }, [packageId]);

  const runMilestoneAction = useCallback(
    async (milestone, action, notes = null) => {
      if (busyRef.current) return false;
      busyRef.current = true;
      setBusyMilestoneId(milestone.id);
      try {
        await executionService.updateMilestoneStatus(milestone.id, action.targetStatus, notes);
        showNotification(action.successMessage, 'success');
        try {
          await refreshPackage();
        } catch (refreshErr) {
          showNotification(parseSupabaseError(refreshErr), 'error');
        }
        return true;
      } catch (err) {
        showNotification(parseSupabaseError(err), 'error');
        return false;
      } finally {
        busyRef.current = false;
        setBusyMilestoneId(null);
      }
    },
    [refreshPackage, showNotification]
  );

  const handleAction = useCallback(
    (milestone, action) => {
      if (action.requiresNotes) {
        setReworkTarget(milestone);
        return;
      }
      runMilestoneAction(milestone, action);
    },
    [runMilestoneAction]
  );

  const handleReworkSubmit = useCallback(
    async (notes) => {
      if (!reworkTarget) return;
      const ok = await runMilestoneAction(reworkTarget, MILESTONE_REWORK_ACTION, notes);
      if (ok) setReworkTarget(null);
    },
    [reworkTarget, runMilestoneAction]
  );

  // BM-021: رفع الصور أولًا ثم حفظ المسارات (مش الروابط) مع التحديث.
  // contractor_id بيتحدد من الجلسة جوه submitProgressUpdate.
  const handleProgressSubmit = useCallback(
    async ({ notes, percentage, files }) => {
      if (!progressTarget || busyRef.current) return;
      busyRef.current = true;
      setSubmittingProgress(true);
      const stamp = Date.now();
      const paths = [];
      try {
        for (let i = 0; i < files.length; i += 1) {
          const path = `${packageId}/${progressTarget.id}/${stamp}-${i}-${safeFileName(files[i].name)}`;
          await storageService.uploadFile(BUCKETS.PROGRESS_PHOTOS, path, files[i]);
          paths.push(path);
        }
        await executionService.submitProgressUpdate(progressTarget.id, {
          notes,
          percentage,
          photos: paths,
        });
        showNotification('تم حفظ تحديث التقدم.', 'success');
        setProgressTarget(null);
        try {
          await refreshPackage();
        } catch (refreshErr) {
          showNotification(parseSupabaseError(refreshErr), 'error');
        }
      } catch (err) {
        const extra =
          paths.length > 0 ? ' تم رفع بعض الصور لكن لم يتم حفظ التحديث، حاول مرة أخرى.' : '';
        showNotification(`${parseSupabaseError(err)}${extra}`, 'error');
      } finally {
        busyRef.current = false;
        setSubmittingProgress(false);
      }
    },
    [packageId, progressTarget, refreshPackage, showNotification]
  );

  // BM-023: طلب الاستلام (مقاول) واعتماد الاكتمال (مالك) عبر الـ RPCs المعتمدة.
  const handleHandoverConfirm = useCallback(
    async (view) => {
      if (busyRef.current) return false;
      busyRef.current = true;
      setSubmittingHandover(true);
      try {
        if (view === HANDOVER_VIEW.CAN_APPROVE) {
          await executionService.approveCompletion(packageId);
          showNotification('تم اعتماد اكتمال الحزمة.', 'success');
        } else {
          await executionService.requestHandover(packageId);
          showNotification('تم إرسال طلب الاستلام إلى المالك.', 'success');
        }
        try {
          await refreshPackage();
        } catch (refreshErr) {
          showNotification(parseSupabaseError(refreshErr), 'error');
        }
        return true;
      } catch (err) {
        showNotification(parseSupabaseError(err), 'error');
        return false;
      } finally {
        busyRef.current = false;
        setSubmittingHandover(false);
      }
    },
    [packageId, refreshPackage, showNotification]
  );

  // BM-022: requested_by بيتحدد من الجلسة جوه submitChangeRequest، والحالة submitted.
  const handleChangeRequestSubmit = useCallback(
    async (values) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setSubmittingCr(true);
      try {
        await executionService.submitChangeRequest(packageId, values);
        showNotification('تم إرسال طلب التغيير، بانتظار قرار المالك.', 'success');
        setCrModalOpen(false);
        setCrReloadKey((k) => k + 1);
      } catch (err) {
        showNotification(parseSupabaseError(err), 'error');
      } finally {
        busyRef.current = false;
        setSubmittingCr(false);
      }
    },
    [packageId, showNotification],
  );

  const backLink = (
    <Link
      to={ROUTES.EXECUTION_DASHBOARD}
      className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 rounded"
    >
      <ChevronRight className="w-4 h-4" />
      العودة إلى قائمة الحزم
    </Link>
  );

  if (loading) {
    return (
      <div className="space-y-6">
        {backLink}
        <div className="flex justify-center py-12">
          <Spinner size="lg" />
        </div>
      </div>
    );
  }

  if (errorMessage) {
    return (
      <div className="space-y-6">
        {backLink}
        <div role="alert" className="flex flex-col items-center text-center py-8 gap-3">
          <AlertCircle className="w-8 h-8 text-red-500" />
          <p className="text-sm text-red-700">{errorMessage}</p>
          <Button variant="outline" onClick={handleRetry}>
            إعادة المحاولة
          </Button>
        </div>
      </div>
    );
  }

  if (unavailable || !pkg) {
    return (
      <div className="space-y-6">
        {backLink}
        <EmptyState
          icon={ShieldAlert}
          title="هذه الحزمة غير متاحة أو ليس لديك صلاحية الوصول إليها."
          description="تأكد من أنك طرف في هذه الحزمة (المالك أو المقاول المسند) أو راجع قائمة الحزم."
        />
      </div>
    );
  }

  const project = pkg.projects;
  const contractor = pkg.assigned_contractor;

  const getActions = (milestone) =>
    getAllowedMilestoneActions({
      milestone,
      milestones,
      packageStatus: pkg.status,
      userId: user?.id,
      role,
      assignedContractorId: pkg.assigned_contractor_id,
      ownerId: project?.owner_id,
    });

  const canAddUpdate = (milestone) =>
    canAddProgressUpdate({
      milestone,
      packageStatus: pkg.status,
      userId: user?.id,
      assignedContractorId: pkg.assigned_contractor_id,
    });

  const handoverView = getHandoverView({
    packageStatus: pkg.status,
    milestones,
    userId: user?.id,
    assignedContractorId: pkg.assigned_contractor_id,
    ownerId: project?.owner_id,
  });

  const canCreateCr = canCreateChangeRequest({
    packageStatus: pkg.status,
    userId: user?.id,
    assignedContractorId: pkg.assigned_contractor_id,
    ownerId: project?.owner_id,
  });

  return (
    <div className="space-y-6">
      {backLink}

      <PageHeader
        title={pkg.title}
        description="تفاصيل حزمة العمل ومراحل التنفيذ."
        action={
          <Badge variant={getPackageStatusVariant(pkg.status)}>
            {getPackageStatusLabel(pkg.status)}
          </Badge>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">بيانات الحزمة</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="divide-y divide-gray-100">
            <DetailRow label="الميزانية التقديرية">{formatMoney(pkg.estimated_budget)}</DetailRow>
            <DetailRow label="المدة المستهدفة">{formatDays(pkg.target_duration_days)}</DetailRow>
            {pkg.scope_of_work && <DetailRow label="نطاق العمل">{pkg.scope_of_work}</DetailRow>}
          </dl>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">المشروع</CardTitle>
          </CardHeader>
          <CardContent>
            {project ? (
              <dl className="divide-y divide-gray-100">
                <DetailRow label="العنوان">{project.title}</DetailRow>
                <DetailRow label="المدينة">{project.city || 'غير محددة'}</DetailRow>
                {project.district && <DetailRow label="الحي">{project.district}</DetailRow>}
              </dl>
            ) : (
              <p className="text-sm text-gray-500">بيانات المشروع غير متاحة.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">المقاول المسند</CardTitle>
          </CardHeader>
          <CardContent>
            {contractor ? (
              <dl className="divide-y divide-gray-100">
                <DetailRow label="الاسم التجاري">{contractor.business_name}</DetailRow>
                <DetailRow label="سنوات الخبرة">
                  {Number(contractor.years_of_experience ?? 0).toLocaleString('ar-EG')}
                </DetailRow>
              </dl>
            ) : (
              <p className="text-sm text-gray-500">لم يتم تعيين مقاول بعد.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">مراحل التنفيذ</CardTitle>
        </CardHeader>
        <CardContent>
          <PackageMilestoneList
            milestones={milestones}
            getActions={getActions}
            busyMilestoneId={busyMilestoneId}
            actionsDisabled={submittingProgress || submittingHandover}
            onAction={handleAction}
            canAddUpdate={canAddUpdate}
            onAddUpdate={setProgressTarget}
          />
        </CardContent>
      </Card>

      {handoverView && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">الاستلام واكتمال الحزمة</CardTitle>
          </CardHeader>
          <CardContent>
            <HandoverPanel
              view={handoverView}
              onConfirm={handleHandoverConfirm}
              submitting={submittingHandover}
            />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">طلبات التغيير</CardTitle>
        </CardHeader>
        <CardContent>
          <ChangeRequestsPanel
            requests={changeRequests}
            loading={crLoading}
            errorMessage={crError}
            onRetry={() => setCrReloadKey((k) => k + 1)}
            canCreate={canCreateCr}
            onCreate={() => setCrModalOpen(true)}
          />
        </CardContent>
      </Card>

      <ReworkNotesModal
        key={reworkTarget?.id || 'closed'}
        isOpen={reworkTarget != null}
        onClose={() => setReworkTarget(null)}
        onSubmit={handleReworkSubmit}
        submitting={reworkTarget != null && busyMilestoneId === reworkTarget.id}
      />

      <ProgressUpdateModal
        key={progressTarget ? `progress-${progressTarget.id}` : 'progress-closed'}
        isOpen={progressTarget != null}
        onClose={() => setProgressTarget(null)}
        onSubmit={handleProgressSubmit}
        submitting={submittingProgress}
      />

      <ChangeRequestModal
        key={crModalOpen ? 'cr-open' : 'cr-closed'}
        isOpen={crModalOpen}
        onClose={() => setCrModalOpen(false)}
        onSubmit={handleChangeRequestSubmit}
        submitting={submittingCr}
      />

    </div>
  );
}
