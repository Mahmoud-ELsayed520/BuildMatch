import { parseSupabaseError } from '../../utils/errors';

// Arabic labels for verification_documents.document_type
export const DOCUMENT_TYPE_LABELS = {
  commercial_register: 'السجل التجاري',
  tax_card: 'البطاقة الضريبية',
  syndicate_id: 'كارنيه النقابة',
  id_card: 'بطاقة الرقم القومي',
  insurance_certificate: 'شهادة التأمين',
  other: 'مستند آخر',
};

// Arabic labels + Badge variants for verification_documents.verification_status
export const DOCUMENT_STATUS_UI = {
  pending: { label: 'قيد المراجعة', variant: 'warning' },
  approved: { label: 'معتمد', variant: 'success' },
  rejected: { label: 'مرفوض', variant: 'danger' },
};

// Mirrors the verification-docs bucket rules in storageService (PDF/JPG/PNG, max 10 MiB).
export const ACCEPTED_FILE_TYPES = 'application/pdf,image/jpeg,image/png';

export function formatFileSize(bytes) {
  const size = Number(bytes);
  if (!Number.isFinite(size) || size <= 0) return '';
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} ك.ب`;
  return `${(size / (1024 * 1024)).toFixed(1)} م.ب`;
}

// storageService throws plain English Errors for client-side validation; show Arabic instead.
export function getUploadErrorMessage(err) {
  const message = String(err?.message || '');
  if (message.includes('not allowed')) return 'نوع الملف غير مسموح. المسموح: PDF أو JPG أو PNG فقط.';
  if (message.includes('exceeds')) return 'حجم الملف أكبر من الحد المسموح (10 ميجابايت).';
  if (message.includes('Unsupported verification document type')) return 'نوع المستند غير مدعوم.';
  return parseSupabaseError(err);
}
