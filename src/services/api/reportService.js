import { supabase } from '../supabase/client';

const REPORTED_TYPES = new Set(['project', 'contractor', 'proposal', 'review']);

export const reportService = {
  async submitReport({ reportedType, reportedId, reason }) {
    if (!REPORTED_TYPES.has(reportedType) || typeof reportedId !== 'string' || !reportedId.trim()) {
      throw new TypeError('A supported report target is required.');
    }
    const targetId = reportedId.trim();

    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (!trimmedReason) throw new TypeError('A report reason is required.');

    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError) throw authError;
    if (!authData?.user?.id) {
      const error = new Error('You must be signed in to submit a report.');
      error.code = '42501';
      throw error;
    }

    const { data, error } = await supabase
      .from('reports')
      .insert({
        reporter_id: authData.user.id,
        reported_type: reportedType,
        reported_id: targetId,
        reason: trimmedReason,
      })
      .select('id, status, reported_type, reported_id')
      .single();

    if (error) throw error;
    return data;
  },
};
