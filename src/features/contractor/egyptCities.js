// BM-016: Egyptian governorates and their main cities/new cities, used by the discovery city filter.
// Projects store `city` as free text (landowners type it), so matching is forgiving: see cityMatches().

export const EGYPT_CITIES_BY_GOVERNORATE = [
  { governorate: 'القاهرة', cities: ['القاهرة', 'القاهرة الجديدة', 'التجمع الخامس', 'مدينة نصر', 'مصر الجديدة', 'المعادي', 'حلوان', 'المقطم', 'الشروق', 'بدر', 'الرحاب', 'مدينتي', 'العاصمة الإدارية الجديدة', 'مدينة 15 مايو', 'شبرا', 'عين شمس', 'المرج', 'السلام', 'الزمالك'] },
  { governorate: 'الجيزة', cities: ['الجيزة', '6 أكتوبر', 'الشيخ زايد', 'حدائق أكتوبر', 'الهرم', 'فيصل', 'الدقي', 'المهندسين', 'العجوزة', 'إمبابة', 'بولاق الدكرور', 'أبو النمرس', 'الحوامدية', 'البدرشين', 'العياط', 'الصف', 'أطفيح', 'أوسيم', 'كرداسة', 'منشأة القناطر', 'الواحات البحرية'] },
  { governorate: 'الإسكندرية', cities: ['الإسكندرية', 'برج العرب', 'برج العرب الجديدة', 'العامرية', 'العجمي', 'المنتزه', 'سيدي بشر', 'سموحة', 'سيدي جابر', 'ستانلي', 'المعمورة', 'أبو قير'] },
  { governorate: 'القليوبية', cities: ['بنها', 'شبرا الخيمة', 'قليوب', 'الخانكة', 'القناطر الخيرية', 'الخصوص', 'العبور', 'شبين القناطر', 'كفر شكر', 'طوخ'] },
  { governorate: 'الشرقية', cities: ['الزقازيق', 'العاشر من رمضان', 'بلبيس', 'منيا القمح', 'أبو حماد', 'فاقوس', 'ههيا', 'أبو كبير', 'الحسينية', 'ديرب نجم', 'كفر صقر', 'مشتول السوق', 'الصالحية الجديدة', 'القرين'] },
  { governorate: 'الدقهلية', cities: ['المنصورة', 'المنصورة الجديدة', 'طلخا', 'ميت غمر', 'السنبلاوين', 'أجا', 'دكرنس', 'بلقاس', 'المنزلة', 'شربين', 'جمصة', 'تمي الأمديد', 'نبروه'] },
  { governorate: 'الغربية', cities: ['طنطا', 'المحلة الكبرى', 'كفر الزيات', 'زفتى', 'السنطة', 'بسيون', 'قطور', 'سمنود'] },
  { governorate: 'المنوفية', cities: ['شبين الكوم', 'مدينة السادات', 'منوف', 'أشمون', 'الباجور', 'قويسنا', 'بركة السبع', 'تلا', 'الشهداء'] },
  { governorate: 'البحيرة', cities: ['دمنهور', 'كفر الدوار', 'رشيد', 'إدكو', 'أبو حمص', 'الدلنجات', 'كوم حمادة', 'إيتاي البارود', 'حوش عيسى', 'شبراخيت', 'المحمودية', 'وادي النطرون', 'النوبارية الجديدة'] },
  { governorate: 'كفر الشيخ', cities: ['كفر الشيخ', 'دسوق', 'فوه', 'بيلا', 'الحامول', 'بلطيم', 'مطوبس', 'سيدي سالم', 'قلين', 'الرياض'] },
  { governorate: 'دمياط', cities: ['دمياط', 'دمياط الجديدة', 'رأس البر', 'فارسكور', 'كفر سعد', 'الزرقا', 'كفر البطيخ'] },
  { governorate: 'بورسعيد', cities: ['بورسعيد', 'بورفؤاد'] },
  { governorate: 'الإسماعيلية', cities: ['الإسماعيلية', 'فايد', 'القنطرة شرق', 'القنطرة غرب', 'التل الكبير', 'أبو صوير', 'القصاصين'] },
  { governorate: 'السويس', cities: ['السويس', 'العين السخنة'] },
  { governorate: 'شمال سيناء', cities: ['العريش', 'رفح', 'الشيخ زويد', 'بئر العبد', 'الحسنة', 'نخل'] },
  { governorate: 'جنوب سيناء', cities: ['شرم الشيخ', 'دهب', 'نويبع', 'طابا', 'سانت كاترين', 'الطور', 'رأس سدر', 'أبو رديس', 'أبو زنيمة'] },
  { governorate: 'البحر الأحمر', cities: ['الغردقة', 'سفاجا', 'القصير', 'مرسى علم', 'رأس غارب', 'الجونة', 'شلاتين', 'حلايب'] },
  { governorate: 'مطروح', cities: ['مرسى مطروح', 'العلمين', 'العلمين الجديدة', 'الحمام', 'الضبعة', 'سيدي براني', 'السلوم', 'سيوة', 'النجيلة'] },
  { governorate: 'الفيوم', cities: ['الفيوم', 'الفيوم الجديدة', 'سنورس', 'إطسا', 'طامية', 'إبشواي', 'يوسف الصديق'] },
  { governorate: 'بني سويف', cities: ['بني سويف', 'بني سويف الجديدة', 'الواسطى', 'ناصر', 'إهناسيا', 'ببا', 'الفشن', 'سمسطا'] },
  { governorate: 'المنيا', cities: ['المنيا', 'المنيا الجديدة', 'ملوي', 'مغاغة', 'بني مزار', 'سمالوط', 'أبو قرقاص', 'العدوة', 'مطاي', 'دير مواس'] },
  { governorate: 'أسيوط', cities: ['أسيوط', 'أسيوط الجديدة', 'ديروط', 'القوصية', 'منفلوط', 'أبنوب', 'أبو تيج', 'الغنايم', 'صدفا', 'البداري', 'ساحل سليم'] },
  { governorate: 'سوهاج', cities: ['سوهاج', 'سوهاج الجديدة', 'أخميم', 'جرجا', 'طما', 'طهطا', 'المراغة', 'البلينا', 'المنشأة', 'دار السلام', 'جهينة'] },
  { governorate: 'قنا', cities: ['قنا', 'قنا الجديدة', 'نجع حمادي', 'دشنا', 'قوص', 'أبو تشت', 'فرشوط', 'نقادة', 'قفط', 'الوقف'] },
  { governorate: 'الأقصر', cities: ['الأقصر', 'الأقصر الجديدة', 'إسنا', 'أرمنت', 'الطود', 'القرنة', 'البياضية'] },
  { governorate: 'أسوان', cities: ['أسوان', 'أسوان الجديدة', 'إدفو', 'كوم أمبو', 'دراو', 'نصر النوبة', 'أبو سمبل'] },
  { governorate: 'الوادي الجديد', cities: ['الخارجة', 'الداخلة', 'الفرافرة', 'باريس', 'بلاط'] },
];

