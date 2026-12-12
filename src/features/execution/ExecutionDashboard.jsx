import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader } from '../../components/common/PageHeader';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/common/EmptyState';
import { Spinner } from '../../components/ui/Spinner';
import { Input } from '../../components/ui/Input';
import { executionService } from '../../services/api/executionService';
import { storageService, BUCKETS } from '../../services/storage/storageService';
import { useAuth } from '../../hooks/useAuth';
import { ROUTES } from '../../constants/routes';
import { parseSupabaseError } from '../../utils/errors';
import { ChangeRequests } from '../landowner/ChangeRequests';
import { ConfirmDialog } from '../landowner/ConfirmDialog';

export function ExecutionDashboard() {
  const { packageId } = useParams();
  const { user, isLandowner, isContractor } = useAuth();
  const [packages, setPackages] = useState([]);
  const [milestones, setMilestones] = useState([]);
  const [selectedPackage, setSelectedPackage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [milestoneForm, setMilestoneForm] = useState({
    title: '',
    description: '',
    dueDate: '',
    paymentPercentage: '0',
  });
  const [reworkReason, setReworkReason] = useState('');
  const [selectedPhoto, setSelectedPhoto] = useState(null);
  const [changeRequestForm, setChangeRequestForm] = useState({
    title: '',
    reason: '',
    scope_change_description: '',
    cost_impact: '0',
    time_impact_days: '0',
  });
  const [confirmCompletion, setConfirmCompletion] = useState(false);
  const completionSubmittingRef = React.useRef(false);
  const [loadAttempt, setLoadAttempt] = useState(0);

  const refresh = async () => {
    setError('');
    const items = await executionService.getMyExecutionPackages();
    setPackages(items || []);
    const selected = (items || []).find((item) => item.id === packageId);
    setSelectedPackage(selected || null);
    if (selected) setMilestones(await executionService.getMilestones(selected.id));
    else setMilestones([]);
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    executionService.getMyExecutionPackages().then(async (items) => {
      if (!active) return;
      setPackages(items || []);
      const selected = (items || []).find((item) => item.id === packageId);
      setSelectedPackage(selected || null);
      setMilestones(selected ? await executionService.getMilestones(selected.id) : []);
    }).catch((err) => {
      if (active) setError(parseSupabaseError(err));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [packageId, loadAttempt]);

  const runAction = async (id, action, message) => {
    setBusyId(id);
    setError('');
    setNotice('');
    try { await action(); await refresh(); setNotice(message); }
    catch (err) { setError(parseSupabaseError(err)); }
    finally { setBusyId(null); }
  };

  const submitProgress = async (milestone, form) => {
    const values = new FormData(form);
    const notes = String(values.get('notes') || '').trim();
    const percentage = Number(values.get('percentage'));
    if (!notes || !Number.isInteger(percentage) || percentage < 0 || percentage > 100) {
      setError('أدخل ملاحظات التقدم ونسبة كاملة من 0 إلى 100.');
      return;
    }
    const photos = [];
    if (selectedPhoto?.size) {
      const safeName = selectedPhoto.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const path = `${selectedPackage.id}/${milestone.id}/${user.id}-${Date.now()}-${safeName}`;
      const uploaded = await storageService.uploadFile(BUCKETS.PROGRESS_PHOTOS, path, selectedPhoto);
      photos.push(uploaded.path);
    }
    try {
      await executionService.submitProgressUpdate(milestone.id, { notes, percentage, photos });
      setSelectedPhoto(null);
    } catch (err) {
      if (photos.length) {
        try {
          await storageService.deleteFile(BUCKETS.PROGRESS_PHOTOS, photos);
        } catch (cleanupErr) {
          const cleanupFailure = new Error('Submission failed and evidence cleanup failed.');
          cleanupFailure.code = 'CLEANUP_FAILED';
          cleanupFailure.cause = cleanupErr;
          throw cleanupFailure;
        }
      }
      throw err;
    }
  };

  const createMilestone = async (event) => {
    event.preventDefault();
    const title = milestoneForm.title.trim();
    const description = milestoneForm.description.trim();
    const sequenceOrder = milestones.reduce(
      (highest, milestone) => Math.max(highest, Number(milestone.sequence_order) || 0),
      0,
    ) + 1;
    const paymentPercentage = Number(milestoneForm.paymentPercentage);
    if (!title || !description || !Number.isInteger(sequenceOrder)
      || !Number.isFinite(paymentPercentage) || paymentPercentage < 0 || paymentPercentage > 100) {
      setError('أدخل عنوانًا ووصفًا صالحين ونسبة دفع من 0 إلى 100.');
      return;
    }
    await runAction('create-milestone', () => executionService.createMilestone(selectedPackage.id, {
      title,
      description,
      sequenceOrder,
      dueDate: milestoneForm.dueDate || null,
      paymentPercentage,
    }), 'تمت إضافة المرحلة.');
    setMilestoneForm({ title: '', description: '', dueDate: '', paymentPercentage: '0' });
  };

  const submitChangeRequest = async (event) => {
    event.preventDefault();
    const values = {
      title: changeRequestForm.title.trim(),
      reason: changeRequestForm.reason.trim(),
      scope_change_description: changeRequestForm.scope_change_description.trim(),
      cost_impact: Number(changeRequestForm.cost_impact),
      time_impact_days: Number(changeRequestForm.time_impact_days),
    };

    if (!values.title || !values.reason || !values.scope_change_description
      || !Number.isFinite(values.cost_impact) || values.cost_impact < 0
      || !Number.isInteger(values.time_impact_days) || values.time_impact_days < 0) {
      setError('أدخل بيانات طلب التغيير وأرقام التكلفة والمدة بشكل صالح.');
      return;
    }
    await runAction('change-request', () => executionService.submitChangeRequest(selectedPackage.id, values), 'تم إرسال طلب التغيير.');
    setChangeRequestForm({ title: '', reason: '', scope_change_description: '', cost_impact: '0', time_impact_days: '0' });
  };

  const outstandingMilestones = milestones.filter((milestone) => milestone.status !== 'approved');
  const completionEligible = selectedPackage?.status === 'pending_handover'
    && milestones.length > 0
    && outstandingMilestones.length === 0;

  if (loading) return <div className="flex justify-center py-16"><Spinner size="lg" /></div>;
  if (!loading && error && !packageId) {
    return (
      <div dir="rtl" role="alert" className="space-y-3 rounded-2xl border border-foundation-danger bg-foundation-danger-tint p-6 text-center">
        <p className="text-foundation-danger">{error}</p>
        <Button variant="outline" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>إعادة المحاولة</Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="مساحة تنفيذ الحزم" description="تابع الحزم المسندة والمراحل والتسليمات وطلبات التسليم." />
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {notice && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}

      {!packageId && (
        <Card><CardHeader><CardTitle>Packages in execution</CardTitle></CardHeader><CardContent>
          {packages.length === 0 ? <EmptyState title="لا توجد حزم تنفيذ" description="ستظهر هنا الحزم المسندة لحسابك فقط." /> :
            <div className="divide-y divide-gray-100">{packages.map((item) => <div key={item.id} className="flex items-center justify-between gap-4 py-4">
              <div><h3 className="font-semibold text-gray-900">{item.title}</h3><p className="text-sm text-gray-500">{item.project?.title} · {item.status}</p></div>
              <Link to={`/execution/packages/${item.id}`}><Button size="sm" variant="outline">فتح الحزمة</Button></Link>
            </div>)}</div>}
        </CardContent></Card>
      )}

      {packageId && !selectedPackage && <EmptyState title="Package unavailable" description="This package is not visible to your account or is not in an execution status." action={<Link to={ROUTES.EXECUTION_DASHBOARD}><Button variant="outline">Back to packages</Button></Link>} />}

      {selectedPackage && <>
        <Card><CardHeader><CardTitle>{selectedPackage.title}</CardTitle></CardHeader><CardContent>
          <p className="text-sm text-gray-600">{selectedPackage.project?.title} · Status: {selectedPackage.status}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {isContractor && selectedPackage.assigned_contractor_id === user?.id && ['assigned', 'in_progress'].includes(selectedPackage.status) && <Button loading={busyId === 'handover'} onClick={() => runAction('handover', () => executionService.requestHandover(selectedPackage.id), 'تم إرسال طلب التسليم.')}>طلب التسليم</Button>}
            {isLandowner && selectedPackage.status === 'pending_handover' && (
              <Button
                loading={busyId === 'complete'}
                disabled={!completionEligible}
                title={!completionEligible ? 'لا يمكن الاعتماد قبل اعتماد جميع المراحل.' : undefined}
                onClick={() => setConfirmCompletion(true)}
              >
                اعتماد الاكتمال
              </Button>
            )}
          </div>
          {isLandowner && selectedPackage.status === 'pending_handover' && (
            <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
              <p className="font-semibold">ملخص قبل الاعتماد النهائي</p>
              <p className="mt-1">
                {milestones.length} مرحلة، {outstandingMilestones.length === 0
                  ? 'جميع المراحل معتمدة.'
                  : `${outstandingMilestones.length} مرحلة لم تعتمد بعد.`}
              </p>
              {!completionEligible && (
                <p className="mt-1 text-red-700">اعتماد الاكتمال غير متاح حتى اعتماد جميع المراحل وإبقاء الحزمة في حالة التسليم المعلق.</p>
              )}
            </div>
          )}
        </CardContent></Card>

        {isLandowner && selectedPackage.project?.owner_id === user?.id
          && ['assigned', 'in_progress'].includes(selectedPackage.status) && (
          <Card>
            <CardHeader><CardTitle>إضافة مرحلة تنفيذ</CardTitle></CardHeader>
            <CardContent>
              <form className="grid gap-3 sm:grid-cols-2" onSubmit={createMilestone}>
                <Input
                  name="milestone-title"
                  label="عنوان المرحلة"
                  value={milestoneForm.title}
                  onChange={(event) => setMilestoneForm((current) => ({ ...current, title: event.target.value }))}
                  required
                />
                <Input
                  name="milestone-percentage"
                  label="نسبة الدفع"
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  value={milestoneForm.paymentPercentage}
                  onChange={(event) => setMilestoneForm((current) => ({ ...current, paymentPercentage: event.target.value }))}
                />
                <Input
                  name="milestone-description"
                  label="وصف المرحلة"
                  value={milestoneForm.description}
                  onChange={(event) => setMilestoneForm((current) => ({ ...current, description: event.target.value }))}
                  required
                />
                <Input
                  name="milestone-due-date"
                  label="تاريخ الاستحقاق (اختياري)"
                  type="date"
                  value={milestoneForm.dueDate}
                  onChange={(event) => setMilestoneForm((current) => ({ ...current, dueDate: event.target.value }))}
                />
                <div className="flex items-end sm:col-span-2">
                  <Button type="submit" loading={busyId === 'create-milestone'}>إضافة المرحلة</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {isLandowner && (
          <ChangeRequests packageId={selectedPackage.id} onDecided={refresh} />
        )}

        {isContractor && selectedPackage.assigned_contractor_id === user?.id
          && ['assigned', 'in_progress'].includes(selectedPackage.status) && (
          <Card>
            <CardHeader><CardTitle>طلب تغيير</CardTitle></CardHeader>
            <CardContent>
              <form className="grid gap-3 sm:grid-cols-2" onSubmit={submitChangeRequest}>
                <Input
                  name="change-title"
                  label="عنوان الطلب"
                  value={changeRequestForm.title}
                  onChange={(event) => setChangeRequestForm((current) => ({ ...current, title: event.target.value }))}
                  required
                />
                <Input
                  name="change-reason"
                  label="السبب"
                  value={changeRequestForm.reason}
                  onChange={(event) => setChangeRequestForm((current) => ({ ...current, reason: event.target.value }))}
                  required
                />
                <Input
                  name="change-scope"
                  label="وصف نطاق التغيير"
                  value={changeRequestForm.scope_change_description}
                  onChange={(event) => setChangeRequestForm((current) => ({ ...current, scope_change_description: event.target.value }))}
                  required
                />
                <Input
                  name="change-cost"
                  label="أثر التكلفة"
                  type="number"
                  min="0"
                  step="0.01"
                  value={changeRequestForm.cost_impact}
                  onChange={(event) => setChangeRequestForm((current) => ({ ...current, cost_impact: event.target.value }))}
                />
                <Input
                  name="change-duration"
                  label="أثر المدة بالأيام"
                  type="number"
                  min="0"
                  step="1"
                  value={changeRequestForm.time_impact_days}
                  onChange={(event) => setChangeRequestForm((current) => ({ ...current, time_impact_days: event.target.value }))}
                />
                <div className="flex items-end">
                  <Button type="submit" loading={busyId === 'change-request'}>إرسال الطلب</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {milestones.length === 0 ? <EmptyState title="لا توجد مراحل" description="لم يتم إنشاء مراحل تنفيذ لهذه الحزمة بعد." /> : milestones.map((milestone) => {
          const canStart = isContractor && selectedPackage.assigned_contractor_id === user?.id && ['pending', 'rework_required'].includes(milestone.status);
          const canReport = isContractor && selectedPackage.assigned_contractor_id === user?.id && milestone.status === 'in_progress';
          const canReview = isLandowner && selectedPackage.project?.owner_id === user?.id && milestone.status === 'submitted_for_review';
          return <Card key={milestone.id} className="mb-4"><CardHeader><CardTitle>{milestone.sequence_order}. {milestone.title} <span className="ml-2 text-sm font-normal text-gray-500">{milestone.status}</span></CardTitle></CardHeader><CardContent>
            <p className="mb-3 text-sm text-gray-600">{milestone.description}</p>
            {canStart && <Button className="mb-3" loading={busyId === `${milestone.id}-start`} onClick={() => runAction(`${milestone.id}-start`, () => executionService.updateMilestoneStatus(milestone.id, 'in_progress'), 'تم بدء المرحلة.')}>{milestone.status === 'rework_required' ? 'استئناف العمل' : 'بدء العمل'}</Button>}
            {(milestone.progress_updates || []).map((update) => <div key={update.id} className="mb-3 rounded-lg bg-gray-50 p-3 text-sm"><p>{update.notes}</p><p className="mt-1 text-gray-500">{update.percentage_completed}% complete · {new Date(update.created_at).toLocaleString()}</p>{(update.photos || []).map((path) => <a key={path} className="mr-3 text-brand-700 underline" href="#" onClick={async (e) => { e.preventDefault(); try { const url = await storageService.createSignedUrl(BUCKETS.PROGRESS_PHOTOS, path, 300); window.open(url, '_blank', 'noopener,noreferrer'); } catch (err) { setError(parseSupabaseError(err)); } }}>View evidence</a>)}</div>)}
            {canReport && <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void runAction(milestone.id, () => submitProgress(milestone, e.currentTarget), 'تم إرسال تحديث التقدم للمراجعة.'); }}>
              <Input name="notes" label="ملاحظات التقدم" required />
              <Input name="percentage" label="نسبة الاكتمال" type="number" min="0" max="100" step="1" required />
              <Input
                name="photo"
                label="صورة التقدم (اختياري)"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => setSelectedPhoto(event.target.files?.[0] || null)}
              />
              <div className="flex items-end"><Button type="submit" loading={busyId === milestone.id}>إرسال التقدم</Button></div>
            </form>}
            {canReview && (
              <div className="space-y-3">
                <Input
                  name={`rework-${milestone.id}`}
                  label="سبب طلب إعادة العمل (مطلوب عند طلب Rework)"
                  value={reworkReason}
                  onChange={(event) => setReworkReason(event.target.value)}
                />
                <div className="flex gap-2">
                  <Button loading={busyId === `${milestone.id}-approved`} onClick={() => runAction(`${milestone.id}-approved`, () => executionService.updateMilestoneStatus(milestone.id, 'approved'), 'تم اعتماد المرحلة.')}>اعتماد المرحلة</Button>
                  <Button
                    variant="outline"
                    loading={busyId === `${milestone.id}-rework`}
                    onClick={() => {
                      if (reworkReason.trim().length < 3) {
                        setError('يلزم كتابة سبب واضح لإعادة العمل.');
                        return;
                      }
                      void runAction(`${milestone.id}-rework`, () => executionService.updateMilestoneStatus(milestone.id, 'rework_required', reworkReason.trim()), 'Rework requested.');
                      setReworkReason('');
                    }}
                  >
                    Request rework
                  </Button>
                </div>
              </div>
            )}
          </CardContent></Card>;
        })}
      </>}

      {confirmCompletion && (
        <ConfirmDialog
          title="اعتماد اكتمال الحزمة نهائيًا"
          message={`سيتم اعتماد اكتمال الحزمة بعد التحقق من اعتماد جميع ${milestones.length} مراحل.`}
          confirmLabel="اعتماد الاكتمال"
          busy={busyId === 'complete'}
          error={error}
          onConfirm={() => {
            if (completionSubmittingRef.current) return;
            completionSubmittingRef.current = true;
            void runAction('complete', () => executionService.approveCompletion(selectedPackage.id), 'Package completion approved.')
              .finally(() => {
                completionSubmittingRef.current = false;
                setConfirmCompletion(false);
              });
          }}
          onCancel={() => { if (busyId !== 'complete') setConfirmCompletion(false); }}
        />
      )}
    </div>
  );
}
