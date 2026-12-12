import { supabase } from '../supabase/client';

const PACKAGE_DRAFT_FIELDS = ['title', 'category', 'description', 'scope_of_work', 'estimated_budget', 'target_duration_days'];

const pickDraftFields = (packageData) => Object.fromEntries(PACKAGE_DRAFT_FIELDS
  .filter((field) => packageData[field] !== undefined)
  .map((field) => [field, packageData[field]]));

export const packageService = {
  async getPackagesByProject(projectId) {
    const { data, error } = await supabase
      .from('project_packages')
      .select('*, proposals!proposals_package_id_fkey(count), assigned_contractor:contractor_profiles(business_name)')
      .eq('project_id', projectId)
      .order('created_at', { ascending: true });

    if (error) throw error;
    return data;
  },

  async getPackageById(packageId) {
    const { data, error } = await supabase
      .from('project_packages')
      .select('*, projects(*), assigned_contractor:contractor_profiles(id, business_name, verification_status), milestones(*)')
      .eq('id', packageId)
      .single();

    if (error) throw error;
    return data;
  },

  async createPackage(projectId, packageData) {
    const { data, error } = await supabase
      .from('project_packages')
      .insert({ ...pickDraftFields(packageData), project_id: projectId })
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  async updatePackage(packageId, packageData) {
    const { data, error } = await supabase
      .from('project_packages')
      .update(pickDraftFields(packageData))
      .eq('id', packageId)
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  async publishPackage(packageId) {
    const { data, error } = await supabase.rpc('publish_project_package', {
      p_package_id: packageId,
    });

    if (error) throw error;
    return data;
  },
};
