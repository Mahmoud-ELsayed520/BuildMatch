import { z } from 'zod';
import { packageSchema } from '../../validations/projectSchemas';

export const packageCategoryLabels = {
  excavation_foundation: 'الحفر والأساسات',
  concrete_skeleton: 'الهيكل الخرساني',
  masonry: 'أعمال المباني',
  plumbing_sanitary: 'السباكة والأعمال الصحية',
  electrical: 'الأعمال الكهربائية',
  hvac: 'التكييف والتهوية',
  insulation: 'العزل',
  plaster_gypsum: 'المحارة والجبس',
  flooring_tiling: 'الأرضيات والبلاط',
  painting: 'الدهانات',
  carpentry_aluminum: 'النجارة والألوميتال',
  facades: 'الواجهات',
  turnkey: 'تسليم مفتاح',
};

const emptyToNull = (value) => (value === '' || value === undefined ? null : value);

export const packageFormSchema = packageSchema.extend({
  title: z.string().min(5, 'يجب ألا يقل العنوان عن 5 أحرف.'),
  category: z.enum(packageSchema.shape.category.options, {
    errorMap: () => ({ message: 'يرجى اختيار تصنيف للحزمة.' }),
  }),
  description: z.string().min(10, 'يجب ألا يقل الوصف عن 10 أحرف.'),
  scope_of_work: z.string().min(15, 'يجب ألا يقل نطاق العمل عن 15 حرفًا.'),
  estimated_budget: z.preprocess(
    emptyToNull,
    z.coerce.number({ invalid_type_error: 'يجب أن تكون الميزانية رقمًا موجبًا.' }).positive('يجب أن تكون الميزانية رقمًا موجبًا.').nullable()
  ),
  target_duration_days: z.preprocess(
    emptyToNull,
    z.coerce.number({ invalid_type_error: 'يجب أن تكون المدة عددًا صحيحًا موجبًا من الأيام.' }).int('يجب أن تكون المدة عددًا صحيحًا موجبًا من الأيام.').positive('يجب أن تكون المدة عددًا صحيحًا موجبًا من الأيام.').nullable()
  ),
});
