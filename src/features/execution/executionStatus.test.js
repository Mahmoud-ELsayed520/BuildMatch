import { describe, expect, it } from 'vitest';
import {
  getAllowedMilestoneActions,
  canAddProgressUpdate,
  getHandoverView,
  canCreateChangeRequest,
  getChangeRequestStatusLabel,
} from './executionStatus';

const milestones = [
  { id: 'm1', status: 'approved', sequence_order: 1 },
  { id: 'm2', status: 'pending', sequence_order: 2 },
  { id: 'm3', status: 'pending', sequence_order: 3 },
];

function keys(overrides) {
  const base = {
    milestone: milestones[1],
    milestones,
    packageStatus: 'in_progress',
    userId: 'c-1',
    role: 'contractor',
    assignedContractorId: 'c-1',
    ownerId: 'o-1',
  };
  return getAllowedMilestoneActions({ ...base, ...overrides }).map((a) => a.key);
}

describe('getAllowedMilestoneActions (BM-020)', () => {
  it('contractor can start a pending milestone when previous ones are approved', () => {
    expect(keys({})).toEqual(['start']);
  });

  it('contractor cannot start a milestone before the previous one is approved', () => {
    expect(keys({ milestone: milestones[2] })).toEqual([]);
  });

  it('contractor can submit in_progress and resume rework_required', () => {
    expect(keys({ milestone: { id: 'm2', status: 'in_progress', sequence_order: 2 } })).toEqual(['submit']);
    expect(keys({ milestone: { id: 'm2', status: 'rework_required', sequence_order: 2 } })).toEqual(['resume']);
  });

  it('owner and admin can approve or request rework on submitted_for_review', () => {
    const m = { id: 'm2', status: 'submitted_for_review', sequence_order: 2 };
    expect(keys({ milestone: m, userId: 'o-1', role: 'landowner' })).toEqual(['approve', 'rework']);
    expect(keys({ milestone: m, userId: 'a-1', role: 'admin' })).toEqual(['approve', 'rework']);
  });

  it('contractor cannot approve their own milestone', () => {
    const m = { id: 'm2', status: 'submitted_for_review', sequence_order: 2 };
    expect(keys({ milestone: m })).toEqual([]);
  });

  it('admin who is not the contractor cannot start or submit work', () => {
    expect(keys({ userId: 'a-1', role: 'admin' })).toEqual([]);
    expect(
      keys({ userId: 'a-1', role: 'admin', milestone: { id: 'm2', status: 'in_progress', sequence_order: 2 } }),
    ).toEqual([]);
  });

  it('returns nothing when the package is pending_handover or completed', () => {
    expect(keys({ packageStatus: 'pending_handover' })).toEqual([]);
    expect(keys({ packageStatus: 'completed' })).toEqual([]);
  });

  it('returns nothing without a user', () => {
    expect(keys({ userId: undefined })).toEqual([]);
  });
});

describe('canAddProgressUpdate (BM-021)', () => {
  const base = {
    milestone: { id: 'm2', status: 'in_progress', sequence_order: 2 },
    packageStatus: 'in_progress',
    userId: 'c-1',
    assignedContractorId: 'c-1',
  };

  it('allows the assigned contractor on an in_progress milestone', () => {
    expect(canAddProgressUpdate(base)).toBe(true);
  });

  it('rejects other users, including owner and admin', () => {
    expect(canAddProgressUpdate({ ...base, userId: 'o-1' })).toBe(false);
    expect(canAddProgressUpdate({ ...base, userId: 'a-1' })).toBe(false);
  });

  it('rejects other milestone statuses and package statuses', () => {
    expect(canAddProgressUpdate({ ...base, milestone: { ...base.milestone, status: 'pending' } })).toBe(false);
    expect(canAddProgressUpdate({ ...base, milestone: { ...base.milestone, status: 'rework_required' } })).toBe(false);
    expect(canAddProgressUpdate({ ...base, packageStatus: 'pending_handover' })).toBe(false);
  });

  it('rejects when there is no user or no assigned contractor', () => {
    expect(canAddProgressUpdate({ ...base, userId: undefined })).toBe(false);
    expect(canAddProgressUpdate({ ...base, assignedContractorId: null })).toBe(false);
  });
});

describe('getHandoverView (BM-023)', () => {
  const approved = [
    { id: 'm1', status: 'approved', sequence_order: 1 },
    { id: 'm2', status: 'approved', sequence_order: 2 },
  ];
  const base = {
    packageStatus: 'in_progress',
    milestones: approved,
    userId: 'c-1',
    assignedContractorId: 'c-1',
    ownerId: 'o-1',
  };

  it('contractor can request handover only when in_progress and all milestones approved', () => {
    expect(getHandoverView(base)).toBe('can_request');
    expect(
      getHandoverView({ ...base, milestones: [...approved, { id: 'm3', status: 'pending', sequence_order: 3 }] }),
    ).toBeNull();
    expect(getHandoverView({ ...base, milestones: [] })).toBeNull();
  });

  it('shows a notice without a button when the package is still assigned', () => {
    expect(getHandoverView({ ...base, packageStatus: 'assigned' })).toBe('awaiting_in_progress');
  });

  it('pending_handover: owner can approve, contractor waits', () => {
    expect(getHandoverView({ ...base, packageStatus: 'pending_handover', userId: 'o-1' })).toBe('can_approve');
    expect(getHandoverView({ ...base, packageStatus: 'pending_handover' })).toBe('awaiting_owner');
  });

  it('admin who is not owner or contractor gets nothing', () => {
    expect(getHandoverView({ ...base, packageStatus: 'pending_handover', userId: 'a-1' })).toBeNull();
  });

  it('owner does not get a request button, and completed shows to both', () => {
    expect(getHandoverView({ ...base, userId: 'o-1' })).toBeNull();
    expect(getHandoverView({ ...base, packageStatus: 'completed' })).toBe('completed');
    expect(getHandoverView({ ...base, packageStatus: 'completed', userId: 'o-1' })).toBe('completed');
  });

  it('returns nothing without a user', () => {
    expect(getHandoverView({ ...base, userId: undefined })).toBeNull();
  });
});

describe('change requests helpers (BM-022)', () => {
  const base = {
    packageStatus: 'in_progress',
    userId: 'c-1',
    assignedContractorId: 'c-1',
    ownerId: 'o-1',
  };

  it('assigned contractor and owner can create on assigned or in_progress packages', () => {
    expect(canCreateChangeRequest(base)).toBe(true);
    expect(canCreateChangeRequest({ ...base, userId: 'o-1' })).toBe(true);
    expect(canCreateChangeRequest({ ...base, packageStatus: 'assigned' })).toBe(true);
  });

  it('admin, strangers and missing users cannot create', () => {
    expect(canCreateChangeRequest({ ...base, userId: 'a-1' })).toBe(false);
    expect(canCreateChangeRequest({ ...base, userId: undefined })).toBe(false);
  });

  it('cannot create on other package statuses', () => {
    expect(canCreateChangeRequest({ ...base, packageStatus: 'pending_handover' })).toBe(false);
    expect(canCreateChangeRequest({ ...base, packageStatus: 'completed' })).toBe(false);
  });

  it('returns Arabic labels and a fallback', () => {
    expect(getChangeRequestStatusLabel('submitted')).toBe('بانتظار قرار المالك');
    expect(getChangeRequestStatusLabel('approved')).toBe('تمت الموافقة');
    expect(getChangeRequestStatusLabel('xyz')).toBe('حالة غير معروفة');
  });
});