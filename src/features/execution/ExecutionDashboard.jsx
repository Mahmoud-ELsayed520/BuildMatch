import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Hammer } from 'lucide-react';
import { PageHeader } from '../../components/common/PageHeader';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Spinner } from '../../components/ui/Spinner';
import { EmptyState } from '../../components/common/EmptyState';
import { executionService } from '../../services/api/executionService';
import { parseSupabaseError } from '../../utils/errors';
import { ExecutionPackageCard } from './ExecutionPackageCard';

export function ExecutionDashboard() {
  const [packages, setPackages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function loadPackages() {
      setLoading(true);
      setErrorMessage('');
      try {
        const data = await executionService.getMyExecutionPackages();
        if (!cancelled) setPackages(data || []);
      } catch (err) {
        if (!cancelled) setErrorMessage(parseSupabaseError(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadPackages();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const handleRetry = useCallback(() => setReloadKey((k) => k + 1), []);

  let content;
  if (loading) {
    content = (
      <div className="flex justify-center py-12">
        <Spinner size="lg" />
      </div>
    );
  } else if (errorMessage) {
    content = (
      <div role="alert" className="flex flex-col items-center text-center py-8 gap-3">
        <AlertCircle className="w-8 h-8 text-red-500" />
        <p className="text-sm text-red-700">{errorMessage}</p>
        <Button variant="outline" onClick={handleRetry}>
          إعادة المحاولة
        </Button>
      </div>
    );
  } else if (packages.length === 0) {
    content = (
      <EmptyState
        title="لا توجد حزم عمل قيد التنفيذ حالياً"
        description="عند ترسية وتعيين مقاول على إحدى حزم العمل، ستظهر خطة التنفيذ والمراحل الميدانية هنا."
      />
    );
  } else {
    content = (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {packages.map((pkg) => (
          <ExecutionPackageCard key={pkg.id} pkg={pkg} />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="متابعة تنفيذ حزم العمل"
        description="تتبع مراحل التنفيذ، التقارير الميدانية المصورة، واعتماد طلبات التعديل (Change Requests)."
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Hammer className="w-5 h-5 text-amber-600" />
            حزم العمل النشطة قيد الإنجاز
          </CardTitle>
        </CardHeader>
        <CardContent>{content}</CardContent>
      </Card>
    </div>
  );
}
