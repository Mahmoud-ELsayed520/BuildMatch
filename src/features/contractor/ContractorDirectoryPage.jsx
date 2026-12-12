import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Search } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/common/EmptyState';
import { PageHeader } from '../../components/common/PageHeader';
import { Spinner } from '../../components/ui/Spinner';
import { Input } from '../../components/ui/Input';
import { ROUTES } from '../../constants/routes';
import { contractorService } from '../../services/api/contractorService';
import { parseSupabaseError } from '../../utils/errors';
import { SPECIALIZATION_LABELS, SPECIALIZATION_OPTIONS } from './contractorProfileSchema';

const PAGE_SIZE = 20;

export function ContractorDirectoryPage() {
  const [filters, setFilters] = useState({ search: '', city: '', specialization: '' });
  const [appliedFilters, setAppliedFilters] = useState(filters);
  const [page, setPage] = useState(1);
  const [contractors, setContractors] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const result = await contractorService.getDirectoryContractors({
        ...appliedFilters,
        page,
        pageSize: PAGE_SIZE,
      });
      setContractors(result.contractors);
      setTotal(result.total);
    } catch (error) {
      setLoadError(parseSupabaseError(error));
    } finally {
      setLoading(false);
    }
  }, [appliedFilters, page]);

  useEffect(() => {
    loadDirectory();
  }, [loadDirectory]);

  const submitFilters = (event) => {
    event.preventDefault();
    setPage(1);
    setAppliedFilters({
      search: filters.search.trim(),
      city: filters.city.trim(),
      specialization: filters.specialization,
    });
  };

  const totalPages = Math.ceil(total / PAGE_SIZE);
  const hasAppliedFilters = Object.values(appliedFilters).some(Boolean);

  return (
    <div dir="rtl" className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        title="دليل المقاولين المعتمدين"
        description="استعرض الملفات المهنية للمقاولين الذين اجتازوا التحقق."
      />

      <Card>
        <form onSubmit={submitFilters} className="grid gap-4 md:grid-cols-[1fr_1fr_1fr_auto] md:items-end">
          <Input
            label="اسم المقاول"
            value={filters.search}
            onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))}
          />
          <Input
            label="المدينة"
            value={filters.city}
            onChange={(event) => setFilters((current) => ({ ...current, city: event.target.value }))}
          />
          <div>
            <label htmlFor="contractor-specialization" className="mb-1 block text-sm font-semibold leading-[23px] text-foundation-text">
              التخصص
            </label>
            <select
              id="contractor-specialization"
              value={filters.specialization}
              onChange={(event) => setFilters((current) => ({ ...current, specialization: event.target.value }))}
              className="w-full rounded-[4px] border border-foundation-border bg-foundation-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-foundation-primary"
            >
              <option value="">كل التخصصات</option>
              {SPECIALIZATION_OPTIONS.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
          <Button type="submit" className="min-h-10">
            <Search className="ml-2 h-4 w-4" />
            بحث
          </Button>
        </form>
      </Card>

      {loading ? (
        <div className="flex justify-center py-16" role="status" aria-label="جارٍ تحميل المقاولين">
          <Spinner size="lg" />
        </div>
      ) : loadError ? (
        <div role="alert" className="rounded-lg border border-foundation-danger bg-foundation-danger-tint p-4 text-sm text-foundation-danger">
          <p>{loadError}</p>
          <Button className="mt-3" size="sm" variant="outline" onClick={loadDirectory}>إعادة المحاولة</Button>
        </div>
      ) : contractors.length === 0 ? (
        <EmptyState
          title={total === 0 && !hasAppliedFilters ? 'لا يوجد مقاولون معتمدون للعرض حالياً' : 'لا توجد نتائج مطابقة'}
          description={total === 0 && !hasAppliedFilters
            ? 'سيظهر هنا ملف المقاول بعد اكتمال التحقق الإداري.'
            : 'عدّل معايير البحث ثم حاول مرة أخرى.'}
        />
      ) : (
        <>
          <p className="text-sm text-foundation-secondary" aria-live="polite">
            {total} مقاول معتمد
          </p>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {contractors.map((contractor) => (
              <Card key={contractor.id} className="flex h-full flex-col gap-4 p-5">
                <div className="flex items-start gap-3">
                  {contractor.avatar_url ? (
                    <img
                      src={contractor.avatar_url}
                      alt=""
                      className="h-14 w-14 rounded-full object-cover"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-foundation-active-tint text-lg font-bold text-foundation-primary" aria-hidden="true">
                      {(contractor.business_name || 'م').slice(0, 1)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <h2 className="text-lg font-bold text-foundation-text">{contractor.business_name}</h2>
                    <p className="mt-1 flex items-center gap-1 text-sm text-foundation-secondary">
                      <MapPin className="h-4 w-4 shrink-0" />
                      {contractor.city || 'المدينة غير محددة'}
                    </p>
                  </div>
                </div>
                <p className="line-clamp-3 text-sm leading-[26px] text-foundation-secondary">
                  {contractor.bio || 'لا توجد نبذة تعريفية مسجلة.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  {(contractor.specializations || []).map((specialization) => (
                    <Badge key={specialization} variant="brand">
                      {SPECIALIZATION_LABELS[specialization] || specialization}
                    </Badge>
                  ))}
                </div>
                <p className="text-sm text-foundation-secondary">
                  الخبرة: {contractor.years_of_experience} سنة
                </p>
                <Link
                  to={`${ROUTES.CONTRACTOR_DIRECTORY}/${encodeURIComponent(contractor.id)}`}
                  className="mt-auto inline-flex min-h-11 items-center justify-center rounded-lg border border-foundation-border px-4 py-2 text-sm font-semibold text-foundation-primary hover:bg-foundation-background focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-foundation-primary"
                >
                  عرض الملف المهني
                </Link>
              </Card>
            ))}
          </div>
          {totalPages > 1 && (
            <nav aria-label="صفحات دليل المقاولين" className="flex items-center justify-between border-t border-foundation-border pt-4">
              <p className="text-sm text-foundation-secondary">الصفحة {page} من {totalPages}</p>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>
                  السابق
                </Button>
                <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((current) => current + 1)}>
                  التالي
                </Button>
              </div>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
