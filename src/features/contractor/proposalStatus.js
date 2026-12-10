import { parseSupabaseError } from '../../utils/errors';

// proposals.status values with Arabic labels and Badge variants.
export const PROPOSAL_STATUS_UI = {
  draft: { label: 'مسودة', variant: 'default' },
  submitted: { label: 'قيد المراجعة', variant: 'warning' },
  accepted: { label: 'مقبول', variant: 'success' },
  rejected: { label: 'مرفوض', variant: 'danger' },
  withdrawn: { label: 'مسحوب', variant: 'default' },
  closed: { label: 'مغلق', variant: 'default' },
};

// Mirrors the database: proposals_update_policy and withdraw_proposal() only allow draft/submitted.
export const EDITABLE_PROPOSAL_STATUSES = ['draft', 'submitted'];
export const WITHDRAWABLE_PROPOSAL_STATUSES = ['draft', 'submitted'];

export const PROPOSAL_STATUS_NOTES = {
  accepted: 'تم قبول هذا العرض، ولا يمكن تعديله أو سحبه.',
  rejected: 'تم رفض هذا العرض ولا يمكن تعديله.',
  withdrawn: 'قمت بسحب هذا العرض.',
  closed: 'أُغلق هذا العرض ولا يمكن تعديله.',
};

export function getProposalStatusUi(status) {
  return PROPOSAL_STATUS_UI[status] || { label: status || '—', variant: 'default' };
}

export const canEditProposal = (proposal) => EDITABLE_PROPOSAL_STATUSES.includes(proposal?.status);
export const canWithdrawProposal = (proposal) => WITHDRAWABLE_PROPOSAL_STATUSES.includes(proposal?.status);

/** Errors for edit/withdraw. PGRST116 = the update matched no row (status changed under us). */
export function getProposalActionError(err) {
  const code = String(err?.code || '');
  if (code === 'PGRST116') return 'لم يعد هذا العرض قابلاً للتعديل لأن حالته تغيّرت. حدّث الصفحة.';
  if (code === '23514') return 'لا يمكن تنفيذ هذا الإجراء على العرض في حالته الحالية.';
  if (code === '42501') return 'لا تملك صلاحية تنفيذ هذا الإجراء على هذا العرض.';
  return parseSupabaseError(err);
}

// After these errors the list on screen is probably stale.
export const isStatusConflictError = (err) => ['PGRST116', '23514', '42501'].includes(String(err?.code || ''));
