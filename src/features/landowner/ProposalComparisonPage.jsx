import React, { useCallback, useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { PageHeader } from '../../components/common/PageHeader';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Spinner } from '../../components/ui/Spinner';
import { EmptyState } from '../../components/common/EmptyState';
import { packageService } from '../../services/api/packageService';
import { proposalService } from '../../services/api/proposalService';
import { formatCurrency } from '../../utils/formatters';
import { parseSupabaseError } from '../../utils/errors';
import { ProposalComparisonTable } from './ProposalComparisonTable';
import { packageStatusLabels } from './statusLabels';

export function ProposalComparisonPage() {
  const { packageId } = useParams();
  const navigate = useNavigate();
  const [pkg, setPkg] = useState(null);
  const [proposals, setProposals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [awardingId, setAwardingId] = useState(null);
  const [error, setError] = useState(null);
  const [sortBy, setSortBy] = useState('price');

  const loadComparisonData = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const [pkgData, propsData] = await Promise.all([
        packageService.getPackageById(packageId),
        proposalService.getProposalsForPackage(packageId),
      ]);
      setPkg(pkgData);
      setProposals(propsData || []);
    } catch (err) {
      setError(parseSupabaseError(err));
    } finally {
      setLoading(false);
    }
  }, [packageId]);

  useEffect(() => {
    loadComparisonData();
  }, [loadComparisonData]);

  const handleSelectProposal = async (proposalId) => {
    const confirmed = window.confirm(
      'تنبيه: الترسية عملية نهائية وستغلق التنافس لهذه الحزمة وترفض بقية العروض تلقائياً. هل أنت متأكد من الاستمرار؟'
    );
    if (!confirmed) return;

    try {
      setAwardingId(proposalId);
      await proposalService.selectContractorProposal(packageId, proposalId);
      alert('تمت الترسية واعتماد المقاول بنجاح!');
      navigate(`/execution/packages/${packageId}`);
    } catch (err) {
      alert('فشلت عملية الترسية: ' + parseSupabaseError(err));
    } finally {
      setAwardingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="lg" />
      </div>
    );
  }

  if (error || !pkg) {
    return (
      <div role="alert" className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-6 text-center text-red-700">
        <p>{error || 'لم يتم العثور على الحزمة المطلوبة.'}</p>
        <Button variant="outline" size="sm" onClick={loadComparisonData}>
          إعادة المحاولة
        </Button>
      </div>
    );
  }

  const isAssigned = ['assigned', 'in_progress', 'completed'].includes(pkg.status);
  const sortedProposals = [...proposals].sort((a, b) => (
    sortBy === 'duration'
      ? a.proposed_duration_days - b.proposed_duration_days
      : a.total_price - b.total_price
  ));

  return (
    <div className="space-y-6" dir="rtl">
      <PageHeader
        title={`مقارنة العروض: ${pkg.title}`}
        description={`المشروع: ${pkg.projects?.title || '—'} • الميزانية المقدرة: ${formatCurrency(pkg.estimated_budget)}`}
        action={
          <Badge variant={isAssigned ? 'success' : 'brand'}>
            {packageStatusLabels[pkg.status] || pkg.status}
          </Badge>
        }
      />

      {proposals.length === 0 ? (
        <EmptyState
          title="لم يتم تقديم أي عروض حتى الآن"
          description="لم يتقدم أي مقاول موثق بعرض سعر على هذه الحزمة بعد. تأكد من نشر المشروع وحالة الحزمة المفتوحة."
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600">عدد العروض: {proposals.length}</p>
            <label className="flex items-center gap-2 text-sm text-slate-600">
              ترتيب العروض حسب
              <select
                value={sortBy}
                onChange={(event) => setSortBy(event.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="price">الأقل سعرًا</option>
                <option value="duration">الأقصر مدة</option>
              </select>
            </label>
          </div>
          <ProposalComparisonTable
            proposals={sortedProposals}
            canSelect={!isAssigned && awardingId === null}
            awardingId={awardingId}
            onSelect={handleSelectProposal}
          />
        </>
      )}
    </div>
  );
}
