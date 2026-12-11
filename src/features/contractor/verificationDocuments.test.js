import { describe, it, expect } from 'vitest';
import { formatFileSize, getUploadErrorMessage, DOCUMENT_TYPE_LABELS, DOCUMENT_STATUS_UI } from './verificationDocuments';

describe('verificationDocuments helpers', () => {
  it('has an Arabic label for every document type and status', () => {
    ['commercial_register', 'tax_card', 'syndicate_id', 'id_card', 'insurance_certificate', 'other'].forEach((type) => {
      expect(DOCUMENT_TYPE_LABELS[type]).toBeTruthy();
    });
    ['pending', 'approved', 'rejected'].forEach((status) => {
      expect(DOCUMENT_STATUS_UI[status].label).toBeTruthy();
    });
  });

  it('formats file sizes', () => {
    expect(formatFileSize(0)).toBe('');
    expect(formatFileSize(500)).toBe('1 ك.ب');
    expect(formatFileSize(2 * 1024 * 1024)).toBe('2.0 م.ب');
  });

  it('translates storage validation errors to Arabic', () => {
    expect(getUploadErrorMessage(new Error('This file type is not allowed for the selected bucket.'))).toContain('نوع الملف');
    expect(getUploadErrorMessage(new Error('File exceeds the 10 MiB limit.'))).toContain('10 ميجابايت');
  });

  it('falls back to the shared Supabase error parser', () => {
    expect(getUploadErrorMessage({ code: '42501' })).toContain('الصلاحيات');
  });
});
