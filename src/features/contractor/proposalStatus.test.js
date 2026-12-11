import { describe, it, expect } from 'vitest';
import {
  canEditProposal,
  canWithdrawProposal,
  getProposalActionError,
  getProposalStatusUi,
  isStatusConflictError,
  PROPOSAL_STATUS_UI,
} from './proposalStatus';
import { proposalEditSchema } from './proposalEditSchema';

describe('proposal status rules', () => {
  it('allows edit and withdraw only for draft and submitted proposals', () => {
    ['draft', 'submitted'].forEach((status) => {
      expect(canEditProposal({ status })).toBe(true);
      expect(canWithdrawProposal({ status })).toBe(true);
    });
    ['accepted', 'rejected', 'withdrawn', 'closed', undefined].forEach((status) => {
      expect(canEditProposal({ status })).toBe(false);
      expect(canWithdrawProposal({ status })).toBe(false);
    });
  });

  it('has an Arabic label for every status and a safe fallback', () => {
    ['draft', 'submitted', 'accepted', 'rejected', 'withdrawn', 'closed'].forEach((status) => {
      expect(PROPOSAL_STATUS_UI[status].label).toBeTruthy();
    });
    expect(getProposalStatusUi('unknown').label).toBe('unknown');
  });
});

describe('proposal action errors', () => {
  it('explains status conflicts and flags them as stale', () => {
    expect(getProposalActionError({ code: 'PGRST116' })).toContain('حالته تغيّرت');
    expect(getProposalActionError({ code: '23514' })).toContain('حالته الحالية');
    expect(isStatusConflictError({ code: 'PGRST116' })).toBe(true);
    expect(isStatusConflictError({ code: 'ECONN' })).toBe(false);
  });
});

describe('proposalEditSchema', () => {
  const valid = {
    proposed_duration_days: '45',
    scope_summary: 'تنفيذ أعمال الحفر والأساسات بالكامل',
    included_materials: '',
    excluded_work: '',
    payment_schedule_terms: '50% مقدم و50% عند الاستلام',
    notes: '',
  };

  it('accepts valid edits and converts the duration', () => {
    const result = proposalEditSchema.safeParse(valid);
    expect(result.success).toBe(true);
    expect(result.data.proposed_duration_days).toBe(45);
  });

  it('rejects empty/decimal duration and short texts', () => {
    expect(proposalEditSchema.safeParse({ ...valid, proposed_duration_days: '' }).success).toBe(false);
    expect(proposalEditSchema.safeParse({ ...valid, proposed_duration_days: '1.5' }).success).toBe(false);
    expect(proposalEditSchema.safeParse({ ...valid, scope_summary: 'قصير' }).success).toBe(false);
  });
});
