const messages = {
  generic: 'حدث خطأ أثناء معالجة الطلب. يرجى المحاولة مرة أخرى.',
  credentials: 'تعذر تسجيل الدخول. تحقق من البريد الإلكتروني وكلمة المرور.',
  confirmation: 'يرجى تأكيد البريد الإلكتروني قبل تسجيل الدخول.',
  network: 'تعذر الاتصال بالخدمة. تحقق من اتصال الإنترنت ثم حاول مرة أخرى.',
  rate: 'تم طلب رسائل كثيرة خلال وقت قصير. انتظر قليلاً ثم حاول مرة أخرى.',
  invalidLink: 'رابط التأكيد أو الاستعادة غير صالح أو انتهت صلاحيته. اطلب رابطاً جديداً.',
  profile: 'تعذر تحميل ملف الحساب. لا تنشئ حساباً جديداً؛ أعد المحاولة أو تواصل مع الدعم.',
  signup: 'تعذر إكمال إعداد الحساب. لا تعاود التسجيل الآن؛ تواصل مع الدعم إذا استمرت المشكلة.',
};

export function parseSupabaseError(error) {
  if (!error || typeof error !== 'object') return messages.generic;
  const code = String(error.code || '').toLowerCase();
  const message = String(error.message || '').toLowerCase();
  if (['invalid_credentials', 'invalid_login_credentials'].includes(code)) return messages.credentials;
  if (code === 'email_not_confirmed') return messages.confirmation;
  if (code === '42501') return 'ليس لديك الصلاحيات الكافية لتنفيذ هذا الإجراء وفقاً لسياسات الأمان.';
  if (code === 'cleanup_failed') return 'فشل إرسال التقدم وفشل تنظيف ملف الدليل المرفوع. تواصل مع الدعم قبل إعادة المحاولة.';
  if (code === '23503') return 'تعذر حفظ البيانات لأن السجل المرتبط غير موجود أو لم يعد متاحاً.';
  if (code === '23502') return 'يرجى استكمال الحقول المطلوبة ثم المحاولة مرة أخرى.';
  if (code === '23514') return 'البيانات المدخلة لا تطابق الشروط المحددة.';
  if (code === 'bm001') return 'لا يمكن اعتماد طلب التغيير بعد اكتمال حزمة العمل.';
  if (code === 'bm003') return 'العنصر الذي تحاول الإبلاغ عنه غير متاح أو لا تملك صلاحية الإبلاغ عنه.';
  if (code === 'bm004') return 'يرجى كتابة سبب البلاغ.';
  if (code === 'bm005') return 'لا يمكن تعديل قرار البلاغ بعد إتمامه أو تكرار الانتقال إلى الحالة نفسها.';
  if (code === 'bm006') return 'لديك بالفعل بلاغ قيد المراجعة عن هذا العنصر. يمكنك إرسال بلاغ جديد بعد إغلاق البلاغ السابق.';
  if (code === '23505' || ['user_already_exists', 'email_exists'].includes(code)) {
    return 'تعذر إنشاء الحساب بهذه البيانات. جرّب تسجيل الدخول أو استعادة كلمة المرور.';
  }
  if (code === 'profile_not_found' || code === 'profile_unavailable' || code === 'session_not_found') return messages.profile;
  if (code === 'signup_incomplete' || message.includes('database error saving new user')) return messages.signup;
  if (['over_email_send_rate_limit', 'email_rate_limit_exceeded', '429'].includes(code) || error.status === 429) return messages.rate;
  if (['otp_expired', 'token_expired', 'invalid_token', 'flow_state_expired', 'otp_disabled'].includes(code)) return messages.invalidLink;
  if (error.status === 0 || error.name === 'FetchError' || error.name === 'TypeError') return messages.network;
  return messages.generic;
}

export function getSafeAuthDiagnostic(error) {
  if (!error || typeof error !== 'object') return {};

  const diagnostic = {};
  if (typeof error.name === 'string' && /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(error.name)) {
    diagnostic.name = error.name;
  }
  if (typeof error.code === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(error.code)) {
    diagnostic.code = error.code;
  }
  if (Number.isInteger(error.status) && error.status >= 0 && error.status <= 999) {
    diagnostic.status = error.status;
  }

  return diagnostic;
}
