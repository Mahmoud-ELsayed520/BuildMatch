import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader } from '../../components/common/PageHeader';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Spinner } from '../../components/ui/Spinner';
import { EmptyState } from '../../components/common/EmptyState';
import { packageService } from '../../services/api/packageService';
import { proposalService } from '../../services/api/proposalService';
import { formatCurrency } from '../../utils/formatters';
import { parseSupabaseError } from '../../utils/errors';
import { ChangeRequests } from './ChangeRequests';
import { ConfirmSelectionModal } from './ConfirmSelectionModal';
import { ProposalComparisonTable } from './ProposalComparisonTable';
import { executionPath } from './landownerPaths';
import { packageStatusLabels } from './statusLabels';

const selectionErrors = [
  ['not currently open', 'هذه الحزمة لم تعد مفتوحة للاختيار.'],
  ['only submitted proposals', 'هذا العرض لم يعد متاحًا للاختيار.'],
  ['does not exist', 'هذا العرض غير موجود لهذه الحزمة.'],
  ['unverified or rejected contractor', 'لا يمكن الترسية على مقاول غير موثق.'],
];

function getSelectionError(err) {
  const message = String(err?.message || '').toLowerCase();
  const known = selectionErrors.find(([text]) => message.includes(text));
  return known ? known[1] : parseSupabaseError(err);
}

export function ProposalComparisonPage() {
  const { packageId } = useParams();
  const [pkg, setPkg] = useState(null);
  const [proposals, setProposals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [awarding, setAwarding] = useState(false);
  const [selectionError, setSelectionError] = useState('');
  const [awardedName, setAwardedName] = useState('');
  const [refreshFailed, setRefreshFailed] = useState(false);
  const submittingRef = useRef(false);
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

  const openConfirmation = (proposal) => {
    setSelectionError('');
    setConfirmTarget(proposal);
  };

  const closeConfirmation = () => {
    if (!awarding) setConfirmTarget(null);
  };

  const refreshData = async () => {
    const [pkgData, propsData] = await Promise.all([
      packageService.getPackageById(packageId),
      proposalService.getProposalsForPackage(packageId),
    ]);
    setPkg(pkgData);
    setProposals(propsData || []);
  };

  const confirmSelection = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setAwarding(true);
    setSelectionError('');

    try {
      await proposalService.selectContractorProposal(packageId, confirmTarget.id);
    } catch (err) {
      setSelectionError(getSelectionError(err));
      submittingRef.current = false;
      setAwarding(false);
      return;
    }

    setAwardedName(confirmTarget.contractor?.business_name || 'المقاول');
    setConfirmTarget(null);

    try {
      await refreshData();
      setRefreshFailed(false);
    } catch {
      setRefreshFailed(true);
    }

    submittingRef.current = false;
    setAwarding(false);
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

      {awardedName && (
        <div role="status" className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          <p className="font-bold">تمت الترسية بنجاح على {awardedName}.</p>
          {refreshFailed && <p>تعذر تحديث القائمة، أعد تحميل الصفحة لرؤية الحالة الجديدة.</p>}
          <Link to={executionPath(packageId)} className="inline-block font-medium text-blue-900 underline">
            فتح مساحة التنفيذ
          </Link>
        </div>
      )}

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
            canSelect={!isAssigned && !awarding && !awardedName}
            onSelect={openConfirmation}
          />
        </>
      )}

      {isAssigned && <ChangeRequests packageId={packageId} onDecided={refreshData} />}

      {confirmTarget && (
        <ConfirmSelectionModal
          proposal={confirmTarget}
          busy={awarding}
          error={selectionError}
          onConfirm={confirmSelection}
          onCancel={closeConfirmation}
        />
      )}
    </div>
  );
}
