import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PageHeader } from '../../components/common/PageHeader';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/common/EmptyState';
import { Spinner } from '../../components/ui/Spinner';
import { useAuth } from '../../hooks/useAuth';
import { projectService } from '../../services/api/projectService';
import { proposalService } from '../../services/api/proposalService';
import { contractorService } from '../../services/api/contractorService';
import { parseSupabaseError } from '../../utils/errors';
import { formatCurrency } from '../../utils/formatters';
import { AlertCircle, Clock, MapPin, RotateCcw, SearchX, Wallet } from 'lucide-react';
import { SPECIALIZATION_LABELS, SPECIALIZATION_OPTIONS } from './contractorProfileSchema';
import { PackageDetailsModal } from './PackageDetailsModal';
import { CityMultiSelect } from './CityMultiSelect';
import { extractUnlistedCities } from './egyptCities';
import { ProposalBuilderModal } from './ProposalBuilderModal';
import {
  filterPackages,
  flattenBiddablePackages,
  hasActiveFilters,
  hasBudgetRangeError,
  INITIAL_FILTERS,
} from './packageDiscovery';

const ACTIVE_PROPOSAL_STATUSES = ['draft', 'submitted', 'accepted'];
const selectClass = 'w-full px-3 py-2 text-sm border border-gray-300 rounded-lg shadow-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500';

