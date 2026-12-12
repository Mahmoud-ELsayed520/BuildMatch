import React from 'react';
import { Link, generatePath } from 'react-router-dom';
import { ChevronLeft, Hammer } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { ROUTES } from '../../constants/routes';
import { MILESTONE_STATUS } from '../../constants/statuses';
import {
  getPackageStatusLabel,
  getPackageStatusVariant,
  summarizeMilestones,
} from './executionStatus';

export function ExecutionPackageCard({ pkg }) {
  const { total, approved, items } = summarizeMilestones(pkg.milestones);
  const detailPath = generatePath(ROUTES.EXECUTION_PACKAGE, { packageId: pkg.id });

  return (
    <Link
      to={detailPath}
      className="block rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2"
    >
      <Card className="hover:border-brand-300 hover:shadow-md transition-shadow">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 bg-amber-50 text-amber-600 rounded-lg shrink-0">
              <Hammer className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-gray-900 truncate">{pkg.title}</h3>
              <p className="text-sm text-gray-500 truncate">
                {pkg.project?.title || 'مشروع غير محدد'}
              </p>
            </div>
          </div>
          <Badge variant={getPackageStatusVariant(pkg.status)}>
            {getPackageStatusLabel(pkg.status)}
          </Badge>
        </div>

        <div className="mt-4">
          {total === 0 ? (
            <p className="text-xs text-gray-500">لم يتم تحديد مراحل التنفيذ بعد.</p>
          ) : (
            <>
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
            </>
          )}
        </div>

        <div className="mt-4 flex items-center text-sm font-medium text-brand-700">
          فتح مساحة المتابعة
          <ChevronLeft className="w-4 h-4 mr-1" />
        </div>
      </Card>
    </Link>
  );
}
