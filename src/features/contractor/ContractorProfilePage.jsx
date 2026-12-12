import React, { useCallback, useEffect, useState } from 'react';
import { PageHeader } from '../../components/common/PageHeader';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Spinner } from '../../components/ui/Spinner';
import { EmptyState } from '../../components/common/EmptyState';
import { useAuth } from '../../hooks/useAuth';
import { useNotification } from '../../context/NotificationContext';
import { contractorService } from '../../services/api/contractorService';
import { parseSupabaseError } from '../../utils/errors';
import { ShieldCheck, AlertCircle, Pencil } from 'lucide-react';
import { ContractorProfileForm } from './ContractorProfileForm';
import { VerificationDocumentsCard } from './VerificationDocumentsCard';
import { SPECIALIZATION_LABELS } from './contractorProfileSchema';

const VERIFICATION_UI = {
  approved: { label: 'موثق ومعتمد', variant: 'success' },
  pending: { label: 'قيد المراجعة', variant: 'warning' },
  rejected: { label: 'مرفوض', variant: 'danger' },
};

export function ContractorProfilePage() {
  const { user } = useAuth();
  const { showNotification } = useNotification();
  const [profile, setProfile] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [editing, setEditing] = useState(false);
  const [saveError, setSaveError] = useState('');

  const loadContractorData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setLoadError('');
    try {
      const [cpData, docData] = await Promise.all([
        contractorService.getMyProfile(user.id),
        contractorService.getMyVerificationDocuments(user.id),
      ]);
      setProfile(cpData);
      setDocuments(docData);
    } catch (err) {
      setLoadError(parseSupabaseError(err));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadContractorData();
  }, [loadContractorData]);

  // The service validates editable fields and relies on the authenticated row policy.
  const handleSaveProfile = async (values) => {
    setSaveError('');
    try {
      const updated = await contractorService.updateMyProfile(user.id, {
        business_name: values.business_name,
        bio: values.bio,
        years_of_experience: values.years_of_experience,
        specializations: values.specializations,
      });
      setProfile((current) => ({ ...current, ...updated }));
      setEditing(false);
      showNotification('تم حفظ بيانات الملف بنجاح', 'success');
    } catch (err) {
      setSaveError(parseSupabaseError(err));
      throw err;
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="lg" />
      </div>
    );
  }

  if (loadError) {
    return (
      <EmptyState
        icon={AlertCircle}
        title="تعذر تحميل الملف المهني"
        description={loadError}
        action={<Button variant="primary" size="sm" onClick={loadContractorData}>إعادة المحاولة</Button>}
      />
    );
  }

  if (!profile) {
    return (
      <EmptyState
        icon={AlertCircle}
        title="لم يتم العثور على ملف مقاول لحسابك"
        description="يتم إنشاء الملف تلقائياً عند التسجيل كمقاول. تواصل مع الدعم إذا استمرت المشكلة."
      />
    );
  }

  const verification = VERIFICATION_UI[profile.verification_status] || VERIFICATION_UI.pending;
  const specializations = profile.specializations || [];
  const isIncomplete = !profile.bio || specializations.length === 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="الملف المهني والتوثيق الهندسي"
        description="إدارة بيانات شركتك أو مكتبك الهندسي ومتابعة حالة التوثيق الإداري."
      />

      {isIncomplete && !editing && (
        <div role="status" className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          <span>أكمل ملفك المهني (النبذة والتخصصات) لتبدو أكثر موثوقية أمام أصحاب المشاريع.</span>
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>إكمال الملف</Button>
        </div>
      )}

      {saveError && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {saveError}
        </div>
      )}

      {profile.verification_status === 'approved' && (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          تم اعتماد التوثيق بنجاح. يمكن حسابك تقديم عروض ومتابعة التقديمات المتاحة.
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Verification status */}
        <Card className="md:col-span-1">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-brand-600" />
              حالة التوثيق بالمنصة
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-gray-500">الحالة:</span>
              <Badge variant={verification.variant}>{verification.label}</Badge>
            </div>
            {profile.verification_status === 'rejected' && (
              <p className="rounded-lg bg-red-50 p-2.5 text-xs text-red-700">
                {profile.verification_notes
                  ? `سبب الرفض: ${profile.verification_notes}`
                  : 'تم رفض التوثيق. ارفع مستندات مصححة وأعد إرسالها للمراجعة.'}
              </p>
            )}
            <p className="text-xs text-gray-500 leading-relaxed">
              تقديم العروض على حزم العمل يتطلب حساباً موثقاً من قبل إدارة المنصة بعد تدقيق السجل التجاري والمستندات.
            </p>
          </CardContent>
        </Card>

        {/* Company info: view / edit */}
        <Card className="md:col-span-2">
          <CardHeader className="flex justify-between items-center">
            <CardTitle className="text-base">بيانات الكيان الهندسي</CardTitle>
            {!editing && (
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                <Pencil className="w-4 h-4 ml-1" />
                تعديل
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {editing ? (
              <ContractorProfileForm
                profile={profile}
                onSave={handleSaveProfile}
                onCancel={() => setEditing(false)}
              />
            ) : (
              <div className="space-y-3">
                <div>
                  <div className="text-xs text-gray-400">اسم الكيان / المقاول</div>
                  <div className="text-sm font-semibold text-gray-900 mt-0.5">{profile.business_name || 'غير محدد'}</div>
                </div>
                <div>
                  <div className="text-xs text-gray-400">سنوات الخبرة</div>
                  <div className="text-sm text-gray-800 mt-0.5">{profile.years_of_experience || 0} سنوات في السوق المصري</div>
                </div>
                <div>
                  <div className="text-xs text-gray-400">التخصصات</div>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {specializations.length === 0 ? (
                      <span className="text-sm text-gray-500">لم يتم تحديد تخصصات بعد.</span>
                    ) : (
                      specializations.map((value) => (
                        <Badge key={value} variant="brand">{SPECIALIZATION_LABELS[value] || value}</Badge>
                      ))
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-gray-400">نبذة تعريفية</div>
                  <p className="text-sm text-gray-700 mt-0.5">{profile.bio || 'لا توجد نبذة مسجلة حتى الآن.'}</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* BM-015: verification documents */}
      <VerificationDocumentsCard
        userId={user.id}
        documents={documents}
        verificationStatus={profile.verification_status}
        onDocumentUploaded={(doc) => setDocuments((current) => [doc, ...current])}
      />
    </div>
  );
}
