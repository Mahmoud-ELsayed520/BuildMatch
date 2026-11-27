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

export function ExecutionDashboard() {
  const { packageId } = useParams();
  const { user, isLandowner, isContractor, isAdmin } = useAuth();
  const [packages, setPackages] = useState([]);
  const [milestones, setMilestones] = useState([]);
  const [selectedPackage, setSelectedPackage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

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
  }, [packageId]);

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
    const file = values.get('photo');
    if (!notes || !Number.isInteger(percentage) || percentage < 0 || percentage > 100) {
      setError('Enter progress notes and a whole-number percentage from 0 to 100.');
      return;
    }
    const photos = [];
    if (file?.size) {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const path = `${selectedPackage.id}/${milestone.id}/${user.id}-${Date.now()}-${safeName}`;
      const uploaded = await storageService.uploadFile(BUCKETS.PROGRESS_PHOTOS, path, file);
      photos.push(uploaded.path);
    }
    await executionService.submitProgressUpdate(milestone.id, { notes, percentage, photos });
    if (milestone.status !== 'submitted_for_review') {
      await executionService.updateMilestoneStatus(milestone.id, 'submitted_for_review');
    }
  };

  if (loading) return <div className="flex justify-center py-16"><Spinner size="lg" /></div>;

  return (
    <div className="space-y-6">
      <PageHeader title="Execution workspace" description="Track assigned work packages, milestone progress, evidence, and handover." />
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {notice && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}

      {!packageId && (
        <Card><CardHeader><CardTitle>Packages in execution</CardTitle></CardHeader><CardContent>
          {packages.length === 0 ? <EmptyState title="No execution packages" description="Assigned packages visible to your account will appear here." /> :
            <div className="divide-y divide-gray-100">{packages.map((item) => <div key={item.id} className="flex items-center justify-between gap-4 py-4">
              <div><h3 className="font-semibold text-gray-900">{item.title}</h3><p className="text-sm text-gray-500">{item.project?.title} · {item.status}</p></div>
              <Link to={`/execution/packages/${item.id}`}><Button size="sm" variant="outline">Open</Button></Link>
            </div>)}</div>}
        </CardContent></Card>
      )}

      {packageId && !selectedPackage && <EmptyState title="Package unavailable" description="This package is not visible to your account or is not in an execution status." action={<Link to={ROUTES.EXECUTION_DASHBOARD}><Button variant="outline">Back to packages</Button></Link>} />}

      {selectedPackage && <>
        <Card><CardHeader><CardTitle>{selectedPackage.title}</CardTitle></CardHeader><CardContent>
          <p className="text-sm text-gray-600">{selectedPackage.project?.title} · Status: {selectedPackage.status}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {isContractor && selectedPackage.assigned_contractor_id === user?.id && ['assigned', 'in_progress'].includes(selectedPackage.status) && <Button loading={busyId === 'handover'} onClick={() => runAction('handover', () => executionService.requestHandover(selectedPackage.id), 'Handover request submitted.')}>Request handover</Button>}
            {(isLandowner || isAdmin) && selectedPackage.status === 'pending_handover' && <Button loading={busyId === 'complete'} onClick={() => runAction('complete', () => executionService.approveCompletion(selectedPackage.id), 'Package completion approved.')}>Approve completion</Button>}
          </div>
        </CardContent></Card>

        {milestones.length === 0 ? <EmptyState title="No milestones" description="No milestones have been created for this package yet." /> : milestones.map((milestone) => {
          const canStart = isContractor && selectedPackage.assigned_contractor_id === user?.id && ['pending', 'rework_required'].includes(milestone.status);
          const canReport = isContractor && selectedPackage.assigned_contractor_id === user?.id && milestone.status === 'in_progress';
          const canReview = (isLandowner || isAdmin) && milestone.status === 'submitted_for_review';
          return <Card key={milestone.id} className="mb-4"><CardHeader><CardTitle>{milestone.sequence_order}. {milestone.title} <span className="ml-2 text-sm font-normal text-gray-500">{milestone.status}</span></CardTitle></CardHeader><CardContent>
            <p className="mb-3 text-sm text-gray-600">{milestone.description}</p>
            {canStart && <Button className="mb-3" loading={busyId === `${milestone.id}-start`} onClick={() => runAction(`${milestone.id}-start`, () => executionService.updateMilestoneStatus(milestone.id, 'in_progress'), 'Milestone started.')}>{milestone.status === 'rework_required' ? 'Resume work' : 'Start work'}</Button>}
            {(milestone.progress_updates || []).map((update) => <div key={update.id} className="mb-3 rounded-lg bg-gray-50 p-3 text-sm"><p>{update.notes}</p><p className="mt-1 text-gray-500">{update.percentage_completed}% complete · {new Date(update.created_at).toLocaleString()}</p>{(update.photos || []).map((path) => <a key={path} className="mr-3 text-brand-700 underline" href="#" onClick={async (e) => { e.preventDefault(); try { const url = await storageService.createSignedUrl(BUCKETS.PROGRESS_PHOTOS, path, 300); window.open(url, '_blank', 'noopener,noreferrer'); } catch (err) { setError(parseSupabaseError(err)); } }}>View evidence</a>)}</div>)}
            {canReport && <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void runAction(milestone.id, () => submitProgress(milestone, e.currentTarget), 'Progress update submitted for review.'); }}>
              <Input name="notes" label="Progress notes" required />
              <Input name="percentage" label="Completion percentage" type="number" min="0" max="100" step="1" required />
              <Input name="photo" label="Progress photo (optional)" type="file" accept="image/jpeg,image/png,image/webp" />
              <div className="flex items-end"><Button type="submit" loading={busyId === milestone.id}>Submit progress</Button></div>
            </form>}
            {canReview && <div className="flex gap-2"><Button loading={busyId === `${milestone.id}-approved`} onClick={() => runAction(`${milestone.id}-approved`, () => executionService.updateMilestoneStatus(milestone.id, 'approved'), 'Milestone approved.')}>Approve milestone</Button><Button variant="outline" loading={busyId === `${milestone.id}-rework`} onClick={() => runAction(`${milestone.id}-rework`, () => executionService.updateMilestoneStatus(milestone.id, 'rework_required', 'Rework requested by project owner.'), 'Rework requested.')}>Request rework</Button></div>}
          </CardContent></Card>;
        })}
      </>}
    </div>
  );
}
