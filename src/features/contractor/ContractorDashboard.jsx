import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../../components/common/PageHeader';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/common/EmptyState';
import { Spinner } from '../../components/ui/Spinner';
import { proposalService } from '../../services/api/proposalService';
import { ROUTES } from '../../constants/routes';
import { Search, FileText, CheckCircle2, Clock } from 'lucide-react';
import { formatCurrency } from '../../utils/formatters';
import { parseSupabaseError } from '../../utils/errors';
import { getProposalStatusUi } from './proposalStatus';

function ContractorOverview() {
  const [proposals, setProposals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const requestSequence = useRef(0);

  const loadData = async () => {
    const sequence = ++requestSequence.current;
    setLoading(true);
    setLoadError('');
    try {
      const nextProposals = await proposalService.getMyProposals();
      if (sequence === requestSequence.current) setProposals(nextProposals);
    } catch (err) {
      console.error('Failed to load contractor dashboard proposals', err);
      if (sequence === requestSequence.current) setLoadError(parseSupabaseError(err));
    } finally {
      if (sequence === requestSequence.current) setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  return (
    <div dir="rtl" className="space-y-6 text-right">
      <PageHeader
        title="لوحة تحكم المقاول"
        description="استكشف حزم العمل المطروحة في السوق، تابع عروض الأسعار، وأدر تنفيذ المشروعات المتعاقد عليها."
        action={
          <Link to={ROUTES.CONTRACTOR_DISCOVERY}>
            <Button variant="primary">
              <Search className="me-2 h-4 w-4" />
              تصفح المشاريع المفتوحة
            </Button>
          </Link>
        }
      />

      {loadError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-foundation-danger bg-foundation-danger-tint p-3 text-sm text-foundation-danger">
          <span>{loadError}</span>
          <Button size="sm" variant="outline" onClick={loadData}>إعادة المحاولة</Button>
        </div>
      )}

      {!loading && !loadError && (
        <>
      {/* Stats Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-medium text-foundation-secondary">العروض المقدمة</div>
              <div className="mt-1 text-2xl font-bold text-foundation-text">{proposals.length}</div>
            </div>
            <div className="rounded-lg bg-foundation-active-tint p-3 text-foundation-primary">
              <FileText className="w-6 h-6" />
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-medium text-foundation-secondary">عروض قيد المراجعة</div>
              <div className="mt-1 text-2xl font-bold text-foundation-text">
                {proposals.filter((p) => p.status === 'submitted').length}
              </div>
            </div>
            <div className="rounded-lg bg-foundation-review-tint p-3 text-foundation-review-text">
              <Clock className="w-6 h-6" />
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-medium text-foundation-secondary">عروض مقبولة (قيد التنفيذ)</div>
              <div className="mt-1 text-2xl font-bold text-foundation-text">
                {proposals.filter((p) => p.status === 'accepted').length}
              </div>
            </div>
            <div className="rounded-lg bg-foundation-success-tint p-3 text-foundation-success-text">
              <CheckCircle2 className="w-6 h-6" />
            </div>
          </div>
        </Card>
      </div>

      {/* Proposals List */}
      <Card>
        <CardHeader className="flex justify-between items-center">
          <CardTitle>أحدث العروض المقدمة</CardTitle>
          {proposals.length > 0 && (
            <Link to={ROUTES.CONTRACTOR_PROPOSALS}>
              <Button variant="outline" size="sm">إدارة عروضي</Button>
            </Link>
          )}
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex justify-center py-8">
              <Spinner />
            </div>
          ) : proposals.length === 0 ? (
            <EmptyState
              title="لم تقدم أي عروض بعد"
              description="تصفح حزم العمل المتاحة وقدم عروضك الهندسية المنظمة لأصحاب الأراضي."
              action={
                <Link to={ROUTES.CONTRACTOR_DISCOVERY}>
                  <Button variant="primary" size="sm">
                    استكشاف الفرص المتاحة
                  </Button>
                </Link>
              }
            />
          ) : (
            <div className="divide-y divide-foundation-border">
              {proposals.slice(0, 5).map((prop) => {
                const status = getProposalStatusUi(prop.status);
                return (
                  <div key={prop.id} className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center">
                    <div>
                      <h4 className="text-sm font-semibold text-foundation-text">
                        {prop.package?.title || 'حزمة عمل'}
                      </h4>
                      <p className="mt-0.5 text-xs text-foundation-secondary">
                        القيمة: {formatCurrency(prop.total_price)} • المدة المقترحة:{' '}
                        {prop.proposed_duration_days} يوم
                      </p>
                    </div>
                    <Badge variant={status.variant}>{status.label}</Badge>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
        </>
      )}
    </div>
  );
}

export function ContractorDashboard() {
  return <ContractorOverview />;
}
