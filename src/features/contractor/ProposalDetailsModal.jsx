import React, { useEffect, useState } from 'react';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Spinner } from '../../components/ui/Spinner';
import { proposalService } from '../../services/api/proposalService';
import { parseSupabaseError } from '../../utils/errors';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { getProposalStatusUi } from './proposalStatus';

function Field({ label, children }) {
  return (
    <div>
      <div className="text-xs text-gray-400">{label}</div>
      <div className="text-sm text-gray-800 mt-0.5 whitespace-pre-line">{children || '—'}</div>
    </div>
  );
}

/** BM-018: read-only view of one of my proposals, including its BOQ lines. */
export function ProposalDetailsModal({ proposal, onClose }) {
  const [full, setFull] = useState(null);
  const [error, setError] = useState('');
  const status = getProposalStatusUi(proposal.status);

  useEffect(() => {
    let cancelled = false;
    // RLS returns only my own proposals for this package, together with their BOQ items.
    proposalService.getProposalsForPackage(proposal.package_id)
      .then((rows) => {
        if (!cancelled) setFull((rows || []).find((row) => row.id === proposal.id) || proposal);
      })
      .catch((err) => {
        if (!cancelled) setError(parseSupabaseError(err));
      });
    return () => { cancelled = true; };
  }, [proposal]);

  const items = full?.proposal_items || [];

  return (
    <Modal isOpen onClose={onClose} title={proposal.package?.title || 'تفاصيل العرض'} className="max-w-2xl">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={status.variant}>{status.label}</Badge>
          <span className="text-xs text-gray-500">تاريخ الإرسال: {formatDate(proposal.submitted_at || proposal.created_at)}</span>
        </div>

        <div className="grid grid-cols-2 gap-3 rounded-lg bg-gray-50 p-3">
          <Field label="إجمالي العرض">{formatCurrency(proposal.total_price)}</Field>
          <Field label="مدة التنفيذ">{`${proposal.proposed_duration_days} يوم`}</Field>
        </div>

        {error && <div role="alert" className="p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg">{error}</div>}
        {!full && !error && <div className="flex justify-center py-6"><Spinner /></div>}

        {full && (
          <>
            <Field label="نطاق الأعمال">{full.scope_summary}</Field>

            <div>
              <div className="text-xs text-gray-400 mb-1">جدول الكميات (BOQ)</div>
              {items.length === 0 ? (
                <p className="text-sm text-gray-500">لا توجد بنود مسجلة لهذا العرض.</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-gray-200">
                  <table className="min-w-full text-xs">
                    <thead className="bg-gray-50 text-gray-500">
                      <tr>
                        <th className="px-3 py-2 text-start font-medium">البند</th>
                        <th className="px-3 py-2 text-start font-medium">الكمية</th>
                        <th className="px-3 py-2 text-start font-medium">سعر الوحدة</th>
                        <th className="px-3 py-2 text-start font-medium">الإجمالي</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {items.map((item) => (
                        <tr key={item.id}>
                          <td className="px-3 py-2 text-gray-900">{item.item_description}</td>
                          <td className="px-3 py-2">{item.quantity} {item.unit}</td>
                          <td className="px-3 py-2">{formatCurrency(item.unit_price)}</td>
                          <td className="px-3 py-2 font-semibold">{formatCurrency(item.total_price)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="ما يشمله العرض">{full.included_materials}</Field>
              <Field label="ما لا يشمله العرض">{full.excluded_work}</Field>
            </div>
            <Field label="جدول وشروط الدفعات">{full.payment_schedule_terms}</Field>
            {full.notes && <Field label="ملاحظات">{full.notes}</Field>}
            {proposal.status === 'rejected' && full.decision_reason && <Field label="سبب الرفض">{full.decision_reason}</Field>}
          </>
        )}

        <div className="flex justify-end pt-3 border-t border-gray-100">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>إغلاق</Button>
        </div>
      </div>
    </Modal>
  );
}
