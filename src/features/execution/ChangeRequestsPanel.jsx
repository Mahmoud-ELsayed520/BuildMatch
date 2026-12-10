import React from 'react';
import { AlertCircle } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Spinner } from '../../components/ui/Spinner';
import { getChangeRequestStatusLabel, getChangeRequestStatusVariant } from './executionStatus';

function formatCost(value) {
  return `${Number(value ?? 0).toLocaleString('ar-EG')} ج.م`;
}

function formatDays(value) {
  return `${Number(value ?? 0).toLocaleString('ar-EG')} يوم`;
}

function ChangeRequestItem({ request }) {
  return (
    <li className="rounded-lg border border-gray-200 p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold text-gray-900">{request.title}</p>
        <Badge variant={getChangeRequestStatusVariant(request.status)}>
          {getChangeRequestStatusLabel(request.status)}
        </Badge>
      </div>

      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
        <span>مقدم الطلب: {request.requester?.full_name || 'غير معروف'}</span>
        {request.created_at && <span>{new Date(request.created_at).toLocaleDateString('ar-EG')}</span>}
      </div>

      <dl className="mt-3 space-y-1 text-sm text-gray-700">
        <div>
          <dt className="inline font-medium">السبب: </dt>
          <dd className="inline">{request.reason}</dd>
        </div>
        <div>
          <dt className="inline font-medium">وصف التغيير: </dt>
          <dd className="inline">{request.scope_change_description}</dd>
        </div>
        <div>
          <dt className="inline font-medium">الأثر المالي: </dt>
          <dd className="inline">{formatCost(request.cost_impact)}</dd>
        </div>
        <div>
          <dt className="inline font-medium">الأثر الزمني: </dt>
          <dd className="inline">{formatDays(request.time_impact_days)}</dd>
        </div>
      </dl>

      {request.decision_notes && (
        <p className="mt-2 rounded-md bg-gray-50 p-2 text-xs text-gray-700">
          ملاحظات القرار: {request.decision_notes}
        </p>
      )}
    </li>
  );
}

export function ChangeRequestsPanel({
  requests,
  loading = false,
  errorMessage = '',
  onRetry = () => {},
  canCreate = false,
  onCreate = () => {},
}) {
  const list = Array.isArray(requests) ? requests : [];

  let content;
  if (loading) {
    content = (
      <div className="flex justify-center py-6">
        <Spinner />
      </div>
    );
  } else if (errorMessage) {
    content = (
      <div role="alert" className="flex flex-col items-center text-center py-4 gap-3">
        <AlertCircle className="w-6 h-6 text-red-500" />
        <p className="text-sm text-red-700">{errorMessage}</p>
        <Button variant="outline" onClick={onRetry}>
          إعادة المحاولة
        </Button>
      </div>
    );
  } else if (list.length === 0) {
    content = <p className="text-sm text-gray-500">لا توجد طلبات تغيير لهذه الحزمة.</p>;
  } else {
    content = (
      <ul className="space-y-3">
        {list.map((request) => (
          <ChangeRequestItem key={request.id} request={request} />
        ))}
      </ul>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-gray-500">
        لا يُطبَّق أي تغيير على الميزانية أو المدة إلا بعد قرار المالك.
      </p>
      {canCreate && (
        <div>
          <Button onClick={onCreate}>طلب تغيير جديد</Button>
        </div>
      )}
      {content}
    </div>
  );
}