export const ALL_EGYPT_CITIES = EGYPT_CITIES_BY_GOVERNORATE.flatMap(({ cities }) => cities);

// Free-text variants landowners may type (the create-project form defaults to "Cairo").
const CITY_ALIASES = {
  cairo: 'القاهرة',
  'new cairo': 'القاهرة الجديدة',
  'fifth settlement': 'التجمع الخامس',
  'nasr city': 'مدينة نصر',
  maadi: 'المعادي',
  giza: 'الجيزة',
  '6th of october': '6 أكتوبر',
  '6 october': '6 أكتوبر',
  'sheikh zayed': 'الشيخ زايد',
  'السادس من أكتوبر': '6 أكتوبر',
  'مدينة 6 أكتوبر': '6 أكتوبر',
  alexandria: 'الإسكندرية',
  mansoura: 'المنصورة',
  tanta: 'طنطا',
  hurghada: 'الغردقة',
  'sharm el sheikh': 'شرم الشيخ',
  luxor: 'الأقصر',
  aswan: 'أسوان',
  suez: 'السويس',
  'port said': 'بورسعيد',
  ismailia: 'الإسماعيلية',
  zagazig: 'الزقازيق',
  'new administrative capital': 'العاصمة الإدارية الجديدة',
};

/** Lowercase + unify Arabic letter variants (أ/إ/آ→ا، ى→ي، ة→ه) and strip diacritics/extra spaces. */
export function normalizeArabic(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeCity(text) {
  const normalized = normalizeArabic(text);
  const alias = CITY_ALIASES[normalized] || CITY_ALIASES[String(text ?? '').trim().toLowerCase()];
  return alias ? normalizeArabic(alias) : normalized;
}

/**
 * Does a project's free-text city belong to the selected city?
 * Equal after normalization, or the selected city appears as whole words
 * (so "القاهرة الجديدة" matches "القاهرة", but "القناطر" does not match "قنا").
 */
export function cityMatches(projectCity, selectedCity) {
  const city = normalizeCity(projectCity);
  const selected = normalizeCity(selectedCity);
  if (!city || !selected) return false;
  return city === selected || ` ${city} `.includes(` ${selected} `);
}

/** Cities typed by landowners that match nothing in the official list (shown under "مدن أخرى"). */
export function extractUnlistedCities(items) {
  const unlisted = new Set();
  items.forEach((item) => {
    const city = String(item.project?.city ?? '').trim();
    if (city && !ALL_EGYPT_CITIES.some((listed) => cityMatches(city, listed))) unlisted.add(city);
  });
  return [...unlisted].sort((a, b) => a.localeCompare(b, 'ar'));
}
