import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ChevronRight } from 'lucide-react';
import { PageHeader } from '../../components/common/PageHeader';
import { EmptyState } from '../../components/common/EmptyState';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Spinner } from '../../components/ui/Spinner';
import { ROUTES } from '../../constants/routes';
import { useNotification } from '../../context/NotificationContext';
import { adminService } from '../../services/api/adminService';
import { parseSupabaseError } from '../../utils/errors';
import { VerificationDocumentsList } from './VerificationDocumentsList';
import { VerificationDecisionModal } from './VerificationDecisionModal';

export function VerificationReviewPage() {
  const { showNotification } = useNotification();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [target, setTarget] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const busyRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setErrorMessage('');
      try {
        const data = await adminService.getPendingVerifications();
        if (!cancelled) setItems(data || []);
      } catch (err) {
        if (!cancelled) setErrorMessage(parseSupabaseError(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const handleRetry = useCallback(() => setReloadKey((k) => k + 1), []);

  const handleDecision = useCallback(
    async (notes) => {
      if (!target || busyRef.current) return;
      busyRef.current = true;
      setSubmitting(true);
      try {
        await adminService.verifyContractor(target.contractor.id, target.decision, notes);
        showNotification(
          target.decision === 'approved' ? 'تم اعتماد المقاول.' : 'تم رفض طلب التوثيق.',
          'success',
        );
        setTarget(null);
        try {
          const data = await adminService.getPendingVerifications();
          setItems(data || []);
        } catch (refreshErr) {
          showNotification(parseSupabaseError(refreshErr), 'error');
        }
      } catch (err) {
        showNotification(parseSupabaseError(err), 'error');
      } finally {
        busyRef.current = false;
        setSubmitting(false);
      }
    },
    [target, showNotification],
  );

  const backLink = (
    <Link
      to={ROUTES.ADMIN_DASHBOARD}
      className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 rounded"
    >
      <ChevronRight className="w-4 h-4" />
      العودة إلى لوحة الإدارة
    </Link>
  );

  let content;
  if (loading) {
    content = (
      <div className="flex justify-center py-12">
        <Spinner size="lg" />
      </div>
    );
  } else if (errorMessage) {
    content = (
      <div role="alert" className="flex flex-col items-center text-center py-8 gap-3">
        <AlertCircle className="w-8 h-8 text-red-500" />
        <p className="text-sm text-red-700">{errorMessage}</p>
        <Button variant="outline" onClick={handleRetry}>
          إعادة المحاولة
        </Button>
      </div>
    );
  } else if (items.length === 0) {
    content = (
      <EmptyState
        title="لا توجد طلبات توثيق معلقة حالياً."
        description="ستظهر هنا طلبات المقاولين الجديدة للمراجعة."
      />
    );
  } else {
    content = (
      <div className="space-y-4">
        {items.map((item) => {
          const specializations = Array.isArray(item.specializations) ? item.specializations : [];
          return (
            <Card key={item.id}>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <CardTitle className="text-base">{item.business_name}</CardTitle>
                  <Badge variant="warning">قيد المراجعة</Badge>
                </div>
              </CardHeader>
              <CardContent>
                <dl className="space-y-1 text-sm text-gray-700">
                  <div>
                    <dt className="inline font-medium">الاسم: </dt>
                    <dd className="inline">{item.profiles?.full_name || 'غير معروف'}</dd>
                  </div>
                  <div>
                    <dt className="inline font-medium">الهاتف: </dt>
                    <dd className="inline">{item.profiles?.phone || '—'}</dd>
                  </div>
                  <div>
                    <dt className="inline font-medium">المدينة: </dt>
                    <dd className="inline">{item.profiles?.city || '—'}</dd>
                  </div>
                  <div>
                    <dt className="inline font-medium">سنوات الخبرة: </dt>
                    <dd className="inline">
                      {Number(item.years_of_experience ?? 0).toLocaleString('ar-EG')}
                    </dd>
                  </div>
                  {specializations.length > 0 && (
                    <div>
                      <dt className="inline font-medium">التخصصات: </dt>
                      <dd className="inline">{specializations.join('، ')}</dd>
                    </div>
                  )}
                  {item.bio && (
                    <div>
                      <dt className="inline font-medium">نبذة: </dt>
                      <dd className="inline">{item.bio}</dd>
                    </div>
                  )}
                </dl>

                <p className="mt-4 mb-2 text-xs font-semibold text-gray-700">مستندات التوثيق</p>
                <VerificationDocumentsList documents={item.verification_documents} />

                <div className="mt-4 flex flex-wrap gap-2">
                  <Button
                    disabled={submitting}
                    onClick={() => setTarget({ contractor: item, decision: 'approved' })}
                  >
                    اعتماد وتوثيق
                  </Button>
                  <Button
                    variant="danger"
                    disabled={submitting}
                    onClick={() => setTarget({ contractor: item, decision: 'rejected' })}
                  >
                    رفض الطلب
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {backLink}
      <PageHeader
        title="مراجعة طلبات توثيق المقاولين"
        description="راجع بيانات المقاول ومستنداته، ثم اعتمد الطلب أو ارفضه مع ذكر السبب."
      />
      {content}

      <VerificationDecisionModal
        key={target ? `${target.contractor.id}-${target.decision}` : 'closed'}
        isOpen={target != null}
        decision={target?.decision}
        businessName={target?.contractor.business_name}
        onClose={() => setTarget(null)}
        onSubmit={handleDecision}
        submitting={submitting}
      />
    </div>
  );
}