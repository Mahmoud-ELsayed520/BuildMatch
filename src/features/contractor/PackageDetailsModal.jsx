import React from 'react';
import { Link } from 'react-router-dom';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { ROUTES } from '../../constants/routes';
import { formatCurrency } from '../../utils/formatters';
import { SPECIALIZATION_LABELS } from './contractorProfileSchema';
import { CONSTRUCTION_TYPE_LABELS } from './packageDiscovery';
import { ReportButton } from '../../components/common/ReportButton';

function Field({ label, children }) {
  return (
    <div>
      <div className="text-xs text-gray-400">{label}</div>
      <div className="text-sm text-gray-800 mt-0.5">{children}</div>
    </div>
  );
}

export function PackageDetailsModal({ item, isOpen, onClose, applyState, onApply }) {
  if (!item) return null;
  const { project } = item;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={item.title}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="brand">{SPECIALIZATION_LABELS[item.category] || item.category}</Badge>
          {item.status === 'under_review' && <Badge variant="warning">قيد مراجعة العروض</Badge>}
        </div>

        <div className="grid grid-cols-2 gap-3 rounded-lg bg-gray-50 p-3">
          <Field label="الميزانية التقديرية">
            {item.estimated_budget ? formatCurrency(item.estimated_budget) : 'غير محددة'}
          </Field>
          <Field label="المدة المستهدفة">
            {item.target_duration_days ? `${item.target_duration_days} يوم` : 'غير محددة'}
          </Field>
        </div>

        <Field label="وصف الحزمة">
          <p className="whitespace-pre-line">{item.description}</p>
        </Field>
        <Field label="نطاق الأعمال">
          <p className="whitespace-pre-line">{item.scope_of_work}</p>
        </Field>

        <div className="border-t border-gray-100 pt-3">
          <div className="text-xs font-semibold text-gray-500 mb-2">بيانات المشروع</div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="المشروع">{project.title}</Field>
            <Field label="الموقع">{[project.city, project.district].filter(Boolean).join(' - ')}</Field>
            <Field label="مساحة الأرض">{project.land_area_sqm ? `${project.land_area_sqm} م²` : '—'}</Field>
            <Field label="عدد الأدوار">{project.floors_count ?? '—'}</Field>
            <Field label="نوع البناء">
              {CONSTRUCTION_TYPE_LABELS[project.construction_type] || project.construction_type || '—'}
            </Field>
          </div>
          <div className="mt-3">
            <ReportButton
              key={project.id}
              reportedType="project"
              reportedId={project.id}
              label="الإبلاغ عن المشروع"
            />
          </div>
        </div>

        {applyState === 'unverified' && (
          <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            تقديم العروض يتطلب حساباً موثقاً.{' '}
            <Link to={ROUTES.CONTRACTOR_PROFILE} className="font-semibold underline">أكمل التوثيق من ملفك المهني</Link>
          </div>
        )}
        {applyState === 'already' && (
          <div role="status" className="rounded-lg border border-brand-200 bg-brand-50 p-3 text-xs text-brand-700">
            لديك عرض قائم على هذه الحزمة.{' '}
            <Link to={ROUTES.CONTRACTOR_PROPOSALS} className="font-semibold underline">تابعه من صفحة عروضي</Link>
          </div>
        )}
        {applyState === 'context-unavailable' && (
          <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            تعذر التحقق من حالة حسابك أو العروض السابقة. حدّث الصفحة أو أعد المحاولة قبل تقديم عرض.
          </div>
        )}

        <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>إغلاق</Button>
          {applyState !== 'hidden' && (
            <Button type="button" variant="primary" size="sm" disabled={applyState !== 'ready'} onClick={() => onApply(item)}>
              تقديم عرض
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
