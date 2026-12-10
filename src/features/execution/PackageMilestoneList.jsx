import React from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { MILESTONE_STATUS } from '../../constants/statuses';
import {
  getMilestoneStatusLabel,
  getMilestoneStatusVariant,
  summarizeMilestones,
} from './executionStatus';
import { ProgressUpdatesList } from './ProgressUpdatesList';

export function PackageMilestoneList({
  milestones,
  getActions = () => [],
  busyMilestoneId = null,
  actionsDisabled = false,
  onAction = () => {},
  canAddUpdate = () => false,
  onAddUpdate = () => {},
}) {
  const { total, approved, items } = summarizeMilestones(milestones);

  if (total === 0) {
    return <p className="text-sm text-gray-500">لم يتم تحديد مراحل التنفيذ بعد.</p>;
  }

  return (
    <div className="space-y-4">
      <div>
        <div
          className="flex gap-1"
          role="img"
          aria-label={`${approved} من ${total} مراحل معتمدة`}
        >
          {items.map((m) => (
            <div
              key={m.id}
              className={
                m.status === MILESTONE_STATUS.APPROVED
                  ? 'h-2 flex-1 rounded-full bg-emerald-500'
                  : 'h-2 flex-1 rounded-full bg-gray-200'
              }
            />
          ))}
        </div>
        <p className="mt-2 text-xs text-gray-600">
          {approved} من {total} مراحل معتمدة
        </p>
      </div>

      <ol className="space-y-3">
        {items.map((m) => {
          const actions = getActions(m);
          const showAddUpdate = canAddUpdate(m);
          const disabled = busyMilestoneId != null || actionsDisabled;
          return (
            <li key={m.id} className="rounded-lg border border-gray-200 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-gray-900">
                    {m.sequence_order}. {m.title}
                  </p>
                  {m.description && (
                    <p className="mt-1 text-sm text-gray-600">{m.description}</p>
                  )}
                </div>
                <Badge variant={getMilestoneStatusVariant(m.status)}>
                  {getMilestoneStatusLabel(m.status)}
                </Badge>
              </div>

              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
                {m.payment_percentage != null && (
                  <span>نسبة الدفعة: {Number(m.payment_percentage).toLocaleString('ar-EG')}%</span>
                )}
                {m.due_date && (
                  <span>الموعد المستهدف: {new Date(m.due_date).toLocaleDateString('ar-EG')}</span>
                )}
              </div>

              {m.status === MILESTONE_STATUS.REWORK_REQUIRED && m.rework_notes && (
                <p className="mt-2 rounded-md bg-red-50 p-2 text-xs text-red-700">
                  ملاحظات إعادة العمل: {m.rework_notes}
                </p>
              )}

              {(actions.length > 0 || showAddUpdate) && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {showAddUpdate && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={disabled}
                      onClick={() => onAddUpdate(m)}
                    >
                      إضافة تحديث تقدم
                    </Button>
                  )}
                  {actions.map((action) => (
                    <Button
                      key={action.key}
                      size="sm"
                      variant={action.variant}
                      disabled={disabled}
                      loading={busyMilestoneId === m.id}
                      onClick={() => onAction(m, action)}
                    >
                      {action.label}
                    </Button>
                  ))}
                </div>
              )}

              <ProgressUpdatesList updates={m.progress_updates} />
            </li>
          );
        })}
      </ol>
    </div>
  );
}