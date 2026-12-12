import React from 'react';
import { Award, Check } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { formatCurrency } from '../../utils/formatters';
import { proposalStatusLabels } from './statusLabels';
import { ReportButton } from '../../components/common/ReportButton';

const dash = (value) => value || '—';

const rows = [
  { label: 'السعر الإجمالي', render: (proposal) => formatCurrency(proposal.total_price), best: 'price' },
  { label: 'مدة التنفيذ', render: (proposal) => `${proposal.proposed_duration_days} يوم`, best: 'duration' },
  { label: 'ملخص النطاق', render: (proposal) => dash(proposal.scope_summary) },
  { label: 'المواد المشمولة', render: (proposal) => dash(proposal.included_materials) },
  { label: 'المستبعدات', render: (proposal) => dash(proposal.excluded_work) },
  { label: 'جدول الدفعات', render: (proposal) => dash(proposal.payment_schedule_terms) },
  { label: 'ملاحظات', render: (proposal) => dash(proposal.notes) },
];

const bestLabels = { price: 'الأقل سعرًا', duration: 'الأقصر مدة' };

export function ProposalComparisonTable({ proposals, canSelect, onSelect }) {
  const lowestPrice = Math.min(...proposals.map((proposal) => Number(proposal.total_price)));
  const shortestDuration = Math.min(...proposals.map((proposal) => Number(proposal.proposed_duration_days)));

  const isBest = (proposal, kind) => {
    if (proposals.length < 2) return false;
    if (kind === 'price') return Number(proposal.total_price) === lowestPrice;
    if (kind === 'duration') return Number(proposal.proposed_duration_days) === shortestDuration;
    return false;
  };

  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full min-w-[640px] border-collapse text-right text-sm">
        <thead>
          <tr className="bg-slate-50">
            <th scope="col" className="w-36 p-4 text-xs font-medium text-slate-600">البند</th>
            {proposals.map((proposal) => (
              <th key={proposal.id} scope="col" className="min-w-52 border-r border-slate-200 p-4 align-top">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-slate-900">
                    {proposal.contractor?.business_name || 'مقاول بناء'}
                  </span>
                  {proposal.status === 'accepted' && (
                    <span className="flex items-center gap-1 text-xs font-bold text-emerald-700">
                      <Award className="h-3.5 w-3.5" />
                      العرض المعتمد
                    </span>
                  )}
                </div>
                <div className="mt-1 text-xs font-normal text-slate-600">
                  خبرة {proposal.contractor?.years_of_experience || 0} سنوات
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Badge variant={proposal.contractor?.verification_status === 'approved' ? 'success' : 'default'}>
                    {proposal.contractor?.verification_status === 'approved' ? 'موثق' : 'غير موثق'}
                  </Badge>
                  <Badge variant={proposal.status === 'accepted' ? 'success' : 'default'}>
                    {proposalStatusLabels[proposal.status] || proposal.status}
                  </Badge>
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-t border-slate-200">
              <th scope="row" className="p-4 align-top text-xs font-medium text-slate-600">{row.label}</th>
              {proposals.map((proposal) => (
                <td key={proposal.id} className="border-r border-slate-200 p-4 align-top text-slate-900">
                  <div className={row.best ? 'text-base font-bold' : 'leading-relaxed'}>{row.render(proposal)}</div>
                  {row.best && isBest(proposal, row.best) && (
                    <span className="mt-1 inline-block rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                      {bestLabels[row.best]}
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
          <tr className="border-t border-slate-200 bg-slate-50">
            <th scope="row" className="p-4 text-xs font-medium text-slate-600">القرار</th>
            {proposals.map((proposal) => (
              <td key={proposal.id} className="border-r border-slate-200 p-4">
                {proposal.status === 'accepted' ? (
                  <span className="text-xs font-bold text-emerald-700">تم تعيين هذا العرض رسميًا</span>
                ) : canSelect && proposal.status === 'submitted' ? (
                  <Button size="sm" onClick={() => onSelect(proposal)}>
                    <Check className="ml-1 h-4 w-4" />
                    ترسية الحزمة على هذا العرض
                  </Button>
                ) : (
                  <span className="text-xs text-slate-600">لا يمكن اختيار هذا العرض</span>
                )}
              </td>
            ))}
          </tr>
          <tr className="border-t border-slate-200">
            <th scope="row" className="p-4 text-xs font-medium text-slate-600">الإبلاغ</th>
            {proposals.map((proposal) => (
              <td key={proposal.id} className="border-r border-slate-200 p-4">
                <ReportButton
                  reportedType="proposal"
                  reportedId={proposal.id}
                  label="الإبلاغ عن العرض"
                />
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}
