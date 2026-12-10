import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Clock, Eye, Pencil, Trash2, Wallet } from 'lucide-react';
import { PageHeader } from '../../components/common/PageHeader';
import { EmptyState } from '../../components/common/EmptyState';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { Spinner } from '../../components/ui/Spinner';
import { ROUTES } from '../../constants/routes';
import { useNotification } from '../../context/NotificationContext';
import { proposalService } from '../../services/api/proposalService';
import { parseSupabaseError } from '../../utils/errors';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { EditProposalModal } from './EditProposalModal';
import { ProposalDetailsModal } from './ProposalDetailsModal';
import {
  canEditProposal,
  canWithdrawProposal,
  getProposalActionError,
  getProposalStatusUi,
  isStatusConflictError,
  PROPOSAL_STATUS_NOTES,
  PROPOSAL_STATUS_UI,
} from './proposalStatus';

const selectClass = 'px-3 py-2 text-sm border border-gray-300 rounded-lg shadow-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-500';

/** BM-018: my proposals - view, edit (while draft/submitted) and withdraw. */
export function ContractorProposalsPage() {
  const { showNotification } = useNotification();
  const [proposals, setProposals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [viewing, setViewing] = useState(null);
  const [editing, setEditing] = useState(null);
  const [withdrawTarget, setWithdrawTarget] = useState(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      setProposals((await proposalService.getMyProposals()) || []);
    } catch (err) {
      setLoadError(parseSupabaseError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const visible = useMemo(
    () => (statusFilter === 'all' ? proposals : proposals.filter((proposal) => proposal.status === statusFilter)),
    [proposals, statusFilter]
  );

  // The update/RPC result has no package join, so merge it into the row already on screen.
  const mergeProposal = (updated) =>
    setProposals((current) => current.map((proposal) => (proposal.id === updated.id ? { ...proposal, ...updated } : proposal)));

  const confirmWithdraw = async () => {
    if (!withdrawTarget || withdrawing) return;
    setWithdrawing(true);
    setWithdrawError('');
    try {
      const result = await proposalService.withdrawProposal(withdrawTarget.id);
      mergeProposal(result || { id: withdrawTarget.id, status: 'withdrawn' });
      showNotification('تم سحب العرض', 'success');
      setWithdrawTarget(null);
    } catch (err) {
      setWithdrawError(getProposalActionError(err));
      if (isStatusConflictError(err)) loadData();
    } finally {
      setWithdrawing(false);
    }
  };

  const closeWithdraw = () => {
    if (withdrawing) return;
    setWithdrawTarget(null);
    setWithdrawError('');
  };

  return (
    <div className="space-y-6">
      <PageHeader title="عروضي المقدمة" description="تابع عروضك على حزم العمل، وعدّل أو اسحب العروض التي لم يتم البت فيها." />

      {loading ? (
        <div className="flex justify-center py-12"><Spinner size="lg" /></div>
      ) : loadError ? (
        <EmptyState
          icon={AlertCircle}
          title="تعذر تحميل العروض"
          description={loadError}
          action={<Button variant="primary" size="sm" onClick={loadData}>إعادة المحاولة</Button>}
        />
      ) : proposals.length === 0 ? (
        <EmptyState
          title="لم تقدم أي عروض بعد"
          description="تصفح حزم العمل المتاحة وقدم عروضك الهندسية المنظمة لأصحاب المشاريع."
          action={<Link to={ROUTES.CONTRACTOR_DISCOVERY}><Button variant="primary" size="sm">استكشاف الفرص المتاحة</Button></Link>}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-gray-500" aria-live="polite">{visible.length} عرض</p>
            <div className="flex items-center gap-2">
              <label htmlFor="proposal-status-filter" className="text-sm text-gray-600">الحالة</label>
              <select id="proposal-status-filter" className={selectClass} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="all">الكل</option>
                {Object.entries(PROPOSAL_STATUS_UI).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          </div>

          {visible.length === 0 ? (
            <EmptyState title="لا توجد عروض بهذه الحالة" description="اختر حالة أخرى لعرض باقي عروضك." />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {visible.map((proposal) => {
                const status = getProposalStatusUi(proposal.status);
                const note = PROPOSAL_STATUS_NOTES[proposal.status];
                return (
                  <Card key={proposal.id} className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-base font-bold text-gray-900">{proposal.package?.title || 'حزمة عمل'}</h3>
                        <p className="text-xs text-gray-500 mt-0.5">
                          {[proposal.package?.project?.title, proposal.package?.project?.city].filter(Boolean).join(' - ')}
                        </p>
                      </div>
                      <Badge variant={status.variant}>{status.label}</Badge>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-gray-600 bg-gray-50 p-2.5 rounded-lg">
                      <div className="flex items-center gap-1.5"><Wallet className="w-3.5 h-3.5 text-gray-400" />{formatCurrency(proposal.total_price)}</div>
                      <div className="flex items-center gap-1.5"><Clock className="w-3.5 h-3.5 text-gray-400" />{proposal.proposed_duration_days} يوم</div>
                      <div>الإرسال: {formatDate(proposal.submitted_at || proposal.created_at)}</div>
                    </div>

                    {note && <p className="text-xs text-gray-500">{note}</p>}

                    <div className="mt-auto flex flex-wrap justify-end gap-2 pt-2 border-t border-gray-100">
                      <Button variant="ghost" size="sm" onClick={() => setViewing(proposal)}>
                        <Eye className="w-4 h-4 ml-1" />التفاصيل
                      </Button>
                      {canEditProposal(proposal) && (
                        <Button variant="outline" size="sm" onClick={() => setEditing(proposal)}>
                          <Pencil className="w-4 h-4 ml-1" />تعديل
                        </Button>
                      )}
                      {canWithdrawProposal(proposal) && (
                        <Button variant="outline" size="sm" onClick={() => { setWithdrawError(''); setWithdrawTarget(proposal); }}>
                          <Trash2 className="w-4 h-4 ml-1" />سحب العرض
                        </Button>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}

      {viewing && <ProposalDetailsModal key={viewing.id} proposal={viewing} onClose={() => setViewing(null)} />}

      {editing && (
        <EditProposalModal
          key={editing.id}
          proposal={editing}
          onClose={() => setEditing(null)}
          onSaved={mergeProposal}
          onStale={loadData}
        />
      )}

      {withdrawTarget && (
        <Modal isOpen onClose={closeWithdraw} title="سحب العرض" closeDisabled={withdrawing}>
          <div className="space-y-4">
            <p className="text-sm text-gray-700">
              هل تريد سحب عرضك على «{withdrawTarget.package?.title || 'الحزمة'}»؟ لن يظهر العرض لمالك المشروع بعد ذلك،
              ويمكنك تقديم عرض جديد على الحزمة طالما بقيت مفتوحة.
            </p>
            {withdrawError && (
              <div role="alert" className="p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg">{withdrawError}</div>
            )}
            <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
              <Button type="button" variant="outline" size="sm" onClick={closeWithdraw} disabled={withdrawing}>تراجع</Button>
              <Button type="button" variant="danger" size="sm" loading={withdrawing} onClick={confirmWithdraw}>تأكيد السحب</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
