import { z } from 'zod';

// Editable after submission: duration and the text terms. Price and BOQ lines are locked
// (proposal_items has no update path), so they are not part of this form.
const optionalText = (label) => z.string().trim().max(1000, `${label} يجب ألا يزيد عن 1000 حرف`);

export const proposalEditSchema = z.object({
  proposed_duration_days: z.preprocess(
    (value) => (value === '' || value === null ? undefined : value),
    z.coerce
      .number({ invalid_type_error: 'أدخل مدة التنفيذ بالأيام', required_error: 'أدخل مدة التنفيذ بالأيام' })
      .int('المدة يجب أن تكون عدداً صحيحاً من الأيام')
      .positive('المدة يجب أن تكون أكبر من صفر')
      .max(3650, 'المدة غير منطقية')
  ),
  scope_summary: z.string().trim().min(15, 'ملخص نطاق العمل مطلوب وواضح (15 حرفاً على الأقل)').max(2000, 'ملخص النطاق طويل جداً'),
  included_materials: optionalText('المشمولات'),
  excluded_work: optionalText('المستبعدات'),
  payment_schedule_terms: z.string().trim().min(10, 'شروط وجدول الدفعات المالية مطلوبة').max(1000, 'شروط الدفع طويلة جداً'),
  notes: optionalText('الملاحظات'),
});
