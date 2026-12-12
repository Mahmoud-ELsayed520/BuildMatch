import { z } from 'zod';
import { projectSchema } from '../../validations/projectSchemas';

const optionalText = z.preprocess((value) => value || null, z.string().nullable());

const optionalBudget = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '') || value === undefined ? null : value,
  z.coerce.number({
    invalid_type_error: 'الميزانية المقدرة يجب أن تكون رقماً موجباً.',
  }).positive('الميزانية المقدرة يجب أن تكون قيمة موجبة').nullable()
);

export const projectFormSchema = projectSchema
  .extend({
    district: optionalText,
    estimated_budget: optionalBudget,
    expected_start_date: optionalText,
    expected_completion_date: optionalText,
  })
  .refine(
    (data) =>
      !data.expected_start_date ||
      !data.expected_completion_date ||
      data.expected_completion_date >= data.expected_start_date,
    {
      path: ['expected_completion_date'],
      message: 'تاريخ الانتهاء يجب ألا يسبق تاريخ البدء',
    }
  );
