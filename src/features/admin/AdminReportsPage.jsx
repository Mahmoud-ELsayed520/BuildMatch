import React, { useCallback, useEffect, useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Spinner } from '../../components/ui/Spinner';
import { adminService } from '../../services/api/adminService';
import { parseSupabaseError } from '../../utils/errors';

const PAGE_SIZE = 20;

const REPORT_STATUS_LABELS = {
  pending: 'معلق',
  investigating: 'قيد التحقيق',
  resolved: 'تمت المعالجة',
  dismissed: 'مرفوض',
};

const REPORTED_TYPE_LABELS = {
  project: 'مشروع',
  contractor: 'مقاول',
  proposal: 'عرض',
  review: 'تقييم',
  user: 'مستخدم',
};

function ReportPagination({ page, total, onPage }) {
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-between border-t border-foundation-border pt-4">
      <p className="text-xs text-foundation-secondary">الصفحة {page} من {totalPages}</p>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>السابق</Button>
        <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>التالي</Button>
      </div>
    </div>
  );
}

function isValidReportTransition(currentStatus, nextStatus) {
  if (currentStatus === 'pending') {
    return ['investigating', 'resolved', 'dismissed'].includes(nextStatus);
  }
  if (currentStatus === 'investigating') {
    return ['resolved', 'dismissed'].includes(nextStatus);
  }
  return false;
}

