import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Spinner } from '../../components/ui/Spinner';
import { EmptyState } from '../../components/common/EmptyState';
import { executionService } from '../../services/api/executionService';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { parseSupabaseError } from '../../utils/errors';
import { ChangeDecisionModal } from './ChangeDecisionModal';
import { changeRequestStatusLabels } from './statusLabels';

const decisionErrors = [
  ['already decided', 'تم اتخاذ قرار في هذا الطلب مسبقًا.'],
  ['unauthorized', 'ليس لديك صلاحية اتخاذ قرار في هذا الطلب.'],
  ['not found', 'طلب التغيير غير موجود.'],
];

function getDecisionError(err) {
  const message = String(err?.message || '').toLowerCase();
  const known = decisionErrors.find(([text]) => message.includes(text));
  return known ? known[1] : parseSupabaseError(err);
}

export function ChangeRequests({ packageId, onDecided }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [pending, setPending] = useState(null);
  const [deciding, setDeciding] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  const [result, setResult] = useState('');
  const submittingRef = useRef(false);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setLoadError('');

    try {
      setRequests((await executionService.getChangeRequests(packageId)) || []);
    } catch (err) {
      setLoadError(parseSupabaseError(err));
    } finally {
      setLoading(false);
    }
  }, [packageId]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const openDecision = (request, decision) => {
    setDecisionError('');
    setPending({ request, decision });
  };

  const closeDecision = () => {
    if (!deciding) setPending(null);
  };

  const confirmDecision = async (notes) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setDeciding(true);
    setDecisionError('');

    try {
      await executionService.decideChangeRequest(pending.request.id, pending.decision, notes);
    } catch (err) {
      setDecisionError(getDecisionError(err));
      submittingRef.current = false;
      setDeciding(false);
      return;
    }

    setResult(pending.decision === 'approved' ? 'تمت الموافقة على طلب التغيير.' : 'تم رفض طلب التغيير.');
    setPending(null);

    try {
      setRequests((await executionService.getChangeRequests(packageId)) || []);
      await onDecided?.();
    } catch {
      setResult((current) => `${current} تعذر تحديث البيانات، أعد تحميل الصفحة.`);
    }

    submittingRef.current = false;
    setDeciding(false);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">طلبات التغيير ({requests.length})</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {result && (
          <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            {result}
          </p>
        )}

        {loading && (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        )}

        {!loading && loadError && (
          <div role="alert" className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-4 text-center text-sm text-red-700">
            <p>{loadError}</p>
            <Button variant="outline" size="sm" onClick={loadRequests}>
              إعادة المحاولة
            </Button>
          </div>
        )}

        {!loading && !loadError && requests.length === 0 && (
          <EmptyState title="لا توجد طلبات تغيير" description="لم يقدم المقاول أي طلب تغيير على هذه الحزمة." />
        )}

        {!loading && !loadError && requests.map((request) => (
          <div key={request.id} className="space-y-3 rounded-xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-base font-bold text-slate-900">{request.title}</h4>
              <Badge variant={request.status === 'approved' ? 'success' : 'default'}>
                {changeRequestStatusLabels[request.status] || request.status}
              </Badge>
            </div>
            <p className="text-xs text-slate-600">
              {request.requester?.full_name || 'المقاول'} • {formatDate(request.created_at)}
            </p>
            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-xs text-slate-600">السبب</dt>
                <dd className="text-slate-900">{request.reason}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-600">وصف التغيير في النطاق</dt>
                <dd className="text-slate-900">{request.scope_change_description}</dd>
              </div>
              <div className="flex flex-wrap gap-6">
                <div>
                  <dt className="text-xs text-slate-600">أثر التكلفة</dt>
                  <dd className="font-bold text-slate-900">{formatCurrency(request.cost_impact)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-600">أثر المدة</dt>
                  <dd className="font-bold text-slate-900">{request.time_impact_days} يوم</dd>
                </div>
              </div>
              {request.decision_notes && (
                <div>
                  <dt className="text-xs text-slate-600">ملاحظات القرار</dt>
                  <dd className="text-slate-900">{request.decision_notes}</dd>
                </div>
              )}
            </dl>
            {request.status === 'submitted' && (
              <div className="flex gap-2 border-t border-slate-200 pt-3">
                <Button size="sm" disabled={deciding} onClick={() => openDecision(request, 'approved')}>
                  موافقة
                </Button>
                <Button size="sm" variant="outline" disabled={deciding} onClick={() => openDecision(request, 'rejected')}>
                  رفض
                </Button>
              </div>
            )}
          </div>
        ))}
      </CardContent>

      {pending && (
        <ChangeDecisionModal
          request={pending.request}
          decision={pending.decision}
          busy={deciding}
          error={decisionError}
          onConfirm={confirmDecision}
          onCancel={closeDecision}
        />
      )}
    </Card>
  );
}
