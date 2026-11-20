import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, ChevronRight, ShieldAlert } from 'lucide-react';
import { PageHeader } from '../../components/common/PageHeader';
import { EmptyState } from '../../components/common/EmptyState';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Spinner } from '../../components/ui/Spinner';
import { ROUTES } from '../../constants/routes';
import { packageService } from '../../services/api/packageService';
import { parseSupabaseError } from '../../utils/errors';
import { getPackageStatusLabel, getPackageStatusVariant } from './executionStatus';
import { PackageMilestoneList } from './PackageMilestoneList';

// .single() يرجّع PGRST116 لما الصف غير موجود أو الـ RLS يمنع قراءته (الحالتين متشابهتين).
const UNAVAILABLE_CODES = ['PGRST116', '42501'];

function formatMoney(value) {
  return value == null ? 'غير محدد' : `${Number(value).toLocaleString('ar-EG')} ج.م`;
}

function formatDays(value) {
  return value == null ? 'غير محددة' : `${Number(value).toLocaleString('ar-EG')} يوم`;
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
  const [pkg, setPkg] = useState(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function loadPackage() {
      setLoading(true);
      setPkg(null);
      setUnavailable(false);
      setErrorMessage('');
      try {
        const data = await packageService.getPackageById(packageId);
        if (cancelled) return;
        if (data) setPkg(data);
        else setUnavailable(true);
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

  const handleRetry = useCallback(() => setReloadKey((k) => k + 1), []);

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

  return (
    <div className="space-y-6">
      {backLink}

      <PageHeader
        title={pkg.title}
        description="تفاصيل حزمة العمل ومراحل التنفيذ (عرض فقط)."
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
            {pkg.scope_of_work && (
              <DetailRow label="نطاق العمل">{pkg.scope_of_work}</DetailRow>
            )}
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
          <PackageMilestoneList milestones={pkg.milestones} />
        </CardContent>
      </Card>
    </div>
  );
}