export function AdminReportsPage() {
  const [reports, setReports] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [savingId, setSavingId] = useState(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const result = await adminService.getReports({
        status: statusFilter,
        search,
        page,
        pageSize: PAGE_SIZE,
      });
      setReports(result.reports);
      setTotal(result.total);
      setDrafts({});
    } catch (error) {
      setLoadError(parseSupabaseError(error));
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const updateDraft = (report, values) => {
    setDrafts((current) => {
      const existing = current[report.id] || {
        status: report.status,
        adminNotes: report.admin_notes || '',
      };
      return { ...current, [report.id]: { ...existing, ...values } };
    });
    setActionError('');
    setActionSuccess('');
  };

  const saveReport = async (report) => {
    if (savingId) return;
    const draft = drafts[report.id] || {
      status: report.status,
      adminNotes: report.admin_notes || '',
    };
    if (draft.status === report.status) {
      setActionError('يجب تغيير حالة البلاغ حتى يتم حفظ الملاحظات المرتبطة بقرار مبرر.');
      return;
    }
    if (!isValidReportTransition(report.status, draft.status)) {
      setActionError('الانتقال المطلوب لحالة البلاغ غير مسموح.');
      return;
    }
    setSavingId(report.id);
    setActionError('');
    setActionSuccess('');
    try {
      await adminService.updateReport(report.id, draft);
      await loadReports();
      setDrafts((current) => {
        const next = { ...current };
        delete next[report.id];
        return next;
      });
      setActionSuccess('تم حفظ تحديث البلاغ.');
    } catch (error) {
      setActionError(parseSupabaseError(error));
    } finally {
      setSavingId(null);
    }
  };

  const changeFilter = (setValue, value) => {
    setValue(value);
    setPage(1);
    setDrafts({});
    setActionError('');
    setActionSuccess('');
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">بلاغات المستخدمين</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-[1fr_220px]">
          <div>
            <label htmlFor="admin-report-search" className="mb-1 block text-sm font-medium text-foundation-text">
              البحث في سبب البلاغ
            </label>
            <input
              id="admin-report-search"
              value={search}
              onChange={(event) => changeFilter(setSearch, event.target.value)}
              className="w-full rounded-[4px] border border-foundation-border bg-foundation-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-foundation-primary"
            />
          </div>
          <div>
            <label htmlFor="admin-report-status" className="mb-1 block text-sm font-medium text-foundation-text">
              الحالة
            </label>
            <select
              id="admin-report-status"
              value={statusFilter}
              onChange={(event) => changeFilter(setStatusFilter, event.target.value)}
              className="w-full rounded-[4px] border border-foundation-border bg-foundation-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-foundation-primary"
            >
              <option value="">كل الحالات</option>
              {Object.entries(REPORT_STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
        </div>

        {actionSuccess && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{actionSuccess}</p>}
        {actionError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{actionError}</p>}

        {loading ? (
          <div className="flex justify-center py-12"><Spinner /></div>
        ) : loadError ? (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <p>{loadError}</p>
            <Button className="mt-3" size="sm" variant="outline" onClick={loadReports}>إعادة المحاولة</Button>
          </div>
        ) : reports.length === 0 ? (
          <p className="py-10 text-center text-sm text-foundation-secondary">لا توجد بلاغات مطابقة.</p>
        ) : (
          <>
            <div className="divide-y divide-foundation-border">
              {reports.map((report) => {
                const draft = drafts[report.id] || {
                  status: report.status,
                  adminNotes: report.admin_notes || '',
                };
                const statusChanged = draft.status !== report.status;
                const canSave = statusChanged
                  && isValidReportTransition(report.status, draft.status)
                  && !['resolved', 'dismissed'].includes(report.status);
                const isTerminal = ['resolved', 'dismissed'].includes(report.status);
                return (
                  <article key={report.id} className="space-y-4 py-5">
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={report.status === 'pending' ? 'warning' : 'brand'}>
                            {REPORT_STATUS_LABELS[report.status] || report.status}
                          </Badge>
                          <span className="text-sm font-semibold text-foundation-text">
                            بلاغ عن {REPORTED_TYPE_LABELS[report.reported_type] || report.reported_type}
                          </span>
                        </div>
                        <p className="text-sm leading-relaxed text-foundation-secondary">{report.reason}</p>
                        <p className="break-all text-xs text-foundation-secondary">
                          الهدف: {report.reported_id} • المبلّغ: {report.reporter?.full_name || 'اسم غير متاح'}
                        </p>
                        <time className="block text-xs text-foundation-secondary" dateTime={report.created_at}>
                          {report.created_at ? new Date(report.created_at).toLocaleString('ar-EG') : 'وقت غير متاح'}
                        </time>
                      </div>
                      <label className="min-w-40 text-sm font-medium text-foundation-text">
                        حالة البلاغ
                        <select
                          aria-label={`حالة البلاغ ${report.id}`}
                          value={draft.status}
                          onChange={(event) => updateDraft(report, { status: event.target.value })}
                          disabled={['resolved', 'dismissed'].includes(report.status)}
                          className="mt-1 w-full rounded-[4px] border border-foundation-border bg-foundation-surface px-3 py-2 text-sm"
                        >
                          {report.status === 'pending' && (
                            <>
                              <option value="pending">معلق</option>
                              <option value="investigating">قيد التحقيق</option>
                              <option value="resolved">تمت المعالجة</option>
                              <option value="dismissed">مرفوض</option>
                            </>
                          )}
                          {report.status === 'investigating' && (
                            <>
                              <option value="investigating">قيد التحقيق</option>
                              <option value="resolved">تمت المعالجة</option>
                              <option value="dismissed">مرفوض</option>
                            </>
                          )}
                          {['resolved', 'dismissed'].includes(report.status) && (
                            <option value={report.status}>{REPORT_STATUS_LABELS[report.status]}</option>
                          )}
                        </select>
                      </label>
                    </div>
                    <label className="block text-sm font-medium text-foundation-text">
                      ملاحظات الإدارة
                      <textarea
                        rows={3}
                        value={draft.adminNotes}
                        onChange={(event) => updateDraft(report, { adminNotes: event.target.value })}
                        disabled={isTerminal}
                        className="mt-1 w-full rounded-[4px] border border-foundation-border bg-foundation-surface px-3 py-2 text-sm leading-[23px] disabled:cursor-not-allowed disabled:bg-foundation-muted"
                      />
                    </label>
                    {!isTerminal && !statusChanged && (
                      <p className="text-xs text-foundation-secondary">
                        تغيير الحالة مطلوب لحفظ الملاحظات المرتبطة بقرار البلاغ.
                      </p>
                    )}
                    {isTerminal && (
                      <p className="text-xs text-foundation-secondary">
                        البلاغ في حالة نهائية ولا يمكن تعديل حالته أو ملاحظاته.
                      </p>
                    )}
                    <div className="flex justify-end">
                      <Button
                        size="sm"
                        disabled={!canSave || Boolean(savingId)}
                        loading={savingId === report.id}
                        onClick={() => saveReport(report)}
                      >
                        حفظ التحديث
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
            <ReportPagination
              page={page}
              total={total}
              onPage={(nextPage) => { setPage(nextPage); setDrafts({}); }}
            />
          </>
        )}
      </CardContent>
    </Card>
  );
}
