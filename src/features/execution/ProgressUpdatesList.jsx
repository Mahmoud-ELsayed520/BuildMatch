import React, { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { BUCKETS, storageService } from '../../services/storage/storageService';
import { parseSupabaseError } from '../../utils/errors';

const SIGNED_URL_SECONDS = 300;

function getPhotoPaths(update) {
  return Array.isArray(update?.photos) ? update.photos.filter((p) => typeof p === 'string') : [];
}

function ProgressUpdateItem({ update }) {
  const paths = getPhotoPaths(update);
  const [urls, setUrls] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleShowPhotos = async () => {
    setLoading(true);
    setError('');

    try {
      const results = await Promise.allSettled(
        paths.map((path) =>
          storageService.createSignedUrl(
            BUCKETS.PROGRESS_PHOTOS,
            path,
            SIGNED_URL_SECONDS,
          ),
        ),
      );
      const failedResults = results.filter((result) => result.status === 'rejected');

      setUrls(
        results.reduce((successfulUrls, result, index) => {
          if (result.status === 'fulfilled') {
            successfulUrls.push({ path: paths[index], url: result.value, index });
          }
          return successfulUrls;
        }, []),
      );
      if (failedResults.length > 0) {
        setError(parseSupabaseError(failedResults[0].reason));
      }
    } catch (err) {
      setError(parseSupabaseError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <li className="rounded-md bg-gray-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
        <span>نسبة الإنجاز: {Number(update.percentage_completed ?? 0).toLocaleString('ar-EG')}%</span>
        {update.created_at && <span>{new Date(update.created_at).toLocaleDateString('ar-EG')}</span>}
      </div>
      <p className="mt-1 text-sm text-gray-800">{update.notes}</p>

      {paths.length > 0 && (urls.length === 0 || error) && (
        <Button size="sm" variant="outline" className="mt-2" onClick={handleShowPhotos} loading={loading}>
          {`عرض الصور (${paths.length.toLocaleString('en-US')})`}
        </Button>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {error}
        </p>
      )}
      {urls.length > 0 && (
        <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-2">
          {urls.map(({ path, url, index }) => (
            <img
              key={path}
              src={url}
              alt={`صورة تقدم ${index + 1}`}
              className="h-24 w-full rounded-md object-cover"
            />
          ))}
        </div>
      )}
    </li>
  );
}

export function ProgressUpdatesList({ updates }) {
  const list = Array.isArray(updates) ? updates : [];
  if (list.length === 0) return null;

  const sorted = [...list].sort(
    (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime(),
  );

  return (
    <div className="mt-3">
      <p className="mb-2 text-xs font-semibold text-gray-700">تحديثات التقدم</p>
      <ul className="space-y-2">
        {sorted.map((update) => (
          <ProgressUpdateItem key={update.id} update={update} />
        ))}
      </ul>
    </div>
  );
}