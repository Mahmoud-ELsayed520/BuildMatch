import { PACKAGE_STATUS, MILESTONE_STATUS } from '../../constants/statuses';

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