import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ScrollText, UserCheck } from 'lucide-react';
import { PageHeader } from '../../components/common/PageHeader';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Spinner } from '../../components/ui/Spinner';
import { ROUTES } from '../../constants/routes';
import { adminService } from '../../services/api/adminService';
import { parseSupabaseError } from '../../utils/errors';
import { AuditLogsPanel } from './AuditLogsPanel';

const PENDING_PREVIEW_LIMIT = 5;

const loadStats = () => adminService.getPlatformStats();
const loadPending = () => adminService.getPendingVerifications();
const loadAuditLogs = () => adminService.getAuditLogs();

function useLoad(loader) {
  const [state, setState] = useState({ data: null, loading: true, error: '' });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      setState((prev) => ({ ...prev, loading: true, error: '' }));
      try {
        const data = await loader();
        if (!cancelled) setState({ data, loading: false, error: '' });
      } catch (err) {
        if (!cancelled) setState({ data: null, loading: false, error: parseSupabaseError(err) });
      }
    }
    run();
    return () => {
      cancelled = true;
    };
  }, [loader, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);
  return { ...state, reload };
}

function formatNumber(value) {
  return Number(value ?? 0).toLocaleString('ar-EG');
}

function StatCard({ label, value, valueClassName = 'text-gray-900' }) {
  return (
    <Card>
      <div className="text-xs text-gray-500 font-medium">{label}</div>
      <div className={`text-2xl font-bold mt-1 ${valueClassName}`}>{value}</div>
    </Card>
  );
}

function ErrorBlock({ message, onRetry }) {
  return (
    <div role="alert" className="flex flex-col items-center text-center py-4 gap-3">
      <AlertCircle className="w-6 h-6 text-red-500" />
      <p className="text-sm text-red-700">{message}</p>
      <Button variant="outline" onClick={onRetry}>
        إعادة المحاولة
      </Button>
    </div>
  );
}

export function AdminDashboard() {
  const stats = useLoad(loadStats);
  const pending = useLoad(loadPending);
  const audit = useLoad(loadAuditLogs);

  const pendingList = Array.isArray(pending.data) ? pending.data : [];
  const preview = pendingList.slice(0, PENDING_PREVIEW_LIMIT);

  const statValue = (key) => {
    if (stats.loading || stats.error || !stats.data) return '—';
    return formatNumber(stats.data[key]);
  };
  const pendingValue = pending.loading || pending.error ? '—' : formatNumber(pendingList.length);

  let statsNotice = null;
  if (stats.loading) {
    statsNotice = (
      <div className="flex justify-center py-2">
        <Spinner size="sm" />
      </div>
    );
  } else if (stats.error) {
    statsNotice = <ErrorBlock message={stats.error} onRetry={stats.reload} />;
  }

  let pendingContent;
  if (pending.loading) {
    pendingContent = (
      <div className="flex justify-center py-8">
        <Spinner />
      </div>
    );
  } else if (pending.error) {
    pendingContent = <ErrorBlock message={pending.error} onRetry={pending.reload} />;
  } else if (pendingList.length === 0) {
    pendingContent = (
      <div className="text-center py-8 text-sm text-gray-500">لا توجد طلبات توثيق معلقة حالياً.</div>
    );
  } else {
    pendingContent = (
      <>
        <ul className="divide-y divide-gray-100">
          {preview.map((item) => (
            <li key={item.id} className="py-4">
              <h4 className="text-sm font-semibold text-gray-900">{item.business_name}</h4>
              <p className="text-xs text-gray-500 mt-0.5">
                المالك/المهندس: {item.profiles?.full_name || 'غير معروف'} • هاتف:{' '}
                {item.profiles?.phone || '—'}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <Badge variant="warning">قيد المراجعة</Badge>
                <span className="text-xs text-gray-400">
                  {formatNumber(item.verification_documents?.length || 0)} مستند مرفق
                </span>
              </div>
            </li>
          ))}
        </ul>
        {pendingList.length > PENDING_PREVIEW_LIMIT && (
          <p className="mt-3 text-xs text-gray-500">
            {`عرض أحدث ${formatNumber(PENDING_PREVIEW_LIMIT)} من ${formatNumber(pendingList.length)} طلبات`}
          </p>
        )}
      </>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="لوحة الإدارة والرقابة الهندسية"
        description="نظرة عامة على نشاط المنصة وطلبات توثيق المقاولين."
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="إجمالي المقاولين المسجلين" value={statValue('totalContractors')} />
        <StatCard label="إجمالي المشاريع السكنية" value={statValue('totalProjects')} />
        <StatCard label="إجمالي حزم العمل" value={statValue('totalPackages')} />
        <StatCard
          label="طلبات توثيق قيد المراجعة"
          value={pendingValue}
          valueClassName="text-amber-600"
        />
      </div>
      {statsNotice}

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <UserCheck className="w-5 h-5 text-purple-600" />
            طلبات توثيق المقاولين الجديدة
          </CardTitle>
        </CardHeader>
        <CardContent>
          {pendingContent}
          <div className="mt-4">
            <Link
              to={ROUTES.ADMIN_VERIFICATIONS}
              className="text-sm font-medium text-brand-700 hover:underline"
            >
              مراجعة الطلبات
            </Link>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <ScrollText className="w-5 h-5 text-purple-600" />
            سجلات التدقيق (قراءة فقط)
          </CardTitle>
        </CardHeader>
        <CardContent>
          <AuditLogsPanel
            logs={audit.data}
            loading={audit.loading}
            errorMessage={audit.error}
            onRetry={audit.reload}
          />
        </CardContent>
      </Card>
    </div>
  );
}