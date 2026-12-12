import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { CreateProjectPage } from './CreateProjectPage';
import { EditProjectPage } from './EditProjectPage';
import { ProjectDetailPage } from './ProjectDetailPage';
import { projectService } from '../../services/api/projectService';
import { packageService } from '../../services/api/packageService';

const showNotification = vi.fn();

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ profile: { id: 'owner' } }),
}));
vi.mock('../../context/NotificationContext', () => ({
  useNotification: () => ({ showNotification }),
}));
vi.mock('../../services/api/projectService', () => ({
  projectService: {
    createProject: vi.fn(),
    getProjectById: vi.fn(),
    updateProject: vi.fn(),
    publishProject: vi.fn(),
    cancelProject: vi.fn(),
  },
}));
vi.mock('../../services/api/packageService', () => ({
  packageService: { getPackagesByProject: vi.fn() },
}));

const draft = {
  id: '1',
  owner_id: 'owner',
  status: 'draft',
  title: 'فيلا سكنية جديدة',
  description: 'وصف كامل لمشروع فيلا سكنية بالقاهرة',
  construction_type: 'concrete_skeleton',
  city: 'Cairo',
  district: null,
  land_area_sqm: 400,
  floors_count: 2,
  estimated_budget: null,
};

function renderPage(path, route, element) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={route} element={element} />
        <Route path="*" element={<p>صفحة أخرى</p>} />
      </Routes>
    </MemoryRouter>
  );
}

const renderCreate = () => renderPage('/new', '/new', <CreateProjectPage />);
const renderEdit = () => renderPage('/edit/1', '/edit/:projectId', <EditProjectPage />);
const renderDetails = () => renderPage('/project/1', '/project/:projectId', <ProjectDetailPage />);
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function fillProject() {
  type('اسم المشروع *', draft.title);
  type('وصف المشروع *', draft.description);
  fireEvent.click(screen.getByText('متابعة'));
  await screen.findByLabelText('المدينة *');
  type('مساحة الأرض (م²) *', '400');
  fireEvent.click(screen.getByText('متابعة'));
  await screen.findByLabelText('الميزانية التقديرية بالجنيه المصري');
}

