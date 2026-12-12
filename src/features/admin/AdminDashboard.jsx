import React, { useCallback, useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Activity,
  Building2,
  CheckCircle2,
  Flag,
  FolderKanban,
  Search,
  ScrollText,
  ShieldCheck,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { PageHeader } from '../../components/common/PageHeader';
import { ConfirmDialog } from '../landowner/ConfirmDialog';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Spinner } from '../../components/ui/Spinner';
import { ROUTES } from '../../constants/routes';
import { adminService } from '../../services/api/adminService';
import { BUCKETS, storageService } from '../../services/storage/storageService';
import { parseSupabaseError } from '../../utils/errors';
import { DOCUMENT_TYPE_LABELS } from '../contractor/verificationDocuments';
import { formatArea, formatCurrency } from '../../utils/formatters';
import { AdminReportsPage } from './AdminReportsPage';

const PAGE_SIZE = 20;

const ROLE_LABELS = {
  landowner: 'مالك مشروع',
  contractor: 'مقاول',
  admin: 'مدير منصة',
};

const PROJECT_STATUS_LABELS = {
  draft: 'مسودة',
  open_for_proposals: 'مفتوح للعروض',
  under_review: 'قيد المراجعة',
  partially_assigned: 'مسند جزئيًا',
  assigned: 'تم الإسناد',
  in_progress: 'قيد التنفيذ',
  completed: 'مكتمل',
  cancelled: 'ملغي',
  closed: 'مغلق',
};

const ADMIN_ACTIVITY_LABELS = {
  ADMIN_VERIFY_CONTRACTOR: 'سُجّل قرار توثيق مقاول.',
  ADMIN_RESOLVE_REPORT: 'سُجّل تحديث حالة بلاغ.',
};

const tabs = [
  { path: ROUTES.ADMIN_DASHBOARD, label: 'نظرة عامة', icon: Activity },
  { path: ROUTES.ADMIN_VERIFICATIONS, label: 'التوثيق', icon: UserCheck },
  { path: ROUTES.ADMIN_USERS, label: 'المستخدمون', icon: Users },
  { path: ROUTES.ADMIN_PROJECTS, label: 'المشاريع', icon: FolderKanban },
  { path: ROUTES.ADMIN_REPORTS, label: 'البلاغات', icon: Flag },
  { path: ROUTES.ADMIN_AUDIT_LOGS, label: 'سجل التدقيق', icon: ScrollText },
];

function redactAuditDetails(details) {
  if (!details || typeof details !== 'object') return 'لا توجد بيانات إضافية';
  const secretKeys = /(password|token|secret|credential|url|signed|authorization|cookie)/i;
  const safe = Object.fromEntries(
    Object.entries(details).filter(([key]) => !secretKeys.test(key)),
  );
  return Object.keys(safe).length ? JSON.stringify(safe, null, 2) : 'تمت إزالة البيانات الحساسة';
}

function Pagination({ page, total, onPage }) {
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-between border-t border-gray-100 pt-4">
      <p className="text-xs text-gray-500">الصفحة {page} من {totalPages}</p>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>السابق</Button>
        <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>التالي</Button>
      </div>
    </div>
  );
}

