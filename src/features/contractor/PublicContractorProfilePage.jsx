import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, MapPin } from 'lucide-react';
import { EmptyState } from '../../components/common/EmptyState';
import { PageHeader } from '../../components/common/PageHeader';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Spinner } from '../../components/ui/Spinner';
import { ROUTES } from '../../constants/routes';
import { contractorService } from '../../services/api/contractorService';
import { parseSupabaseError } from '../../utils/errors';
import { SPECIALIZATION_LABELS } from './contractorProfileSchema';
import { ReportButton } from '../../components/common/ReportButton';
import { useAuth } from '../../hooks/useAuth';

export function PublicContractorProfilePage() {
  const { contractorId } = useParams();
  const { user } = useAuth();
  const [contractor, setContractor] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reviewsLoading, setReviewsLoading] = useState(true);
  const [reviewsError, setReviewsError] = useState('');

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    setReviewsLoading(true);
    setReviewsError('');
    let profile = null;
    try {
      profile = await contractorService.getPublicProfile(contractorId);
      setContractor(profile);
      if (!profile) {
        setReviews([]);
        setReviewsLoading(false);
      }
    } catch (error) {
      setContractor(null);
      setLoadError(parseSupabaseError(error));
      setReviews([]);
      setReviewsLoading(false);
    } finally {
      setLoading(false);
    }

    if (!profile) return;
    try {
      setReviews(await contractorService.getPublicReviews(contractorId));
    } catch (error) {
      setReviews([]);
      setReviewsError(parseSupabaseError(error));
    } finally {
      setReviewsLoading(false);
    }
  }, [contractorId]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  if (loading) {
    return <div role="status" aria-label="جارٍ تحميل الملف المهني" className="flex justify-center py-16"><Spinner size="lg" /></div>;
  }

  if (loadError) {
    return (
      <div dir="rtl" className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <EmptyState
          title="تعذر تحميل الملف المهني"
          description={loadError}
          action={<Button size="sm" variant="outline" onClick={loadProfile}>إعادة المحاولة</Button>}
        />
      </div>
    );
  }

  if (!contractor) {
    return (
      <div dir="rtl" className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <EmptyState
          title="الملف المهني غير متاح"
          description="قد يكون الملف غير معتمد أو لم يعد متاحاً في الدليل."
          action={<Link to={ROUTES.CONTRACTOR_DIRECTORY}><Button size="sm" variant="outline">العودة إلى الدليل</Button></Link>}
        />
      </div>
    );
  }

  const portfolioText = Array.isArray(contractor.portfolio_items)
    ? contractor.portfolio_items.filter((item) => typeof item === 'string' && item.trim())
    : [];

  return (
    <div dir="rtl" className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <Link to={ROUTES.CONTRACTOR_DIRECTORY} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-foundation-primary focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-foundation-primary">
        <ArrowRight className="h-4 w-4" />
        العودة إلى دليل المقاولين
      </Link>
      <PageHeader
        title={contractor.business_name}
        description="ملف مهني لمقاول اجتاز التحقق الإداري."
        action={<ReportButton key={contractor.id} reportedType="contractor" reportedId={contractor.id} label="الإبلاغ عن المقاول" />}
      />
      <div className="grid gap-6 md:grid-cols-[280px_1fr]">
        <Card className="flex flex-col items-center gap-4 p-6 text-center">
          {contractor.avatar_url && (
            <img src={contractor.avatar_url} alt="" className="h-24 w-24 rounded-full object-cover" />
          )}
          <h2 className="text-xl font-bold text-foundation-text">{contractor.business_name}</h2>
          <p className="flex items-center gap-2 text-sm text-foundation-secondary">
            <MapPin className="h-4 w-4" />
            {contractor.city || 'المدينة غير محددة'}
          </p>
          <Badge variant="success">مقاول معتمد</Badge>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>نبذة مهنية</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <p className="whitespace-pre-line leading-[26px] text-foundation-secondary">
                {contractor.bio || 'لا توجد نبذة تعريفية مسجلة.'}
              </p>
              <p className="text-sm text-foundation-secondary">
                سنوات الخبرة: {contractor.years_of_experience}
              </p>
              <div className="flex flex-wrap gap-2">
                {(contractor.specializations || []).map((specialization) => (
                  <Badge key={specialization} variant="brand">
                    {SPECIALIZATION_LABELS[specialization] || specialization}
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>

          {portfolioText.length > 0 && (
            <Card>
              <CardHeader><CardTitle>أعمال ومشاريع مسجلة</CardTitle></CardHeader>
              <CardContent>
                <ul className="list-inside list-disc space-y-2">
                  {portfolioText.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}
                </ul>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader><CardTitle>تقييمات المقاول</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              {reviewsLoading ? (
                <div role="status" aria-label="جارٍ تحميل التقييمات" className="flex justify-center py-6">
                  <Spinner />
                </div>
              ) : reviewsError ? (
                <div role="alert" className="space-y-3 text-sm text-foundation-danger">
                  <p>{reviewsError}</p>
                  <Button size="sm" variant="outline" onClick={loadProfile}>إعادة المحاولة</Button>
                </div>
              ) : reviews.length === 0 ? (
                <p className="text-sm text-foundation-secondary">لا توجد تقييمات منشورة بعد.</p>
              ) : (
                <ul className="space-y-4">
                  {reviews.map((review) => (
                    <li key={review.id} className="rounded-lg border border-foundation-border p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold text-foundation-text">
                            التقييم العام: {review.rating_overall} من 5
                          </p>
                          <p className="mt-1 text-xs text-foundation-secondary">
                            الجودة {review.rating_quality ?? '—'} • الالتزام {review.rating_punctuality ?? '—'} • التواصل {review.rating_communication ?? '—'}
                          </p>
                          {review.created_at && (
                            <time dateTime={review.created_at} className="mt-1 block text-xs text-foundation-secondary">
                              {new Date(review.created_at).toLocaleDateString('ar-EG')}
                            </time>
                          )}
                        </div>
                        {user?.id !== review.reviewer_id && (
                          <ReportButton
                            reportedType="review"
                            reportedId={review.id}
                            label="الإبلاغ عن التقييم"
                          />
                        )}
                      </div>
                      <p className="mt-3 whitespace-pre-line text-sm leading-[26px] text-foundation-secondary">
                        {review.comment}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
