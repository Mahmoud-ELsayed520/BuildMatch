import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ProposalComparisonPage } from './ProposalComparisonPage';
import { packageService } from '../../services/api/packageService';
import { proposalService } from '../../services/api/proposalService';

vi.mock('../../services/api/packageService', () => ({
  packageService: { getPackageById: vi.fn() },
}));
vi.mock('../../services/api/proposalService', () => ({
  proposalService: { getProposalsForPackage: vi.fn(), selectContractorProposal: vi.fn() },
}));

const pkg = {
  id: 'p1',
  title: 'أعمال الأساسات',
  status: 'open',
  estimated_budget: 200000,
  projects: { title: 'فيلا في العبور' },
};

const makeProposal = (id, name, price, days, extra = {}) => ({
  id,
  status: 'submitted',
  total_price: price,
  proposed_duration_days: days,
  scope_summary: `نطاق ${name}`,
  included_materials: null,
  excluded_work: null,
  payment_schedule_terms: 'دفعتين',
  notes: null,
  contractor: { business_name: name, years_of_experience: 5, verification_status: 'approved' },
  ...extra,
});

const proposals = [
  makeProposal('a', 'مقاول أ', 150000, 60),
  makeProposal('b', 'مقاول ب', 120000, 90),
];

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/packages/p1']}>
      <Routes>
        <Route path="/packages/:packageId" element={<ProposalComparisonPage />} />
      </Routes>
    </MemoryRouter>
  );

const headerNames = () => screen.getAllByRole('columnheader').slice(1).map((cell) => cell.textContent);

describe('ProposalComparisonPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    packageService.getPackageById.mockResolvedValue(pkg);
    proposalService.getProposalsForPackage.mockResolvedValue(proposals);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows the proposals as comparable columns with Arabic statuses', async () => {
    renderPage();
    expect(await screen.findByText('مقاول أ')).toBeTruthy();
    expect(screen.getByText('مقاول ب')).toBeTruthy();
    expect(screen.getAllByText('مقدم')).toHaveLength(2);
    expect(screen.getByText('نطاق مقاول أ')).toBeTruthy();
    expect(screen.getByText('مفتوحة')).toBeTruthy();
  });

  it('marks the lowest price and the shortest duration', async () => {
    renderPage();
    await screen.findByText('مقاول أ');
    const table = within(screen.getByRole('table'));
    expect(table.getAllByText('الأقل سعرًا')).toHaveLength(1);
    expect(table.getAllByText('الأقصر مدة')).toHaveLength(1);
    const priceRow = screen.getByText('السعر الإجمالي').closest('tr');
    expect(within(priceRow).getByText('الأقل سعرًا')).toBeTruthy();
  });

  it('sorts proposals by price then by duration', async () => {
    renderPage();
    await screen.findByText('مقاول أ');
    expect(headerNames()[0]).toContain('مقاول ب');
    fireEvent.change(screen.getByLabelText('ترتيب العروض حسب'), { target: { value: 'duration' } });
    expect(headerNames()[0]).toContain('مقاول أ');
  });

  it('shows an unverified contractor as not verified', async () => {
    proposalService.getProposalsForPackage.mockResolvedValue([
      makeProposal('c', 'مقاول ج', 100000, 30, { contractor: { business_name: 'مقاول ج', verification_status: 'pending' } }),
    ]);
    renderPage();
    expect(await screen.findByText('غير موثق')).toBeTruthy();
    expect(within(screen.getByRole('table')).queryByText('الأقل سعرًا')).toBeNull();
  });

  it('shows the accepted proposal and hides selection once assigned', async () => {
    packageService.getPackageById.mockResolvedValue({ ...pkg, status: 'assigned' });
    proposalService.getProposalsForPackage.mockResolvedValue([
      makeProposal('a', 'مقاول أ', 150000, 60, { status: 'accepted' }),
      makeProposal('b', 'مقاول ب', 120000, 90, { status: 'rejected' }),
    ]);
    renderPage();
    expect(await screen.findByText('العرض المعتمد')).toBeTruthy();
    expect(screen.getByText('مقبول')).toBeTruthy();
    expect(screen.getByText('مرفوض')).toBeTruthy();
    expect(screen.queryByText('ترسية الحزمة على هذا العرض')).toBeNull();
  });

  it('shows an empty state when there are no proposals', async () => {
    proposalService.getProposalsForPackage.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('لم يتم تقديم أي عروض حتى الآن')).toBeTruthy();
  });

  it('shows a load error and retries', async () => {
    packageService.getPackageById.mockRejectedValueOnce({ code: 'PGRST301' });
    renderPage();
    fireEvent.click(await screen.findByText('إعادة المحاولة'));
    expect(await screen.findByText('مقاول أ')).toBeTruthy();
  });
});
