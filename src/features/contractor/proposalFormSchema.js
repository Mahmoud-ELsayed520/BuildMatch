import { z } from 'zod';
import {
  calcBoqTotal,
  MAX_BOQ_ITEMS,
  MAX_BOQ_QUANTITY,
  MAX_BOQ_UNIT_PRICE,
  MAX_PROPOSAL_TOTAL,
} from './proposalBoq';

const requiredNumber = (message) =>
  z.preprocess((value) => (value === '' || value === null ? undefined : value), z.coerce.number({ invalid_type_error: message, required_error: message }));

const optionalText = (max, label) => z.string().trim().max(max, `${label} يجب ألا يزيد عن ${max} حرف`);
const hasAtMostTwoDecimals = (value) => {
  const match = String(value).trim().match(/^[+-]?(?:\d+(?:\.(\d*))?|\.(\d+))$/);
  if (!match) return false;
  const fractionalDigits = match[1] ?? match[2] ?? '';
  return fractionalDigits.slice(2).split('').every((digit) => digit === '0');
};
const requiredDecimalNumber = (message, precisionMessage) => z.preprocess(
  (value) => (value === '' || value === null ? undefined : value),
  z.any()
    .refine((value) => value !== undefined, message)
    .refine(hasAtMostTwoDecimals, precisionMessage)
    .transform(Number)
    .pipe(z.number({ invalid_type_error: message, required_error: message }).finite(message))
);

export const boqItemSchema = z.object({
  item_description: z.string().trim().min(2, 'وصف البند مطلوب').max(200, 'وصف البند طويل جداً'),
  quantity: requiredDecimalNumber('أدخل الكمية', 'الكمية تقبل منزلتين عشريتين كحد أقصى')
    .pipe(z.number()
      .positive('الكمية يجب أن تكون أكبر من صفر')
      .max(MAX_BOQ_QUANTITY, `الكمية يجب ألا تتجاوز ${MAX_BOQ_QUANTITY}`)
    ),
  unit: z.string().trim().min(1, 'اختر الوحدة'),
  unit_price: requiredDecimalNumber('أدخل سعر الوحدة', 'سعر الوحدة يقبل منزلتين عشريتين كحد أقصى')
    .pipe(z.number()
      .min(0, 'سعر الوحدة لا يمكن أن يكون سالباً')
      .max(MAX_BOQ_UNIT_PRICE, `سعر الوحدة يجب ألا يتجاوز ${MAX_BOQ_UNIT_PRICE}`)
    ),
});

export const proposalFormSchema = z
  .object({
    proposed_duration_days: requiredNumber('أدخل مدة التنفيذ بالأيام')
      .pipe(z.number().int('المدة يجب أن تكون عدداً صحيحاً من الأيام').positive('المدة يجب أن تكون أكبر من صفر').max(3650, 'المدة غير منطقية')),
    scope_summary: z.string().trim().min(15, 'ملخص نطاق العمل مطلوب وواضح (15 حرفاً على الأقل)').max(2000, 'ملخص النطاق طويل جداً'),
    included_materials: optionalText(1000, 'المشمولات'),
    excluded_work: optionalText(1000, 'المستبعدات'),
    payment_schedule_terms: z.string().trim().min(10, 'شروط وجدول الدفعات المالية مطلوبة').max(1000, 'شروط الدفع طويلة جداً'),
    notes: optionalText(1000, 'الملاحظات'),
    boq_items: z
      .array(boqItemSchema)
      .min(1, 'أضف بنداً واحداً على الأقل في جدول الكميات')
      .max(MAX_BOQ_ITEMS, `الحد الأقصى ${MAX_BOQ_ITEMS} بند`),
  })
  .superRefine((values, ctx) => {
    const total = calcBoqTotal(values.boq_items);
    if (total <= 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['boq_items'], message: 'إجمالي جدول الكميات يجب أن يكون أكبر من صفر' });
    } else if (total > MAX_PROPOSAL_TOTAL) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['boq_items'], message: 'إجمالي جدول الكميات كبير جداً' });
    }
  });
