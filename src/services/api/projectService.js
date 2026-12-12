import { supabase } from '../supabase/client';

export const projectService = {
  async getMyProjects() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Unauthenticated');

    const { data, error } = await supabase
      .from('projects')
      .select('*, project_packages(count)')
      .eq('owner_id', user.id)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return data;
  },

  async getPublishedProjects({ city, search } = {}) {
    let query = supabase
      .from('projects')
      .select('*, profiles(full_name), project_packages!inner(*)')
      .in('status', ['open_for_proposals', 'under_review'])
      .in('project_packages.status', ['open', 'under_review'])
      .order('created_at', { ascending: false });

    if (city) query = query.eq('city', city);
    if (search) query = query.ilike('title', `%${search}%`);

    const { data, error } = await query;
    if (error) throw error;
    return data;
  },

  async getProjectById(projectId) {
    const { data, error } = await supabase
      .from('projects')
      .select('*, profiles(full_name, phone), project_files(*), project_packages(*)')
      .eq('id', projectId)
      .single();

    if (error) throw error;
    return data;
  },

  async createProject(projectData) {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Unauthenticated');

    const { data, error } = await supabase
      .from('projects')
      .insert({ ...projectData, owner_id: user.id })
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  async updateProject(projectId, updates) {
    const { data, error } = await supabase
      .from('projects')
      .update(updates)
      .eq('id', projectId)
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  async publishProject(projectId) {
    const { data, error } = await supabase.rpc('publish_project', {
      p_project_id: projectId,
    });
    if (error) throw error;
    return data;
  },

  async cancelProject(projectId) {
    const { data, error } = await supabase.rpc('cancel_project', {
      p_project_id: projectId,
    });
    if (error) throw error;
    if (!data || data.status !== 'cancelled') {
      throw new Error('Project cancellation did not return the cancelled state.');
    }
    return data;
  },
};
