import { parseSupabaseError } from '../../utils/errors';

export const BOQ_UNITS = ['م²', 'م³', 'متر طولي', 'طن', 'كجم', 'قطعة', 'نقطة', 'يوم', 'مقطوعية'];

export const MAX_BOQ_ITEMS = 100;
// These integer maxima are the shared JS/SQL contract. Values above them are
// rejected even when their fractional portion is otherwise valid to 2 places.
export const MAX_BOQ_QUANTITY = 99999999;
export const MAX_BOQ_UNIT_PRICE = 999999999;
export const MAX_PROPOSAL_TOTAL = 999999999999;
export const SERVICE_UNAVAILABLE_CODE = 'proposal_service_unavailable';

export function getEmptyBoqItem() {
  return { item_description: '', quantity: 1, unit: BOQ_UNITS[0], unit_price: '' };
}

export function getDefaultProposalValues() {
  return {
    proposed_duration_days: '',
    scope_summary: '',
    included_materials: '',
    excluded_work: '',
    payment_schedule_terms: '',
    notes: '',
    boq_items: [getEmptyBoqItem()],
  };
}

export function roundMoney(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.round((number + Number.EPSILON) * 100) / 100;
}

export function calcItemTotal(item) {
  return roundMoney(Number(item?.quantity) * Number(item?.unit_price));
}

/** The proposal total is always the sum of its BOQ lines, so the two can never disagree. */
export function calcBoqTotal(items = []) {
  return roundMoney((items || []).reduce((sum, item) => sum + calcItemTotal(item), 0));
}

const textOrNull = (value) => {
  const text = String(value ?? '').trim();
  return text === '' ? null : text;
};

/** Validated form values -> { proposal, items } for proposalService.submitProposalWithBoq. */
export function buildProposalPayload(values) {
  const items = values.boq_items.map((item) => ({
    item_description: String(item.item_description).trim(),
    quantity: Number(item.quantity),
    unit: String(item.unit).trim(),
    unit_price: Number(item.unit_price),
    total_price: calcItemTotal(item),
  }));

  return {
    proposal: {
      total_price: calcBoqTotal(values.boq_items),
      currency: 'EGP',
      proposed_duration_days: Number(values.proposed_duration_days),
      scope_summary: String(values.scope_summary).trim(),
      included_materials: textOrNull(values.included_materials),
      excluded_work: textOrNull(values.excluded_work),
      payment_schedule_terms: String(values.payment_schedule_terms).trim(),
      notes: textOrNull(values.notes),
    },
    items,
  };
}

// The shared parser words 23505 as an account error; here it means a duplicate bid.
export function getProposalErrorMessage(err) {
  const code = String(err?.code || '');
  if (code === SERVICE_UNAVAILABLE_CODE || code === 'PGRST202') {
    return 'خدمة إرسال العروض بجدول الكميات لم تُفعَّل بعد. تواصل مع قائد المشروع.';
  }
  if (code === '23505') return 'لديك عرض قائم على هذه الحزمة بالفعل. تابعه من صفحة «عروضي».';
  if (code === '42501') return 'لا يمكنك تقديم عرض الآن: حسابك غير موثق أو الحزمة لم تعد مفتوحة للعروض.';
  return parseSupabaseError(err);
}
