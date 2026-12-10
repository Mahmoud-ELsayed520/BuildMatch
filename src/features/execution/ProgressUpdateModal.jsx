import React, { useState } from 'react';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { BUCKETS, validateStorageFile } from '../../services/storage/storageService';

const MAX_BYTES = 15 * 1024 * 1024;
const FILE_ERROR =
  'الصور المسموحة بصيغة JPEG أو PNG أو WEBP وبحجم أقل من 15 ميجابايت.';

function findInvalidFile(files) {
  return files.find((file) => {
    if (file.size >= MAX_BYTES) return true;
    try {
      validateStorageFile(BUCKETS.PROGRESS_PHOTOS, file);
      return false;
    } catch {
      return true;
    }
  });
}

export function ProgressUpdateModal({ isOpen, onClose, onSubmit, submitting = false }) {
  const [notes, setNotes] = useState('');
  const [percentage, setPercentage] = useState('');
  const [files, setFiles] = useState([]);
  const [errors, setErrors] = useState({});

  const handleClose = () => {
    if (submitting) return;
    onClose();
  };

  const handleFiles = (event) => {
    const selected = Array.from(event.target.files || []);
    const invalid = findInvalidFile(selected);
    if (invalid) {
      setFiles([]);
      setErrors((prev) => ({ ...prev, files: `${invalid.name}: ${FILE_ERROR}` }));
      return;
    }
    setFiles(selected);
    setErrors((prev) => ({ ...prev, files: '' }));
  };

  const handleSubmit = () => {
    const next = {};
    const trimmed = notes.trim();
    const value = Number(percentage);
    if (!trimmed) next.notes = 'يرجى كتابة ملاحظات التقدم.';
    if (percentage.trim() === '' || !Number.isInteger(value) || value < 0 || value > 100) {
      next.percentage = 'يرجى إدخال نسبة صحيحة من 0 إلى 100.';
    }
    if (errors.files) next.files = errors.files;
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    onSubmit({ notes: trimmed, percentage: value, files });
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="إضافة تحديث تقدم">
      <div className="space-y-4" dir="rtl">
        <div>
          <label htmlFor="progress-notes" className="block text-sm font-medium text-gray-700 mb-1">
            ملاحظات التقدم
          </label>
          <textarea
            id="progress-notes"
            rows={4}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg shadow-sm placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500"
            placeholder="اشرح ما تم تنفيذه في هذه المرحلة"
          />
          {errors.notes && <p className="mt-1 text-xs text-red-600 font-medium">{errors.notes}</p>}
        </div>

        <Input
          label="نسبة الإنجاز (من 0 إلى 100)"
          name="percentage"
          type="number"
          min="0"
          max="100"
          value={percentage}
          onChange={(e) => setPercentage(e.target.value)}
          error={errors.percentage}
        />

        <div>
          <label htmlFor="progress-photos-input" className="block text-sm font-medium text-gray-700 mb-1">
            صور الموقع (اختياري)
          </label>
          <input
            id="progress-photos-input"
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFiles}
            className="block w-full text-sm text-gray-600"
          />
          {files.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs text-gray-600">
              {files.map((file) => (
                <li key={`${file.name}-${file.size}`}>{file.name}</li>
              ))}
            </ul>
          )}
          {errors.files && <p className="mt-1 text-xs text-red-600 font-medium">{errors.files}</p>}
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={handleClose} disabled={submitting}>
            إلغاء
          </Button>
          <Button onClick={handleSubmit} loading={submitting}>
            حفظ التحديث
          </Button>
        </div>
      </div>
    </Modal>
  );
}