import { PACKAGE_STATUS, MILESTONE_STATUS, CHANGE_REQUEST_STATUS } from '../../constants/statuses';
import { USER_ROLES } from '../../constants/roles';
// عرض حالات حزمة العمل في شاشات التنفيذ (BM-019).
// القيم تأتي من constants/statuses.js، والنصوص هنا للعرض فقط.
export const PACKAGE_STATUS_LABELS = {
  [PACKAGE_STATUS.ASSIGNED]: 'تم التعيين',
  [PACKAGE_STATUS.IN_PROGRESS]: 'قيد التنفيذ',
  [PACKAGE_STATUS.PENDING_HANDOVER]: 'بانتظار الاستلام',
  [PACKAGE_STATUS.COMPLETED]: 'مكتملة',
};

export const PACKAGE_STATUS_VARIANTS = {
  [PACKAGE_STATUS.ASSIGNED]: 'brand',
  [PACKAGE_STATUS.IN_PROGRESS]: 'warning',
  [PACKAGE_STATUS.PENDING_HANDOVER]: 'warning',
  [PACKAGE_STATUS.COMPLETED]: 'success',
};

// عرض حالات المراحل (BM-019 جزء B).
export const MILESTONE_STATUS_LABELS = {
  [MILESTONE_STATUS.PENDING]: 'قيد الانتظار',
  [MILESTONE_STATUS.IN_PROGRESS]: 'قيد التنفيذ',
  [MILESTONE_STATUS.SUBMITTED_FOR_REVIEW]: 'بانتظار المراجعة',
  [MILESTONE_STATUS.APPROVED]: 'معتمدة',
  [MILESTONE_STATUS.REWORK_REQUIRED]: 'مطلوب إعادة عمل',
};

export const MILESTONE_STATUS_VARIANTS = {
  [MILESTONE_STATUS.PENDING]: 'default',
  [MILESTONE_STATUS.IN_PROGRESS]: 'brand',
  [MILESTONE_STATUS.SUBMITTED_FOR_REVIEW]: 'warning',
  [MILESTONE_STATUS.APPROVED]: 'success',
  [MILESTONE_STATUS.REWORK_REQUIRED]: 'danger',
};

export function getPackageStatusLabel(status) {
  return PACKAGE_STATUS_LABELS[status] || 'حالة غير معروفة';
}

export function getPackageStatusVariant(status) {
  return PACKAGE_STATUS_VARIANTS[status] || 'default';
}

export function getMilestoneStatusLabel(status) {
  return MILESTONE_STATUS_LABELS[status] || 'حالة غير معروفة';
}

export function getMilestoneStatusVariant(status) {
  return MILESTONE_STATUS_VARIANTS[status] || 'default';
}

// يحسب تقدم المراحل من مصفوفة milestones الراجعة من الخدمة (بدون أي استعلام إضافي).
export function summarizeMilestones(milestones) {
  const list = Array.isArray(milestones) ? milestones : [];
  const sorted = [...list].sort((a, b) => (a.sequence_order ?? 0) - (b.sequence_order ?? 0));
  const approved = sorted.filter((m) => m.status === MILESTONE_STATUS.APPROVED).length;
  return { total: sorted.length, approved, items: sorted };
}

// ===== BM-020: أزرار انتقال حالات المراحل (عرض فقط، الـ RPC هو اللي بيحكم فعليًا) =====
export const MILESTONE_ACTIONS = {
  START: {
    key: 'start',
    label: 'بدء التنفيذ',
    targetStatus: MILESTONE_STATUS.IN_PROGRESS,
    variant: 'primary',
    successMessage: 'تم بدء تنفيذ المرحلة.',
  },
  SUBMIT: {
    key: 'submit',
    label: 'إرسال للمراجعة',
    targetStatus: MILESTONE_STATUS.SUBMITTED_FOR_REVIEW,
    variant: 'primary',
    successMessage: 'تم إرسال المرحلة للمراجعة.',
  },
  RESUME: {
    key: 'resume',
    label: 'استئناف العمل',
    targetStatus: MILESTONE_STATUS.IN_PROGRESS,
    variant: 'primary',
    successMessage: 'تم استئناف العمل على المرحلة.',
  },
  APPROVE: {
    key: 'approve',
    label: 'اعتماد المرحلة',
    targetStatus: MILESTONE_STATUS.APPROVED,
    variant: 'primary',
    successMessage: 'تم اعتماد المرحلة.',
  },
  REQUEST_REWORK: {
    key: 'rework',
    label: 'طلب إعادة عمل',
    targetStatus: MILESTONE_STATUS.REWORK_REQUIRED,
    variant: 'outline',
    requiresNotes: true,
    successMessage: 'تم إرسال طلب إعادة العمل للمقاول.',
  },
};

