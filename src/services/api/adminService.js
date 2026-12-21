import { supabase } from '../supabase/client';

const REPORT_STATUSES = new Set(['pending', 'investigating', 'resolved', 'dismissed']);

export const adminService = {
  async getPendingVerifications() {
    const { data, error } = await supabase.rpc('admin_get_pending_verifications');
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error('Invalid contractor verification response.');
    return data;
  },

  async verifyContractor(contractorId, decision, notes = null) {
    const { data, error } = await supabase.rpc('admin_verify_contractor', {
      p_contractor_id: contractorId,
      p_decision: decision,
      p_notes: notes,
    });
    if (error) throw error;
    return data;
  },

  async getPlatformStats() {
    const { data, error } = await supabase.rpc('admin_get_dashboard_metrics');
    if (error) throw error;

    const metricKeys = [
      'totalUsers',
      'totalLandowners',
      'totalContractors',
      'pendingVerifications',
      'approvedContractors',
      'rejectedVerifications',
      'totalProjects',
      'openProjects',
      'projectsInProgress',
      'completedProjects',
      'pendingReports',
      'investigatingReports',
      'resolvedReports',
      'dismissedReports',
    ];
    if (
      !data?.counts
      || metricKeys.some((key) => !Number.isSafeInteger(data.counts[key]) || data.counts[key] < 0)
      || !Array.isArray(data.recentActivity)
    ) {
      throw new Error('Invalid dashboard metrics response.');
    }

    return data;
  },

  async getUsers({ search = '', role = '', verificationStatus = '', page = 1, pageSize = 20 } = {}) {
    if (role && !['landowner', 'contractor', 'admin'].includes(role)) {
      throw new TypeError('Unsupported user role.');
    }
    if (!Number.isInteger(page) || page < 1
      || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      throw new TypeError('Invalid pagination options.');
    }
    if (verificationStatus && !['pending', 'approved', 'rejected'].includes(verificationStatus)) {
      throw new TypeError('Unsupported verification status.');
    }
    const { data, error } = await supabase.rpc('admin_list_users', {
      p_search: search.trim(),
      p_role: role || null,
      p_verification_status: verificationStatus || null,
      p_page: page,
      p_page_size: pageSize,
    });
    if (error) throw error;
    return {
      users: data?.users || [],
      total: data?.total || 0,
      page: data?.page || page,
      pageSize: data?.pageSize || pageSize,
    };
  },

  async getProjects({ search = '', status = '', page = 1, pageSize = 20 } = {}) {
    let query = supabase
      .from('projects')
      .select('*, profiles(full_name, phone, city), project_packages(count)', { count: 'exact' })
      .order('created_at', { ascending: false });
    if (status) query = query.eq('status', status);
    if (search.trim()) query = query.ilike('title', `%${search.trim()}%`);
    const from = (page - 1) * pageSize;
    const { data, count, error } = await query.range(from, from + pageSize - 1);
    if (error) throw error;
    return { projects: data || [], total: count || 0, page, pageSize };
  },

  async getProjectById(projectId) {
    const { data, error } = await supabase
      .from('projects')
      .select('*, profiles(full_name, phone, city), project_packages(*, assigned_contractor:contractor_profiles(business_name, verification_status), proposals!proposals_package_id_fkey(count))')
      .eq('id', projectId)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  async getUserById(userId) {
    const { data, error } = await supabase.rpc('admin_get_user_by_id', {
      p_user_id: userId,
    });
    if (error) throw error;
    return data;
  },

  async getAuditLogs({ action = '', search = '', page = 1, pageSize = 20 } = {}) {
    let query = supabase
      .from('audit_logs')
      .select('*, actor:profiles!audit_logs_actor_id_fkey(full_name, role)', { count: 'exact' })
      .order('created_at', { ascending: false });
    if (action) query = query.eq('action', action);
    if (search.trim()) query = query.or(`entity_type.ilike.%${search.trim()}%,action.ilike.%${search.trim()}%`);
    const from = (page - 1) * pageSize;
    const { data, count, error } = await query.range(from, from + pageSize - 1);
    if (error) throw error;
    return { logs: data || [], total: count || 0, page, pageSize };
  },

  async getReports({ status = '', search = '', page = 1, pageSize = 20 } = {}) {
    if (status && !REPORT_STATUSES.has(status)) throw new TypeError('Unsupported report status.');
    let query = supabase
      .from('reports')
      .select('*, reporter:profiles!reports_reporter_id_fkey(full_name, role)', { count: 'exact' })
      .order('created_at', { ascending: false });
    if (status) query = query.eq('status', status);
    if (search.trim()) query = query.ilike('reason', `%${search.trim()}%`);
    const from = (page - 1) * pageSize;
    const { data, count, error } = await query.range(from, from + pageSize - 1);
    if (error) throw error;
    return { reports: data || [], total: count || 0, page, pageSize };
  },

  async updateReport(reportId, { status, adminNotes = '' }) {
    if (!REPORT_STATUSES.has(status)) throw new TypeError('Unsupported report status.');
    if (typeof adminNotes !== 'string') throw new TypeError('Report notes must be text.');
    if (!['investigating', 'resolved', 'dismissed'].includes(status)) {
      throw new TypeError('Unsupported report resolution state.');
    }

    const { data, error } = await supabase.rpc('resolve_admin_report', {
      p_report_id: reportId,
      p_status: status,
      p_admin_notes: adminNotes.trim() || null,
    });
    if (error) throw error;
    return data;
  },
};
