import { z } from 'zod';

export const SPECIALIZATION_OPTIONS = [
  ['excavation_foundation', 'الحفر والأساسات'],
  ['concrete_skeleton', 'الهيكل الخرساني'],
  ['masonry', 'أعمال المباني'],
  ['plumbing_sanitary', 'السباكة والأعمال الصحية'],
  ['electrical', 'الأعمال الكهربائية'],
  ['hvac', 'التكييف والتهوية'],
  ['insulation', 'العزل'],
  ['plaster_gypsum', 'المحارة والجبس'],
  ['flooring_tiling', 'الأرضيات والبلاط'],
  ['painting', 'الدهانات'],
  ['carpentry_aluminum', 'النجارة والألوميتال'],
  ['facades', 'الواجهات'],
  ['turnkey', 'تسليم مفتاح'],
];

export const SPECIALIZATION_LABELS = Object.fromEntries(SPECIALIZATION_OPTIONS);

const SPECIALIZATION_VALUES = SPECIALIZATION_OPTIONS.map(([value]) => value);


export const contractorProfileSchema = z.object({
  business_name: z
    .string()
    .trim()
    .min(2, 'اسم الكيان مطلوب (حرفان على الأقل)')
    .max(120, 'اسم الكيان طويل جداً (120 حرفاً كحد أقصى)'),
  bio: z.string().trim().max(1000, 'النبذة التعريفية لا تزيد عن 1000 حرف'),
  years_of_experience: z.coerce
    .number({ invalid_type_error: 'أدخل عدد سنوات الخبرة كرقم' })
    .int('سنوات الخبرة يجب أن تكون رقماً صحيحاً')
    .min(0, 'سنوات الخبرة لا يمكن أن تكون سالبة')
    .max(80, 'سنوات الخبرة غير منطقية'),
  specializations: z
    .array(z.enum(SPECIALIZATION_VALUES))
    .min(1, 'اختر تخصصاً واحداً على الأقل'),
});
