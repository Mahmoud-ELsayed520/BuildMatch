import { describe, it, expect } from 'vitest';
import {
  extractCities,
  filterPackages,
  flattenBiddablePackages,
  hasBudgetRangeError,
  INITIAL_FILTERS,
} from './packageDiscovery';

const projects = [
  {
    id: 'p1', title: 'فيلا التجمع', city: 'القاهرة', district: 'التجمع الخامس', created_at: '2026-11-01',
    project_packages: [
      { id: 'a', title: 'الهيكل الخرساني', category: 'concrete_skeleton', status: 'open', estimated_budget: 1200000, created_at: '2026-11-01' },
      { id: 'b', title: 'السباكة', category: 'plumbing_sanitary', status: 'assigned', estimated_budget: 300000, created_at: '2026-11-02' },
      { id: 'c', title: 'الكهرباء', category: 'electrical', status: 'draft', estimated_budget: 200000, created_at: '2026-11-03' },
    ],
  },
  {
    id: 'p2', title: 'عمارة الإسكندرية', city: 'الإسكندرية', district: null, created_at: '2026-11-10',
    project_packages: [
      { id: 'd', title: 'الدهانات', category: 'painting', status: 'under_review', estimated_budget: null, created_at: '2026-11-10' },
      { id: 'e', title: 'الأرضيات', category: 'flooring_tiling', status: 'completed', estimated_budget: 90000, created_at: '2026-11-11' },
    ],
  },
];

describe('packageDiscovery', () => {
  const items = flattenBiddablePackages(projects);

  it('keeps only packages that can still receive bids, newest first', () => {
    expect(items.map((item) => item.id)).toEqual(['d', 'a']);
    expect(items[0].project.title).toBe('عمارة الإسكندرية');
    expect(items[0].project.project_packages).toBeUndefined();
  });

  it('filters by city and category', () => {
    expect(filterPackages(items, { ...INITIAL_FILTERS, city: 'القاهرة' }).map((i) => i.id)).toEqual(['a']);
    expect(filterPackages(items, { ...INITIAL_FILTERS, category: 'painting' }).map((i) => i.id)).toEqual(['d']);
  });

  it('filters by budget range and excludes packages without a budget', () => {
    expect(filterPackages(items, { ...INITIAL_FILTERS, minBudget: '1000000' }).map((i) => i.id)).toEqual(['a']);
    expect(filterPackages(items, { ...INITIAL_FILTERS, maxBudget: '500000' })).toEqual([]);
  });

  it('ignores an invalid budget range instead of hiding everything', () => {
    const filters = { ...INITIAL_FILTERS, minBudget: '900', maxBudget: '100' };
    expect(hasBudgetRangeError(filters)).toBe(true);
    expect(filterPackages(items, filters)).toHaveLength(2);
  });

  it('searches package title, project title and district', () => {
    expect(filterPackages(items, { ...INITIAL_FILTERS, search: 'التجمع' }).map((i) => i.id)).toEqual(['a']);
    expect(filterPackages(items, { ...INITIAL_FILTERS, search: 'دهانات' }).map((i) => i.id)).toEqual(['d']);
  });

  it('lists unique cities', () => {
    expect(extractCities(items)).toHaveLength(2);
  });
});