describe('landowner project pages', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    projectService.getProjectById.mockResolvedValue(draft);
    packageService.getPackagesByProject.mockResolvedValue([]);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('does not continue with invalid fields', async () => {
    renderCreate();
    fireEvent.click(screen.getByText('متابعة'));
    expect(await screen.findByText('عنوان المشروع يجب ألا يقل عن 5 أحرف')).toBeTruthy();
    expect(screen.queryByLabelText('المدينة *')).toBeNull();
    expect(projectService.createProject).not.toHaveBeenCalled();
  });

  it('saves a draft with empty optional fields', async () => {
    projectService.createProject.mockResolvedValue({ id: '9' });
    renderCreate();
    await fillProject();
    expect(projectService.createProject).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('حفظ مسودة'));
    expect(await screen.findByText('صفحة أخرى')).toBeTruthy();
    expect(projectService.createProject).toHaveBeenCalledWith(
      expect.objectContaining({
        land_area_sqm: 400,
        district: null,
        estimated_budget: null,
        expected_start_date: null,
        expected_completion_date: null,
      })
    );
    expect(showNotification).toHaveBeenCalledWith('تم حفظ المشروع كمسودة.', 'success');
  });

  it('rejects a completion date before the start date', async () => {
    renderCreate();
    await fillProject();
    type('تاريخ البدء المتوقع', '2027-05-01');
    type('تاريخ الانتهاء المستهدف', '2027-04-01');
    fireEvent.click(screen.getByText('حفظ مسودة'));
    expect(await screen.findByText('تاريخ الانتهاء يجب ألا يسبق تاريخ البدء')).toBeTruthy();
    expect(projectService.createProject).not.toHaveBeenCalled();
  });

  it('shows a save error without a success message', async () => {
    projectService.createProject.mockRejectedValue({ code: '42501' });
    renderCreate();
    await fillProject();
    fireEvent.click(screen.getByText('حفظ مسودة'));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(showNotification).not.toHaveBeenCalled();
  });

  it('loads and updates a draft project', async () => {
    projectService.updateProject.mockResolvedValue(draft);
    renderEdit();
    expect((await screen.findByLabelText('اسم المشروع *')).value).toBe(draft.title);
    type('اسم المشروع *', 'اسم المشروع بعد التعديل');
    fireEvent.click(screen.getByText('حفظ التعديلات'));
    await waitFor(() =>
      expect(projectService.updateProject).toHaveBeenCalledWith(
        '1',
        expect.objectContaining({ title: 'اسم المشروع بعد التعديل' })
      )
    );
  });

  it('edits a published project without the fields that affect proposals', async () => {
    projectService.getProjectById.mockResolvedValue({ ...draft, status: 'open_for_proposals' });
    projectService.updateProject.mockResolvedValue(draft);
    renderEdit();
    expect((await screen.findByLabelText('اسم المشروع *')).value).toBe(draft.title);
    expect(screen.queryByLabelText('نوع البناء *')).toBeNull();
    fireEvent.click(screen.getByText('متابعة'));
    expect(await screen.findByText('المدينة *')).toBeTruthy();
    expect(screen.queryByLabelText('مساحة الأرض (م²) *')).toBeNull();
    expect(screen.queryByLabelText('عدد الأدوار *')).toBeNull();
    fireEvent.click(screen.getByText('حفظ التعديلات'));
    await waitFor(() => expect(projectService.updateProject).toHaveBeenCalled());
    const [, payload] = projectService.updateProject.mock.calls[0];
    expect(payload).not.toHaveProperty('construction_type');
    expect(payload).not.toHaveProperty('land_area_sqm');
    expect(payload).not.toHaveProperty('floors_count');
    expect(payload).not.toHaveProperty('estimated_budget');
    expect(payload.title).toBe(draft.title);
  });

  it('blocks editing a project that is no longer editable', async () => {
    projectService.getProjectById.mockResolvedValue({ ...draft, status: 'assigned' });
    renderEdit();
    expect(await screen.findByText('لا يمكن تعديل المشروع في حالته الحالية.')).toBeTruthy();
    expect(screen.queryByLabelText('اسم المشروع *')).toBeNull();
  });

  it('blocks editing a project owned by someone else', async () => {
    projectService.getProjectById.mockResolvedValue({ ...draft, owner_id: 'other' });
    renderEdit();
    expect(await screen.findByText('غير مسموح لك بتعديل هذا المشروع.')).toBeTruthy();
  });

  it('asks for confirmation before publishing', async () => {
    renderDetails();
    fireEvent.click(await screen.findByText('نشر المشروع وتلقي العروض'));
    expect(await screen.findByText('تأكيد النشر')).toBeTruthy();
    expect(projectService.publishProject).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('إلغاء'));
    expect(screen.queryByText('تأكيد النشر')).toBeNull();
    expect(projectService.publishProject).not.toHaveBeenCalled();
  });

  it('publishes only after the service confirms', async () => {
    projectService.publishProject.mockResolvedValue({ status: 'open_for_proposals' });
    renderDetails();
    fireEvent.click(await screen.findByText('نشر المشروع وتلقي العروض'));
    fireEvent.click(await screen.findByText('تأكيد النشر'));
    expect(await screen.findByText('مفتوح للعروض')).toBeTruthy();
    expect(showNotification).toHaveBeenCalledWith('تم نشر المشروع بنجاح.', 'success');
  });

  it('keeps the draft when publishing fails', async () => {
    projectService.publishProject.mockRejectedValue({ code: '23514' });
    renderDetails();
    fireEvent.click(await screen.findByText('نشر المشروع وتلقي العروض'));
    fireEvent.click(await screen.findByText('تأكيد النشر'));
    expect(await screen.findByText(/حزمة عمل واحدة على الأقل/)).toBeTruthy();
    expect(screen.getByText('مسودة')).toBeTruthy();
    expect(showNotification).not.toHaveBeenCalled();
  });

  it('updates project state only after the cancellation RPC succeeds', async () => {
    projectService.cancelProject.mockResolvedValue({ id: '1', status: 'cancelled' });
    renderDetails();

    fireEvent.click(await screen.findByText('إلغاء المشروع'));
    expect(projectService.cancelProject).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('تأكيد الإلغاء'));

    expect(await screen.findByText('ملغي')).toBeInTheDocument();
    expect(projectService.cancelProject).toHaveBeenCalledWith('1');
    expect(showNotification).toHaveBeenCalledWith('تم إلغاء المشروع وحزم العمل غير المسندة.', 'success');
  });

  it('keeps the existing project state when cancellation is rejected', async () => {
    projectService.cancelProject.mockRejectedValue({ code: '23514' });
    renderDetails();

    fireEvent.click(await screen.findByText('إلغاء المشروع'));
    fireEvent.click(screen.getByText('تأكيد الإلغاء'));

    expect(await screen.findByRole('alert')).toHaveTextContent('لا يمكن إلغاء المشروع بعد إسناد أي حزمة');
    expect(screen.getByText('مسودة')).toBeInTheDocument();
    expect(showNotification).not.toHaveBeenCalled();
  });

  it('shows a migration blocker instead of a generic error when cancellation RPC is missing', async () => {
    projectService.cancelProject.mockRejectedValue({ code: 'PGRST202', message: 'Could not find the cancel_project function' });
    renderDetails();

    fireEvent.click(await screen.findByText('إلغاء المشروع'));
    fireEvent.click(screen.getByText('تأكيد الإلغاء'));

    expect(await screen.findByRole('alert')).toHaveTextContent('خاصية الإلغاء غير متاحة');
    expect(screen.getByText('مسودة')).toBeInTheDocument();
    expect(showNotification).not.toHaveBeenCalled();
  });

  it('shows the edit link without the publish button for an open project', async () => {
    projectService.getProjectById.mockResolvedValue({ ...draft, status: 'open_for_proposals' });
    renderDetails();
    expect(await screen.findByText('تعديل المشروع')).toBeTruthy();
    expect(screen.queryByText('نشر المشروع وتلقي العروض')).toBeNull();
  });
});
