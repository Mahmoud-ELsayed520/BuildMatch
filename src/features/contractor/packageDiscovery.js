import { cityMatches } from './egyptCities';

// BM-016 helpers: turn published projects into a flat list of packages contractors can bid on.

// Mirrors the proposals_insert_policy rule: bids are accepted while the package is open or under review.
export const BIDDABLE_PACKAGE_STATUSES = ['open', 'under_review'];

export const CONSTRUCTION_TYPE_LABELS = {
  concrete_skeleton: 'هيكل خرساني',
  full_turnkey: 'تسليم مفتاح كامل',
  finishing_only: 'تشطيبات فقط',
  renovation: 'ترميم',
  structural_extension: 'توسعة إنشائية',
};

export const INITIAL_FILTERS = {
  search: '',
  city: '',
  cities: [],
  category: '',
  minBudget: '',
  maxBudget: '',
};

/** Flatten projects -> packages that are still open for bids; newest first. */
export function flattenBiddablePackages(projects = []) {
  const items = (projects || []).flatMap((project) => {
    const { project_packages: packages = [], ...projectInfo } = project;
    return (packages || [])
      .filter((pkg) => BIDDABLE_PACKAGE_STATUSES.includes(pkg.status))
      .map((pkg) => ({ ...pkg, project: projectInfo }));
  });
  return items.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

export function extractCities(items = []) {
  const seen = [];
  for (const item of items || []) {
    const city = item?.project?.city;
    if (typeof city === 'string' && city.trim() && !seen.some((existing) => cityMatches(existing, city))) {
      seen.push(city.trim());
    }
  }
  return seen;
}

export function parseBudgetInput(value) {
  if (value === '' || value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

export function hasBudgetRangeError({ minBudget, maxBudget }) {
  const min = parseBudgetInput(minBudget);
  const max = parseBudgetInput(maxBudget);
  return min !== null && max !== null && min > max;
}

export function hasActiveFilters(filters) {
  return Object.values(filters).some((value) =>
    Array.isArray(value) ? value.length > 0 : String(value ?? '').trim() !== ''
  );
}

export function filterPackages(items, filters) {
  const search = String(filters.search || '').trim().toLowerCase();
  const min = parseBudgetInput(filters.minBudget);
  const max = parseBudgetInput(filters.maxBudget);
  const applyBudget = !hasBudgetRangeError(filters);

  const selectedCities = [
    ...(Array.isArray(filters.cities) ? filters.cities : []),
    ...(filters.city ? [filters.city] : []),
  ].filter(Boolean);

  return items.filter((item) => {
    if (
      selectedCities.length > 0 &&
      !selectedCities.some((city) => cityMatches(item.project?.city, city))
    ) {
      return false;
    }
    if (filters.category && item.category !== filters.category) return false;

    if (applyBudget && (min !== null || max !== null)) {
      const budget =
        item.estimated_budget === null || item.estimated_budget === undefined
          ? null
          : Number(item.estimated_budget);
      if (budget === null) return false; // package without a budget can't match a budget filter
      if (min !== null && budget < min) return false;
      if (max !== null && budget > max) return false;
    }

    if (search) {
      const haystack = [item.title, item.project?.title, item.project?.city, item.project?.district]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  });
}