import React, { useRef, useState } from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { useNotification } from '../../context/NotificationContext';
import { contractorService, VERIFICATION_DOCUMENT_TYPES } from '../../services/api/contractorService';
import { BUCKETS, validateStorageFile } from '../../services/storage/storageService';
import { formatDate } from '../../utils/formatters';
import { AlertCircle, Eye, FileText, Upload } from 'lucide-react';
import {
  ACCEPTED_FILE_TYPES,
  DOCUMENT_STATUS_UI,
  DOCUMENT_TYPE_LABELS,
  formatFileSize,
  getUploadErrorMessage,
} from './verificationDocuments';

export function VerificationDocumentsCard({ userId, documents, verificationStatus, onDocumentUploaded }) {
  const { showNotification } = useNotification();
  const fileInputRef = useRef(null);
  const [documentType, setDocumentType] = useState(VERIFICATION_DOCUMENT_TYPES[0]);
  const [uploading, setUploading] = useState(false);
  const [openingId, setOpeningId] = useState(null);
  const [error, setError] = useState('');
  const verificationLocked = verificationStatus === 'approved';

  const handleFileChange = async (event) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file || uploading) return;
    setError('');

    try {
      validateStorageFile(BUCKETS.VERIFICATION_DOCS, file);
    } catch (err) {
      setError(getUploadErrorMessage(err));
      input.value = '';
      return;
    }

    setUploading(true);
    try {
      const uploaded = await contractorService.uploadVerificationDocument(userId, documentType, file);
      onDocumentUploaded(uploaded);
      showNotification('تم رفع المستند وهو الآن قيد المراجعة', 'success');
    } catch (err) {
      setError(getUploadErrorMessage(err));
    } finally {
      setUploading(false);
      input.value = '';
    }
  };

  const openDocument = async (doc) => {
    setError('');
    setOpeningId(doc.id);
    try {
      const url = await contractorService.getVerificationDocumentUrl(doc.file_path);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(getUploadErrorMessage(err));
    } finally {
      setOpeningId(null);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <CardTitle className="text-base">مستندات التوثيق المرفوعة</CardTitle>
        <div className="flex items-center gap-2">
          <select
            aria-label="نوع المستند"
            className="rounded-lg border border-gray-300 px-2 py-1.5 text-xs disabled:opacity-50"
            value={documentType}
            disabled={uploading}
            onChange={(event) => setDocumentType(event.target.value)}
          >
            {VERIFICATION_DOCUMENT_TYPES.map((type) => (
              <option key={type} value={type}>{DOCUMENT_TYPE_LABELS[type] || type}</option>
            ))}
          </select>
          <Button
            variant="outline"
            size="sm"
            loading={uploading}
            disabled={verificationLocked}
            title={verificationLocked ? 'التوثيق المعتمد لا يحتاج رفع مستندات إضافية.' : undefined}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="w-4 h-4 ml-1" />
            رفع مستند جديد
          </Button>
          <input
            ref={fileInputRef}
            className="hidden"
            type="file"
            accept={ACCEPTED_FILE_TYPES}
            aria-label="اختيار ملف المستند"
            onChange={handleFileChange}
          />
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <p className="text-xs text-gray-500">
          الصيغ المسموحة: PDF أو JPG أو PNG بحد أقصى 10 ميجابايت. المستندات خاصة ولا يطّلع عليها إلا أنت وإدارة المنصة.
        </p>

        {verificationStatus === 'rejected' && (
          <div role="status" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            تم رفض طلب التوثيق. ارفع مستندات مصححة لتُراجع من إدارة المنصة.
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {documents.length === 0 ? (
          <div className="p-6 text-center text-sm text-gray-500 border border-dashed border-gray-200 rounded-lg">
            <AlertCircle className="w-6 h-6 mx-auto mb-2 text-gray-400" />
            لم يتم رفع مستندات توثيق حتى الآن (سجل تجاري، بطاقة ضريبية، أو كارنيه النقابة).
          </div>
        ) : (
          <ul className="divide-y divide-gray-100">
            {documents.map((doc) => {
              const status = DOCUMENT_STATUS_UI[doc.verification_status] || DOCUMENT_STATUS_UI.pending;
              const size = formatFileSize(doc.file_size_bytes);
              return (
                <li key={doc.id} className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-sm">
                  <div className="flex items-start gap-3 min-w-0">
                    <FileText className="w-5 h-5 mt-0.5 text-gray-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium text-gray-900">
                        {DOCUMENT_TYPE_LABELS[doc.document_type] || doc.document_type}
                      </div>
                      <div dir="auto" className="text-xs text-gray-500 truncate">{doc.file_name}</div>
                      <div className="text-xs text-gray-400">
                        {[size, formatDate(doc.uploaded_at)].filter(Boolean).join(' • ')}
                      </div>
                      {doc.verification_status === 'rejected' && doc.notes && (
                        <div className="mt-1 text-xs text-red-700">سبب الرفض: {doc.notes}</div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={status.variant}>{status.label}</Badge>
                    <Button size="sm" variant="ghost" loading={openingId === doc.id} onClick={() => openDocument(doc)}>
                      <Eye className="w-4 h-4 ml-1" />
                      عرض
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
