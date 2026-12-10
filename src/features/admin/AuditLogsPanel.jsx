import React from 'react';
import { AlertCircle } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Spinner } from '../../components/ui/Spinner';

const ACTION_LABELS = {
  SELECT_CONTRACTOR_PROPOSAL: 'ترسية حزمة على مقاول',
  APPROVE_PACKAGE_COMPLETION: 'اعتماد اكتمال حزمة',
  ADMIN_VERIFY_CONTRACTOR: 'قرار توثيق مقاول',
};

const ENTITY_LABELS = {
  project_packages: 'حزمة عمل',
  contractor_profiles: 'ملف مقاول',
  projects: 'مشروع',
  proposals: 'عرض',
};

const ROLE_LABELS = { landowner: 'مالك', contractor: 'مقاول', admin: 'أدمن' };

function formatDetails(details) {
  if (details == null) return '';
  if (typeof details === 'object' && Object.keys(details).length === 0) return '';
  try {
    return JSON.stringify(details, null, 2);
  } catch {
    return '';
  }
}

function AuditLogItem({ log }) {
  const detailsText = formatDetails(log.details);
  const actorName = log.actor?.full_name || 'غير معروف';
  const actorRole = ROLE_LABELS[log.actor?.role];

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-sm font-semibold text-gray-900">
          {ACTION_LABELS[log.action] || log.action}
        </p>
        {log.created_at && (
          <span className="text-xs text-gray-500">
            {new Date(log.created_at).toLocaleString('ar-EG')}
          </span>
        )}
      </div>
      <p className="mt-0.5 text-xs text-gray-500">
        المنفّذ: {actorName}
        {actorRole && ` (${actorRole})`} • الكيان: {ENTITY_LABELS[log.entity_type] || log.entity_type}
      </p>
      {detailsText && (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs font-medium text-brand-700">
            عرض التفاصيل
          </summary>
          <pre dir="ltr" className="mt-1 overflow-x-auto rounded-md bg-gray-50 p-2 text-xs text-gray-700">
            {detailsText}
          </pre>
        </details>
      )}
    </li>
  );
}

export function AuditLogsPanel({ logs, loading = false, errorMessage = '', onRetry = () => {} }) {
  const list = Array.isArray(logs) ? logs : [];

  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <Spinner />
      </div>
    );
  }
  if (errorMessage) {
    return (
      <div role="alert" className="flex flex-col items-center text-center py-4 gap-3">
        <AlertCircle className="w-6 h-6 text-red-500" />
        <p className="text-sm text-red-700">{errorMessage}</p>
        <Button variant="outline" onClick={onRetry}>
          إعادة المحاولة
        </Button>
      </div>
    );
  }
  if (list.length === 0) {
    return <p className="py-8 text-center text-sm text-gray-500">لا توجد سجلات تدقيق حالياً.</p>;
  }
  return (
    <ul className="divide-y divide-gray-100">
      {list.map((log) => (
        <AuditLogItem key={log.id} log={log} />
      ))}
    </ul>
  );
}