// تحدد الأزرار المتاحة للمستخدم الحالي على مرحلة معينة. الأمان الحقيقي في RLS/RPC.
export function getAllowedMilestoneActions({
  milestone,
  milestones,
  packageStatus,
  userId,
  role,
  assignedContractorId,
  ownerId,
}) {
  if (!milestone || !userId) return [];
  if (![PACKAGE_STATUS.ASSIGNED, PACKAGE_STATUS.IN_PROGRESS].includes(packageStatus)) return [];

  const isContractor = Boolean(assignedContractorId) && userId === assignedContractorId;
  const isReviewer = role === USER_ROLES.ADMIN || (Boolean(ownerId) && userId === ownerId);
  const actions = [];

  if (isContractor) {
    if (milestone.status === MILESTONE_STATUS.PENDING) {
      const list = Array.isArray(milestones) ? milestones : [];
      const order = milestone.sequence_order ?? 0;
      const previousApproved = list
        .filter((m) => (m.sequence_order ?? 0) < order)
        .every((m) => m.status === MILESTONE_STATUS.APPROVED);
      if (previousApproved) actions.push(MILESTONE_ACTIONS.START);
    } else if (milestone.status === MILESTONE_STATUS.IN_PROGRESS) {
      actions.push(MILESTONE_ACTIONS.SUBMIT);
    } else if (milestone.status === MILESTONE_STATUS.REWORK_REQUIRED) {
      actions.push(MILESTONE_ACTIONS.RESUME);
    }
  }

  if (isReviewer && milestone.status === MILESTONE_STATUS.SUBMITTED_FOR_REVIEW) {
    actions.push(MILESTONE_ACTIONS.APPROVE, MILESTONE_ACTIONS.REQUEST_REWORK);
  }

  return actions;
}

// ===== BM-021: مين يقدر يضيف تحديث تقدم (عرض فقط، RLS هو اللي بيحكم فعليًا) =====
export function canAddProgressUpdate({ milestone, packageStatus, userId, assignedContractorId }) {
  if (!milestone || !userId || !assignedContractorId) return false;
  if (userId !== assignedContractorId) return false;
  if (![PACKAGE_STATUS.ASSIGNED, PACKAGE_STATUS.IN_PROGRESS].includes(packageStatus)) return false;
  return milestone.status === MILESTONE_STATUS.IN_PROGRESS;
}

// ===== BM-023: حالة لوحة الاستلام (عرض فقط، الـ RPC هو اللي بيحكم فعليًا) =====
export const HANDOVER_VIEW = {
  CAN_REQUEST: 'can_request',
  AWAITING_STATUS: 'awaiting_in_progress',
  AWAITING_OWNER: 'awaiting_owner',
  CAN_APPROVE: 'can_approve',
  COMPLETED: 'completed',
};

export function getHandoverView({ packageStatus, milestones, userId, assignedContractorId, ownerId }) {
  if (!userId) return null;
  const list = Array.isArray(milestones) ? milestones : [];
  const allApproved = list.length > 0 && list.every((m) => m.status === MILESTONE_STATUS.APPROVED);
  const isContractor = Boolean(assignedContractorId) && userId === assignedContractorId;
  const isOwner = Boolean(ownerId) && userId === ownerId;
  if (!isContractor && !isOwner) return null;

  if (packageStatus === PACKAGE_STATUS.COMPLETED) return HANDOVER_VIEW.COMPLETED;
  if (packageStatus === PACKAGE_STATUS.PENDING_HANDOVER) {
    if (isOwner) return HANDOVER_VIEW.CAN_APPROVE;
    return HANDOVER_VIEW.AWAITING_OWNER;
  }
  if (isContractor && allApproved) {
    if (packageStatus === PACKAGE_STATUS.IN_PROGRESS) return HANDOVER_VIEW.CAN_REQUEST;
    if (packageStatus === PACKAGE_STATUS.ASSIGNED) return HANDOVER_VIEW.AWAITING_STATUS;
  }
  return null;
}

// ===== BM-022: طلبات التغيير (إنشاء ومتابعة فقط، القرار للمالك في BM-013) =====
export const CHANGE_REQUEST_STATUS_LABELS = {
  [CHANGE_REQUEST_STATUS.DRAFT]: 'مسودة',
  [CHANGE_REQUEST_STATUS.SUBMITTED]: 'بانتظار قرار المالك',
  [CHANGE_REQUEST_STATUS.APPROVED]: 'تمت الموافقة',
  [CHANGE_REQUEST_STATUS.REJECTED]: 'مرفوض',
  [CHANGE_REQUEST_STATUS.CANCELLED]: 'ملغي',
};

export const CHANGE_REQUEST_STATUS_VARIANTS = {
  [CHANGE_REQUEST_STATUS.DRAFT]: 'default',
  [CHANGE_REQUEST_STATUS.SUBMITTED]: 'warning',
  [CHANGE_REQUEST_STATUS.APPROVED]: 'success',
  [CHANGE_REQUEST_STATUS.REJECTED]: 'danger',
  [CHANGE_REQUEST_STATUS.CANCELLED]: 'default',
};

export function getChangeRequestStatusLabel(status) {
  return CHANGE_REQUEST_STATUS_LABELS[status] || 'حالة غير معروفة';
}

export function getChangeRequestStatusVariant(status) {
  return CHANGE_REQUEST_STATUS_VARIANTS[status] || 'default';
}

// المقاول المسند أو المالك فقط، والحزمة assigned أو in_progress (عرض فقط، RLS هو اللي بيحكم).
export function canCreateChangeRequest({ packageStatus, userId, assignedContractorId, ownerId }) {
  if (!userId) return false;
  if (![PACKAGE_STATUS.ASSIGNED, PACKAGE_STATUS.IN_PROGRESS].includes(packageStatus)) return false;
  const isContractor = Boolean(assignedContractorId) && userId === assignedContractorId;
  const isOwner = Boolean(ownerId) && userId === ownerId;
  return isContractor || isOwner;
}