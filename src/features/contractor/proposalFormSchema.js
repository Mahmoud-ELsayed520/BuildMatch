import { z } from 'zod';
import { calcBoqTotal, MAX_BOQ_ITEMS } from './proposalBoq';

const requiredNumber = (message) =>
  z.preprocess((value) => (value === '' || value === null ? undefined : value), z.coerce.number({ invalid_type_error: message, required_error: message }));

const optionalText = (max, label) => z.string().trim().max(max, `${label} يجب ألا يزيد عن ${max} حرف`);
const hasAtMostTwoDecimals = (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-8;

export const boqItemSchema = z.object({
  item_description: z.string().trim().min(2, 'وصف البند مطلوب').max(200, 'وصف البند طويل جداً'),
  quantity: requiredNumber('أدخل الكمية')
    .pipe(z.number()
      .positive('الكمية يجب أن تكون أكبر من صفر')
      .max(99999999, 'الكمية كبيرة جداً')
      .refine(hasAtMostTwoDecimals, 'الكمية تقبل منزلتين عشريتين كحد أقصى')),
  unit: z.string().trim().min(1, 'اختر الوحدة'),
  unit_price: requiredNumber('أدخل سعر الوحدة')
    .pipe(z.number()
      .min(0, 'سعر الوحدة لا يمكن أن يكون سالباً')
      .max(999999999, 'سعر الوحدة كبير جداً')
      .refine(hasAtMostTwoDecimals, 'سعر الوحدة يقبل منزلتين عشريتين كحد أقصى')),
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
    } else if (total > 999999999999) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['boq_items'], message: 'إجمالي جدول الكميات كبير جداً' });
    }
  });