export function ContractorDiscoveryPage() {
  const { user, isContractor } = useAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [contextError, setContextError] = useState('');
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [myProfile, setMyProfile] = useState(null);
  const [biddedPackageIds, setBiddedPackageIds] = useState(() => new Set());
  const [proposalsAvailable, setProposalsAvailable] = useState(false);
  const [selected, setSelected] = useState(null);
  const [applyingToId, setApplyingToId] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    if (isContractor && user) {
      setContextError('');
      setProposalsAvailable(false);
      setBiddedPackageIds(new Set());
    }
    try {
      const projects = await projectService.getPublishedProjects();
      setItems(flattenBiddablePackages(projects));
    } catch (err) {
      setLoadError(parseSupabaseError(err));
      setLoading(false);
      return;
    }

    // Contractor-only context (verification + existing bids). Failing here must not hide the list.
    if (isContractor && user) {
      const [profileResult, proposalsResult] = await Promise.allSettled([
        contractorService.getMyProfile(user.id),
        proposalService.getMyProposals(),
      ]);
      if (profileResult.status === 'fulfilled') setMyProfile(profileResult.value);
      if (profileResult.status === 'rejected') {
        setContextError('تعذر التحقق من حالة التوثيق لهذا الحساب.');
      }
      if (proposalsResult.status === 'fulfilled') {
        setBiddedPackageIds(new Set(
          proposalsResult.value
            .filter((proposal) => ACTIVE_PROPOSAL_STATUSES.includes(proposal.status))
            .map((proposal) => proposal.package_id)
        ));
        setProposalsAvailable(true);
      }
      if (proposalsResult.status === 'rejected') {
        console.error('Failed to verify existing contractor proposals in discovery', proposalsResult.reason);
        setContextError((current) => current
          ? `${current} وتعذر تحميل العروض السابقة.`
          : 'تعذر تحميل العروض السابقة؛ لا نعرض حالة التقديم كحالة مؤكدة.');
      }
    }
    setLoading(false);
  }, [isContractor, user]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const unlistedCities = useMemo(() => extractUnlistedCities(items), [items]);
  const results = useMemo(() => filterPackages(items, filters), [items, filters]);
  const budgetRangeError = hasBudgetRangeError(filters);
  const isVerified = myProfile?.verification_status === 'approved';

  const updateFilter = (name) => (event) => setFilters((current) => ({ ...current, [name]: event.target.value }));
  const resetFilters = () => setFilters(INITIAL_FILTERS);

  const getApplyState = (item) => {
    if (!isContractor) return 'hidden';
    if (!proposalsAvailable) return 'context-unavailable';
    if (biddedPackageIds.has(item.id)) return 'already';
    if (!myProfile) return 'context-unavailable';
    return isVerified ? 'ready' : 'unverified';
  };

  const handleApply = (item) => {
    setSelected(null);
    setApplyingToId(item.id);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="تصفح المشاريع المفتوحة"
        description="استعرض حزم العمل المتاحة في المشاريع السكنية وقدّم عروض الأسعار."
      />

      {contextError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          <span>{contextError}</span>
          <Button size="sm" variant="outline" onClick={loadData}>إعادة المحاولة</Button>
        </div>
      )}

      {isContractor && myProfile && !isVerified && (
        <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          {myProfile.verification_status === 'rejected'
            ? 'تم رفض التوثيق. حدّث مستنداتك من ملفك المهني ثم ارفع مستندات مصححة لإعادة المراجعة.'
            : 'حسابك بانتظار مراجعة التوثيق. يمكنك التصفح، لكن لن تتمكن من تقديم عروض حتى اعتماد ملفك من إدارة المنصة.'}
        </div>
      )}

      {isContractor && myProfile?.verification_status === 'approved' && (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          تم اعتماد توثيق حسابك. يمكنك الآن تقديم عروض على الحزم المتاحة.
        </div>
      )}

      {/* Search + filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <Input
            label="بحث"
            placeholder="اسم الحزمة أو المشروع أو المنطقة"
            value={filters.search}
            onChange={updateFilter('search')}
          />
          <CityMultiSelect
            selected={filters.cities}
            extraCities={unlistedCities}
            onChange={(cities) => setFilters((current) => ({ ...current, cities }))}
          />
          <div>
            <label htmlFor="filter-category" className="block text-sm font-medium text-gray-700 mb-1">نوع العمل</label>
            <select id="filter-category" className={selectClass} value={filters.category} onChange={updateFilter('category')}>
              <option value="">كل الأنواع</option>
              {SPECIALIZATION_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <Input
            label="الميزانية من (ج.م)"
            type="number"
            min={0}
            inputMode="numeric"
            value={filters.minBudget}
            onChange={updateFilter('minBudget')}
          />
          <Input
            label="الميزانية إلى (ج.م)"
            type="number"
            min={0}
            inputMode="numeric"
            value={filters.maxBudget}
            onChange={updateFilter('maxBudget')}
          />
        </div>
        {filters.cities.length > 0 && (
          <ul aria-label="المدن المحددة" className="mt-3 flex flex-wrap gap-2">
            {filters.cities.map((city) => (
              <li key={city} className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">
                {city}
                <button
                  type="button"
                  aria-label={`إزالة ${city}`}
                  className="text-brand-700 hover:text-brand-900"
                  onClick={() => setFilters((current) => ({ ...current, cities: current.cities.filter((item) => item !== city) }))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-xs text-red-600 font-medium" role="alert">
            {budgetRangeError ? 'الحد الأدنى للميزانية أكبر من الحد الأقصى؛ لم يتم تطبيق فلتر الميزانية.' : ''}
          </p>
          {hasActiveFilters(filters) && (
            <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
              <RotateCcw className="w-4 h-4 ml-1" />
              مسح الفلاتر
            </Button>
          )}
        </div>
      </Card>

      {loading ? (
        <div className="flex justify-center py-12">
          <Spinner size="lg" />
        </div>
      ) : loadError ? (
        <EmptyState
          icon={AlertCircle}
          title="تعذر تحميل المشاريع"
          description={loadError}
          action={<Button variant="primary" size="sm" onClick={loadData}>إعادة المحاولة</Button>}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="لا توجد حزم عمل مفتوحة حالياً"
          description="لم يتم نشر حزم جديدة للتقديم عليها. عاود الزيارة لاحقاً."
        />
      ) : results.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="لا توجد نتائج مطابقة"
          description="جرّب تعديل البحث أو توسيع الفلاتر."
          action={<Button variant="outline" size="sm" onClick={resetFilters}>مسح الفلاتر</Button>}
        />
      ) : (
        <>
          <p className="text-sm text-gray-500" aria-live="polite">{results.length} حزمة عمل متاحة</p>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
            {results.map((item) => {
              const matchesSpecialization = myProfile?.specializations?.includes(item.category);
              return (
                <Card key={item.id} className="flex flex-col hover:border-brand-300 transition-colors">
                  <div className="flex flex-wrap items-center gap-1.5 mb-2">
                    <Badge variant="brand">{SPECIALIZATION_LABELS[item.category] || item.category}</Badge>
                    {matchesSpecialization && <Badge variant="success">يطابق تخصصك</Badge>}
                    {proposalsAvailable && biddedPackageIds.has(item.id) && <Badge variant="warning">قدّمت عرضاً</Badge>}
                  </div>
                  <h3 className="text-base font-bold text-gray-900">{item.title}</h3>
                  <p className="text-xs text-gray-500 mt-0.5">{item.project.title}</p>
                  <p className="text-xs text-gray-600 line-clamp-2 mt-2 mb-4">{item.description}</p>

                  <div className="grid grid-cols-1 gap-1.5 text-xs text-gray-600 bg-gray-50 p-2.5 rounded-lg mb-4">
                    <div className="flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-gray-400" />
                      <span>{[item.project.city, item.project.district].filter(Boolean).join(' - ')}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Wallet className="w-3.5 h-3.5 text-gray-400" />
                      <span>الميزانية: {item.estimated_budget ? formatCurrency(item.estimated_budget) : 'غير محددة'}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-gray-400" />
                      <span>المدة: {item.target_duration_days ? `${item.target_duration_days} يوم` : 'غير محددة'}</span>
                    </div>
                  </div>

                  <div className="mt-auto flex justify-end pt-2 border-t border-gray-100">
                    <Button variant="primary" size="sm" onClick={() => setSelected(item)}>
                      عرض التفاصيل
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </>
      )}

      <PackageDetailsModal
        item={selected}
        isOpen={Boolean(selected)}
        onClose={() => setSelected(null)}
        applyState={selected ? getApplyState(selected) : 'hidden'}
        onApply={handleApply}
      />

      <ProposalBuilderModal
        isOpen={Boolean(applyingToId)}
        onClose={() => setApplyingToId(null)}
        packageId={applyingToId}
        onSubmitted={() => setBiddedPackageIds((current) => new Set(current).add(applyingToId))}
      />
    </div>
  );
}