export function AdminDashboard() {
  const location = useLocation();
  const activePath = location.pathname;
  const [stats, setStats] = useState(null);
  const [verifications, setVerifications] = useState([]);
  const [users, setUsers] = useState([]);
  const [projects, setProjects] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [statsError, setStatsError] = useState('');
  const [verificationError, setVerificationError] = useState('');
  const [actionError, setActionError] = useState('');
  const [documentError, setDocumentError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [busyContractorId, setBusyContractorId] = useState(null);
  const [openingDocumentId, setOpeningDocumentId] = useState(null);
  const [decisionTarget, setDecisionTarget] = useState(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [verificationFilter, setVerificationFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [userPage, setUserPage] = useState(1);
  const [userTotal, setUserTotal] = useState(0);
  const [projectPage, setProjectPage] = useState(1);
  const [projectTotal, setProjectTotal] = useState(0);
  const [logPage, setLogPage] = useState(1);
  const [logTotal, setLogTotal] = useState(0);
  const [selectedProject, setSelectedProject] = useState(null);
  const [selectedProjectLoading, setSelectedProjectLoading] = useState(false);
  const [selectedUser, setSelectedUser] = useState(null);
  const [selectedUserLoading, setSelectedUserLoading] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setStatsError('');
    setVerificationError('');
    const [statsResult, verificationsResult] = await Promise.allSettled([
      adminService.getPlatformStats(),
      adminService.getPendingVerifications(),
    ]);
    if (statsResult.status === 'fulfilled') {
      setStats(statsResult.value);
    } else {
      setStats(null);
      setStatsError(parseSupabaseError(statsResult.reason));
    }
    if (verificationsResult.status === 'fulfilled') {
      setVerifications(verificationsResult.value);
    } else {
      setVerifications([]);
      setVerificationError(parseSupabaseError(verificationsResult.reason));
    }
    setLoading(false);
  }, []);

  const loadVerificationQueue = useCallback(async () => {
    setLoading(true);
    setVerificationError('');
    try {
      setVerifications(await adminService.getPendingVerifications());
    } catch (err) {
      setVerifications([]);
      setVerificationError(parseSupabaseError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const result = await adminService.getUsers({
        search,
        role: roleFilter,
        verificationStatus: verificationFilter,
        page: userPage,
        pageSize: PAGE_SIZE,
      });
      setUsers(result.users);
      setUserTotal(result.total);
    } catch (err) {
      setLoadError(parseSupabaseError(err));
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter, verificationFilter, userPage]);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const result = await adminService.getProjects({ search, status: statusFilter, page: projectPage, pageSize: PAGE_SIZE });
      setProjects(result.projects);
      setProjectTotal(result.total);
    } catch (err) {
      setLoadError(parseSupabaseError(err));
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, projectPage]);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const result = await adminService.getAuditLogs({ search, action: actionFilter, page: logPage, pageSize: PAGE_SIZE });
      setLogs(result.logs);
      setLogTotal(result.total);
    } catch (err) {
      setLoadError(parseSupabaseError(err));
    } finally {
      setLoading(false);
    }
  }, [search, actionFilter, logPage]);

  useEffect(() => {
    setSearch('');
    setSelectedUser(null);
    setLoadError('');
    setStatsError('');
    setVerificationError('');
    setActionError('');
    setDocumentError('');
    setActionSuccess('');
  }, [activePath]);

  useEffect(() => {
    if (activePath === ROUTES.ADMIN_DASHBOARD) loadDashboard();
  }, [activePath, loadDashboard]);

  useEffect(() => {
    if (activePath === ROUTES.ADMIN_VERIFICATIONS) loadVerificationQueue();
  }, [activePath, loadVerificationQueue]);

  useEffect(() => {
    if (activePath === ROUTES.ADMIN_USERS) loadUsers();
  }, [activePath, loadUsers]);

  useEffect(() => {
    if (activePath === ROUTES.ADMIN_PROJECTS) loadProjects();
  }, [activePath, loadProjects]);

  useEffect(() => {
    if (activePath === ROUTES.ADMIN_AUDIT_LOGS) loadLogs();
  }, [activePath, loadLogs]);

  const openDocument = async (document, contractorId) => {
    setActionError('');
    setDocumentError('');
    setActionSuccess('');
    const [pathOwner, fileName, ...extraPathSegments] = (document.file_path || '').split('/');
    if (
      pathOwner !== contractorId
      || !fileName
      || !/^[A-Za-z0-9._-]+$/.test(fileName)
      || fileName === '.'
      || fileName === '..'
      || extraPathSegments.length > 0
    ) {
      setDocumentError('تعذر عرض المستند لأن مساره لا يطابق مجلد المقاول أو يحتوي على قيمة غير صالحة.');
      return;
    }
    setOpeningDocumentId(document.id);
    try {
      const url = await storageService.createSignedUrl(BUCKETS.VERIFICATION_DOCS, document.file_path, 300);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setDocumentError(parseSupabaseError(err));
    } finally {
      setOpeningDocumentId(null);
    }
  };

  const verifyContractor = async () => {
    if (!decisionTarget) return;
    if (decisionTarget.decision === 'rejected' && !rejectionReason.trim()) {
      setActionError('يلزم كتابة سبب واضح ومفيد لرفض طلب التوثيق.');
      return;
    }
    setVerifying(true);
    setBusyContractorId(decisionTarget.contractorId);
    setActionError('');
    setActionSuccess('');
    try {
      await adminService.verifyContractor(
        decisionTarget.contractorId,
        decisionTarget.decision,
        decisionTarget.decision === 'rejected' ? rejectionReason.trim() : 'تم اعتماد طلب التوثيق بعد المراجعة',
      );
      setVerifications((current) => current.filter((item) => item.id !== decisionTarget.contractorId));
      setActionSuccess(decisionTarget.decision === 'approved' ? 'تم اعتماد التوثيق بنجاح.' : 'تم رفض طلب التوثيق وتسجيل السبب.');
      setDecisionTarget(null);
      setRejectionReason('');
    } catch (err) {
      setActionError(parseSupabaseError(err));
    } finally {
      setVerifying(false);
      setBusyContractorId(null);
    }
  };

  const openProject = async (projectId) => {
    setSelectedProjectLoading(true);
    setActionError('');
    try {
      setSelectedProject(await adminService.getProjectById(projectId));
    } catch (err) {
      setActionError(parseSupabaseError(err));
    } finally {
      setSelectedProjectLoading(false);
    }
  };

  const openUser = async (userId) => {
    setSelectedUserLoading(true);
    setActionError('');
    try {
      setSelectedUser(await adminService.getUserById(userId));
    } catch (err) {
      setActionError(parseSupabaseError(err));
    } finally {
      setSelectedUserLoading(false);
    }
  };

  const renderTabs = () => (
    <div className="flex gap-2 overflow-x-auto rounded-xl border border-gray-200 bg-white p-2">
      {tabs.map(({ path, label, icon: Icon }) => (
        <NavLink
          key={path}
          to={path}
          end={path === ROUTES.ADMIN_DASHBOARD}
          className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${
            activePath === path ? 'bg-purple-50 text-purple-700' : 'text-gray-600 hover:bg-gray-50'
          }`}
        >
          <Icon className="h-4 w-4" />
          {label}
        </NavLink>
      ))}
    </div>
  );

  const renderOverview = () => (
    <div className="space-y-6">
      {loading ? (
        <div className="flex justify-center py-16"><Spinner size="lg" /></div>
      ) : (
        <>
          {statsError && (
            <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              <span>{statsError}</span>
              <Button size="sm" variant="outline" onClick={loadDashboard}>إعادة المحاولة</Button>
            </div>
          )}
          {stats && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[
                ['حسابات المستخدمين', stats.counts.totalUsers, Users, 'عدد ملفات المستخدمين المسجلة.'],
                ['ملاك المشاريع', stats.counts.totalLandowners, Building2, 'حسابات دورها مالك مشروع.'],
                ['ملفات المقاولين', stats.counts.totalContractors, ShieldCheck, 'سجلات ملفات المقاولين.'],
                ['توثيق معلق', stats.counts.pendingVerifications, UserCheck, 'ملفات مقاولين بانتظار القرار.'],
                ['توثيق معتمد', stats.counts.approvedContractors, CheckCircle2, 'ملفات مقاولين معتمدة.'],
                ['توثيق مرفوض', stats.counts.rejectedVerifications, XCircle, 'ملفات مقاولين مرفوضة.'],
                ['إجمالي المشاريع', stats.counts.totalProjects, FolderKanban, 'كل سجلات المشاريع.'],
                ['تستقبل عروضًا', stats.counts.openProjects, Activity, 'حالتها open_for_proposals.'],
                ['قيد التنفيذ', stats.counts.projectsInProgress, Activity, 'حالتها in_progress.'],
                ['مكتملة', stats.counts.completedProjects, CheckCircle2, 'حالتها completed.'],
                ['بلاغات معلقة', stats.counts.pendingReports, Flag, 'حالتها pending.'],
                ['بلاغات قيد التحقيق', stats.counts.investigatingReports, Flag, 'حالتها investigating.'],
                ['بلاغات معالجة', stats.counts.resolvedReports, CheckCircle2, 'حالتها resolved.'],
                ['بلاغات مرفوضة', stats.counts.dismissedReports, XCircle, 'حالتها dismissed.'],
              ].map(([label, value, Icon, definition]) => (
                <Card key={label} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-gray-500">{label}</p>
                      <p className="mt-1 text-2xl font-bold text-gray-900">{value}</p>
                      <p className="mt-1 text-xs text-gray-500">{definition}</p>
                    </div>
                    <Icon className="h-5 w-5 text-purple-600" />
                  </div>
                </Card>
              ))}
            </div>
          )}
          {stats && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ScrollText className="h-5 w-5 text-purple-600" />
                  آخر نشاط إداري موثق
                </CardTitle>
                <p className="text-xs text-gray-500">
                  يعرض أحدث قرارات توثيق المقاولين وتحديثات البلاغات فقط، وليس سجلًا كاملًا لكل نشاط المنصة.
                </p>
              </CardHeader>
              <CardContent>
                {stats.recentActivity.length === 0 ? (
                  <p className="py-6 text-center text-sm text-gray-500">لا توجد أحداث إدارية موثقة ضمن هذا النطاق.</p>
                ) : (
                  <ul className="divide-y divide-gray-100">
                    {stats.recentActivity.map((event) => (
                      <li key={`${event.action}-${event.createdAt}`} className="py-3">
                        <p className="text-sm font-medium text-gray-800">
                          {ADMIN_ACTIVITY_LABELS[event.action] || 'سُجّل حدث إداري.'}
                        </p>
                        <p className="mt-1 text-xs text-gray-500">
                          {event.actorName || 'مسؤول غير متاح'} • {new Date(event.createdAt).toLocaleString('ar-EG')}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          )}
          {actionSuccess && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{actionSuccess}</div>}
          {renderVerifications()}
        </>
      )}
    </div>
  );

  const renderVerifications = () => (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <UserCheck className="h-5 w-5 text-purple-600" />
          طلبات توثيق المقاولين
        </CardTitle>
      </CardHeader>
      <CardContent>
        {verificationError ? (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <p>{verificationError}</p>
            <Button className="mt-3" size="sm" variant="outline" onClick={loadVerificationQueue}>إعادة المحاولة</Button>
          </div>
        ) : verifications.length === 0 ? (
          <p className="py-8 text-center text-sm text-gray-500">لا توجد طلبات توثيق معلقة حاليًا.</p>
        ) : (
          <div className="divide-y divide-gray-100">
            {verifications.map((item) => (
              <div key={item.id} className="py-4">
                <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
                  <div>
                    <h3 className="text-sm font-bold text-gray-900">{item.business_name || 'مقاول دون اسم تجاري'}</h3>
                    <p className="mt-1 text-xs text-gray-500">
                      {item.profiles?.full_name || 'اسم غير متاح'}
                      {item.profiles?.phone ? ` • ${item.profiles.phone}` : ''}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Badge variant="warning">قيد المراجعة</Badge>
                      <span className="text-xs text-gray-400">{item.verification_documents?.length || 0} مستند</span>
                    </div>
                    {item.verification_documents?.length > 0 && (
                      <ul className="mt-3 space-y-2">
                        {item.verification_documents.map((document) => (
                          <li key={document.id} className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
                            <span>{DOCUMENT_TYPE_LABELS[document.document_type] || document.document_type} — {document.file_name}</span>
                            <Button
                              size="sm"
                              variant="outline"
                              loading={openingDocumentId === document.id}
                              disabled={Boolean(openingDocumentId)}
                              onClick={() => openDocument(document, item.id)}
                            >
                              عرض المستند
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      disabled={Boolean(busyContractorId)}
                      loading={busyContractorId === item.id && decisionTarget?.decision === 'approved'}
                      onClick={() => {
                        setRejectionReason('');
                        setDecisionTarget({ contractorId: item.id, decision: 'approved', label: item.business_name });
                      }}
                    >
                      اعتماد
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={Boolean(busyContractorId)}
                      loading={busyContractorId === item.id && decisionTarget?.decision === 'rejected'}
                      onClick={() => {
                        setRejectionReason('');
                        setDecisionTarget({ contractorId: item.id, decision: 'rejected', label: item.business_name });
                      }}
                    >
                      رفض
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );

  const renderUsers = () => (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">إدارة المستخدمين</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-[1fr_180px_180px]">
          <Input label="البحث بالاسم أو البريد أو الهاتف" value={search} onChange={(event) => { setSearch(event.target.value); setUserPage(1); }} />
          <div>
            <label htmlFor="admin-user-role" className="mb-1 block text-sm font-medium text-gray-700">الدور</label>
            <select id="admin-user-role" className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" value={roleFilter} onChange={(event) => { setRoleFilter(event.target.value); setUserPage(1); }}>
              <option value="">كل الأدوار</option>
              <option value="landowner">ملاك المشاريع</option>
              <option value="contractor">المقاولون</option>
              <option value="admin">مديرو المنصة</option>
            </select>
          </div>
          <div>
            <label htmlFor="admin-user-verification" className="mb-1 block text-sm font-medium text-gray-700">حالة التوثيق</label>
            <select id="admin-user-verification" className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" value={verificationFilter} onChange={(event) => { setVerificationFilter(event.target.value); setUserPage(1); }}>
              <option value="">كل حالات التوثيق</option>
              <option value="pending">قيد المراجعة</option>
              <option value="approved">معتمد</option>
              <option value="rejected">مرفوض</option>
            </select>
          </div>
        </div>
        {loading || selectedUserLoading ? <div className="flex justify-center py-12"><Spinner /></div> : loadError ? (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <p>{loadError}</p><Button className="mt-3" size="sm" variant="outline" onClick={loadUsers}>إعادة المحاولة</Button>
          </div>
        ) : users.length === 0 ? (
          <p className="py-10 text-center text-sm text-gray-500">لا توجد حسابات مطابقة لبحثك.</p>
        ) : (
          <>
            <div className="divide-y divide-gray-100">
              {users.map((user) => (
                <div key={user.id} className="flex flex-col justify-between gap-3 py-3 md:flex-row md:items-center">
                  <button type="button" className="min-w-0 text-right focus:outline-none focus:ring-2 focus:ring-foundation-primary" onClick={() => openUser(user.id)}>
                    <p className="text-sm font-semibold text-gray-900">{user.full_name || 'اسم غير متاح'}</p>
                    <p className="truncate text-xs text-gray-500">{user.email || 'البريد غير متاح'} • {user.phone || 'لا يوجد رقم هاتف'} • {user.city || 'المدينة غير متاحة'}</p>
                  </button>
                  <div className="flex items-center gap-2">
                    {user.role === 'contractor' && user.verification_status && (
                      <Badge variant={user.verification_status === 'approved' ? 'success' : user.verification_status === 'rejected' ? 'danger' : 'warning'}>
                        {user.verification_status === 'approved' ? 'موثق' : user.verification_status === 'rejected' ? 'مرفوض التوثيق' : 'توثيق معلق'}
                      </Badge>
                    )}
                    <Badge variant={user.role === 'admin' ? 'warning' : 'brand'}>{ROLE_LABELS[user.role] || user.role}</Badge>
                    <Button size="sm" variant="outline" onClick={() => openUser(user.id)}>عرض التفاصيل</Button>
                  </div>
                </div>
              ))}
            </div>
            <Pagination page={userPage} total={userTotal} onPage={setUserPage} />
          </>
        )}
        </CardContent>
      </Card>
      {selectedUser && (
        <Card className="mt-4">
          <CardHeader><CardTitle className="text-base">تفاصيل المستخدم</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-bold text-gray-900">{selectedUser.full_name || 'اسم غير متاح'}</h3>
                <p className="mt-1 text-sm text-gray-600">{selectedUser.email || 'البريد غير متاح'}</p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setSelectedUser(null)}>إغلاق</Button>
            </div>
            <div className="grid gap-3 text-sm text-gray-700 sm:grid-cols-2">
              <p>المعرّف: <span className="break-all">{selectedUser.id}</span></p>
              <p>الدور: {ROLE_LABELS[selectedUser.role] || selectedUser.role}</p>
              <p>الهاتف: {selectedUser.phone || 'غير متاح'}</p>
              <p>المدينة: {selectedUser.city || 'غير متاح'}</p>
              <p>تاريخ الإنشاء: {selectedUser.created_at ? new Date(selectedUser.created_at).toLocaleString('ar-EG') : 'غير متاح'}</p>
              <p>آخر تحديث: {selectedUser.updated_at ? new Date(selectedUser.updated_at).toLocaleString('ar-EG') : 'غير متاح'}</p>
            </div>
            {selectedUser.role === 'contractor' && (
              <div className="space-y-3 rounded-lg border border-gray-100 p-4">
                <p className="text-sm font-semibold text-gray-900">الملف المهني للمقاول</p>
                {selectedUser.contractor_profiles ? (
                  <div className="grid gap-3 text-sm text-gray-700 sm:grid-cols-2">
                    <p>الاسم التجاري: {selectedUser.contractor_profiles.business_name}</p>
                    <p>حالة التوثيق: {selectedUser.contractor_profiles.verification_status}</p>
                    <p>سنوات الخبرة: {selectedUser.contractor_profiles.years_of_experience ?? 'غير متاح'}</p>
                    <p>التخصصات: {(selectedUser.contractor_profiles.specializations || []).join('، ') || 'غير متاح'}</p>
                  </div>
                ) : (
                  <p className="text-sm text-gray-500">لا يوجد ملف مقاول مسجل.</p>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </>
  );

  const renderProjects = () => (
    <>
      <Card>
        <CardHeader><CardTitle className="text-base">مشاريع المنصة</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-[1fr_220px]">
            <Input label="البحث باسم المشروع" value={search} onChange={(event) => { setSearch(event.target.value); setProjectPage(1); }} />
            <div>
              <label htmlFor="admin-project-status" className="mb-1 block text-sm font-medium text-gray-700">الحالة</label>
              <select id="admin-project-status" className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setProjectPage(1); }}>
                <option value="">كل الحالات</option>
                {Object.entries(PROJECT_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          </div>
          {loading || selectedProjectLoading ? <div className="flex justify-center py-12"><Spinner /></div> : loadError ? (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              <p>{loadError}</p><Button className="mt-3" size="sm" variant="outline" onClick={loadProjects}>إعادة المحاولة</Button>
            </div>
          ) : projects.length === 0 ? (
            <p className="py-10 text-center text-sm text-gray-500">لا توجد مشاريع مطابقة لبحثك.</p>
          ) : (
            <>
              <div className="divide-y divide-gray-100">
                {projects.map((project) => (
                  <div key={project.id} className="flex flex-col justify-between gap-3 py-4 md:flex-row md:items-center">
                    <div>
                      <p className="text-sm font-bold text-gray-900">{project.title}</p>
                      <p className="mt-1 text-xs text-gray-500">
                        مالك المشروع: {project.profiles?.full_name || 'غير متاح'}
                        • {PROJECT_STATUS_LABELS[project.status] || project.status}
                        • {project.project_packages?.[0]?.count ?? 0} حزمة
                      </p>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => openProject(project.id)}>عرض التفاصيل</Button>
                  </div>
                ))}
              </div>
              <Pagination page={projectPage} total={projectTotal} onPage={setProjectPage} />
            </>
          )}
        </CardContent>
      </Card>
      {selectedProject && (
        <Card className="mt-4">
          <CardHeader><CardTitle className="text-base">تفاصيل المشروع للعرض فقط</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-bold text-gray-900">{selectedProject.title}</h3>
                <p className="mt-1 text-sm text-gray-600">{selectedProject.description}</p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setSelectedProject(null)}>إغلاق</Button>
            </div>
            <div className="grid gap-3 text-sm text-gray-700 sm:grid-cols-2">
              <p>المالك: {selectedProject.profiles?.full_name || 'غير متاح'}</p>
              <p>الحالة: {PROJECT_STATUS_LABELS[selectedProject.status] || selectedProject.status}</p>
              <p>المدينة: {selectedProject.city || 'غير محدد'}</p>
              <p>مساحة الأرض: {formatArea(selectedProject.land_area_sqm)}</p>
              <p>الميزانية: {formatCurrency(selectedProject.estimated_budget)}</p>
            </div>
            {selectedProject.project_packages?.length > 0 && (
              <div className="divide-y divide-gray-100 rounded-lg border border-gray-100">
                {selectedProject.project_packages.map((pkg) => (
                  <div key={pkg.id} className="p-3">
                    <p className="text-sm font-semibold text-gray-900">{pkg.title}</p>
                    <p className="mt-1 text-xs text-gray-500">{pkg.status} • المقاول: {pkg.assigned_contractor?.business_name || 'غير مسند'} • العروض: {pkg.proposals?.[0]?.count ?? 0}</p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </>
  );

  const renderLogs = () => (
    <Card>
      <CardHeader><CardTitle className="text-base">سجل التدقيق</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-[1fr_220px]">
          <Input label="البحث بالإجراء أو نوع الكيان" value={search} onChange={(event) => { setSearch(event.target.value); setLogPage(1); }} />
          <div>
            <label htmlFor="admin-log-action" className="mb-1 block text-sm font-medium text-gray-700">الإجراء</label>
            <select id="admin-log-action" className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" value={actionFilter} onChange={(event) => { setActionFilter(event.target.value); setLogPage(1); }}>
              <option value="">كل الإجراءات</option>
              <option value="ADMIN_VERIFY_CONTRACTOR">اعتماد أو رفض التوثيق</option>
              <option value="SELECT_CONTRACTOR_PROPOSAL">ترسية حزمة عمل</option>
              <option value="APPROVE_PACKAGE_COMPLETION">اعتماد اكتمال حزمة</option>
            </select>
          </div>
        </div>
        {loading ? <div className="flex justify-center py-12"><Spinner /></div> : loadError ? (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <p>{loadError}</p><Button className="mt-3" size="sm" variant="outline" onClick={loadLogs}>إعادة المحاولة</Button>
          </div>
        ) : logs.length === 0 ? (
          <p className="py-10 text-center text-sm text-gray-500">لا توجد أحداث تدقيق مطابقة.</p>
        ) : (
          <>
            <div className="divide-y divide-gray-100">
              {logs.map((log) => (
                <div key={log.id} className="py-4">
                  <div className="flex flex-col justify-between gap-2 md:flex-row">
                    <div>
                      <p className="text-sm font-bold text-gray-900">{log.action}</p>
                      <p className="mt-1 text-xs text-gray-500">
                        المنفذ: {log.actor?.full_name || 'غير متاح'}
                        • الكيان: {log.entity_type || 'غير محدد'}
                        • المعرّف: {log.entity_id || 'غير محدد'}
                      </p>
                      <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-gray-50 p-2 text-xs text-gray-600">{redactAuditDetails(log.details)}</pre>
                    </div>
                    <time className="shrink-0 text-xs text-gray-400" dateTime={log.created_at}>
                      {log.created_at ? new Date(log.created_at).toLocaleString('ar-EG') : 'وقت غير متاح'}
                    </time>
                  </div>
                </div>
              ))}
            </div>
            <Pagination page={logPage} total={logTotal} onPage={setLogPage} />
          </>
        )}
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-6" dir="rtl">
      <PageHeader
        title="مركز الإدارة والرقابة"
        description="إدارة التوثيق والمستخدمين والمشاريع والبلاغات وسجلات التدقيق."
      />
      {documentError && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {documentError}
        </div>
      )}
      {renderTabs()}
      {activePath === ROUTES.ADMIN_DASHBOARD && renderOverview()}
      {activePath === ROUTES.ADMIN_VERIFICATIONS && (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2 text-base"><UserCheck className="h-5 w-5 text-purple-600" />تدقيق طلبات المقاولين</CardTitle></CardHeader>
          <CardContent>
            {loading ? <div className="flex justify-center py-12"><Spinner /></div> : loadError ? (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                <p>{loadError}</p><Button className="mt-3" size="sm" variant="outline" onClick={loadDashboard}>إعادة المحاولة</Button>
              </div>
            ) : renderVerifications()}
          </CardContent>
        </Card>
      )}
      {activePath === ROUTES.ADMIN_USERS && renderUsers()}
      {activePath === ROUTES.ADMIN_PROJECTS && renderProjects()}
      {activePath === ROUTES.ADMIN_REPORTS && <AdminReportsPage />}
      {activePath === ROUTES.ADMIN_AUDIT_LOGS && renderLogs()}

      {decisionTarget && (
        <ConfirmDialog
          title={decisionTarget.decision === 'approved' ? 'اعتماد التوثيق' : 'رفض طلب التوثيق'}
          message={decisionTarget.decision === 'approved'
            ? `هل تريد اعتماد توثيق ${decisionTarget.label || 'هذا المقاول'}؟`
            : `يرجى توضيح سبب رفض توثيق ${decisionTarget.label || 'هذا المقاول'}.`}
          confirmLabel={decisionTarget.decision === 'approved' ? 'اعتماد نهائي' : 'تأكيد الرفض'}
          busy={verifying}
          error={actionError}
          onConfirm={verifyContractor}
          onCancel={() => { if (!verifying) { setDecisionTarget(null); setRejectionReason(''); setActionError(''); } }}
        >
          {decisionTarget.decision === 'rejected' && (
            <div className="mt-4">
              <Input
                label="سبب الرفض"
                value={rejectionReason}
                onChange={(event) => setRejectionReason(event.target.value)}
                placeholder="اذكر السبب المسموح عرضه للمقاول"
              />
            </div>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
