import React, { useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { BUCKETS, storageService } from '../../services/storage/storageService';
import { parseSupabaseError } from '../../utils/errors';

const SIGNED_URL_SECONDS = 300;

const DOCUMENT_TYPE_LABELS = {
  commercial_register: 'السجل التجاري',
  tax_card: 'البطاقة الضريبية',
  syndicate_id: 'بطاقة النقابة',
  id_card: 'بطاقة الهوية',
  insurance_certificate: 'شهادة التأمين',
  other: 'مستند آخر',
};

const DOC_STATUS_LABELS = { pending: 'قيد المراجعة', approved: 'معتمد', rejected: 'مرفوض' };
const DOC_STATUS_VARIANTS = { pending: 'warning', approved: 'success', rejected: 'danger' };

function formatSize(bytes) {
  if (bytes == null) return '';
  const mb = Number(bytes) / (1024 * 1024);
  if (mb >= 1) return `${mb.toLocaleString('ar-EG', { maximumFractionDigits: 1 })} م.ب`;
  return `${Math.max(1, Math.round(Number(bytes) / 1024)).toLocaleString('ar-EG')} ك.ب`;
}

function DocumentItem({ doc }) {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handlePrepare = async () => {
    setLoading(true);
    setError('');
    try {
      const signed = await storageService.createSignedUrl(
        BUCKETS.VERIFICATION_DOCS,
        doc.file_path,
        SIGNED_URL_SECONDS,
      );
      setUrl(signed);
    } catch (err) {
      setError(parseSupabaseError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <li className="rounded-md bg-gray-50 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium text-gray-900">
            {DOCUMENT_TYPE_LABELS[doc.document_type] || 'مستند'}
          </p>
          <p className="text-xs text-gray-500 truncate">
            {doc.file_name}
            {doc.file_size_bytes != null && ` • ${formatSize(doc.file_size_bytes)}`}
          </p>
        </div>
        <Badge variant={DOC_STATUS_VARIANTS[doc.verification_status] || 'default'}>
          {DOC_STATUS_LABELS[doc.verification_status] || 'غير معروف'}
        </Badge>
      </div>

      <div className="mt-2">
        {url ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-medium text-brand-700 hover:underline"
          >
            فتح المستند (الرابط صالح 5 دقائق)
          </a>
        ) : (
          <Button size="sm" variant="outline" onClick={handlePrepare} loading={loading}>
            تجهيز المستند للفتح
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {error}
        </p>
      )}
    </li>
  );
}

export function VerificationDocumentsList({ documents }) {
  const list = Array.isArray(documents) ? documents : [];
  if (list.length === 0) {
    return <p className="text-sm text-gray-500">لم يرفع المقاول أي مستندات بعد.</p>;
  }
  return (
    <ul className="space-y-2">
      {list.map((doc) => (
        <DocumentItem key={doc.id} doc={doc} />
      ))}
    </ul>
  );
}