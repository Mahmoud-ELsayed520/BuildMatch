import { supabase } from '../supabase/client';
import { BUCKETS, storageService } from '../storage/storageService';
import { contractorProfileSchema, SPECIALIZATION_OPTIONS } from '../../features/contractor/contractorProfileSchema';

export const VERIFICATION_DOCUMENT_TYPES = ['commercial_register', 'tax_card', 'syndicate_id', 'id_card', 'insurance_certificate', 'other'];

async function requireLandownerDirectoryAccess() {
  const { data: { user } = {}, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!user) throw Object.assign(new Error('Authentication required'), { code: 'AUTH_REQUIRED' });

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();
  if (profileError) throw profileError;
  if (profile?.role !== 'landowner') {
    throw Object.assign(new Error('Landowner access required'), { code: '42501' });
  }
}

function assertPageOptions(page, pageSize) {
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw new Error('Invalid directory pagination options.');
  }
}

export const contractorService = {
  async getDirectoryContractors({ search = '', city = '', specialization = '', page = 1, pageSize = 20 } = {}) {
    await requireLandownerDirectoryAccess();
    assertPageOptions(page, pageSize);

    let query = supabase
      .from('contractor_public_directory')
      .select('id, business_name, bio, specializations, years_of_experience, portfolio_items, city, avatar_url', { count: 'exact' })
      .order('business_name', { ascending: true });

    if (search.trim()) query = query.ilike('business_name', `%${search.trim()}%`);
    if (city.trim()) query = query.ilike('city', `%${city.trim()}%`);
    if (specialization && SPECIALIZATION_OPTIONS.some(([value]) => value === specialization)) {
      query = query.contains('specializations', [specialization]);
    }

    const from = (page - 1) * pageSize;
    const { data, count, error } = await query.range(from, from + pageSize - 1);
    if (error) throw error;
    return { contractors: data || [], total: count || 0, page, pageSize };
  },

  async getPublicProfile(contractorId) {
    await requireLandownerDirectoryAccess();
    if (typeof contractorId !== 'string' || contractorId.trim() === '') {
      throw new Error('A contractor ID is required.');
    }
    const { data, error } = await supabase.rpc('get_public_contractor_profile', {
      p_contractor_id: contractorId,
    });
    if (error) throw error;
    return data;
  },

  async getPublicReviews(contractorId) {
    await requireLandownerDirectoryAccess();
    if (typeof contractorId !== 'string' || contractorId.trim() === '') {
      throw new Error('A contractor ID is required.');
    }

    const { data, error } = await supabase
      .from('reviews')
      .select('id, reviewer_id, contractor_id, rating_overall, rating_quality, rating_punctuality, rating_communication, comment, created_at')
      .eq('contractor_id', contractorId)
      .eq('status', 'published')
      .order('created_at', { ascending: false });

    if (error) throw error;
    return data;
  },

  async getMyProfile(userId) {
    const { data: { user } = {}, error: authError } = await supabase.auth.getUser();
    if (authError) throw authError;
    if (!user) throw Object.assign(new Error('Authentication required'), { code: 'AUTH_REQUIRED' });
    if (user.id !== userId) {
      throw Object.assign(new Error('Cannot read another contractor profile'), { code: '42501' });
    }

    const { data, error } = await supabase.rpc('get_my_contractor_profile');
    if (error) throw error;
    return data;
  },

  async updateMyProfile(userId, profileData) {
    const { data: { user } = {}, error: authError } = await supabase.auth.getUser();
    if (authError) throw authError;
    if (!user) throw Object.assign(new Error('Unauthenticated'), { code: 'AUTH_REQUIRED' });
    if (user.id !== userId) {
      throw Object.assign(new Error('Cannot update another contractor profile'), { code: '42501' });
    }

    const editableFields = contractorProfileSchema.parse(profileData);
    const { data, error } = await supabase.rpc('update_my_contractor_profile', {
      p_business_name: editableFields.business_name,
      p_bio: editableFields.bio,
      p_years_of_experience: editableFields.years_of_experience,
      p_specializations: editableFields.specializations,
    });
    if (error) throw error;
    return data;
  },

  async getMyVerificationDocuments(userId) {
    const { data, error } = await supabase.from('verification_documents').select('*').eq('contractor_id', userId).order('uploaded_at', { ascending: false });
    if (error) throw error;
    return data;
  },

  async uploadVerificationDocument(userId, documentType, file) {
    if (!VERIFICATION_DOCUMENT_TYPES.includes(documentType)) throw new Error('Unsupported verification document type.');
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `${userId}/${Date.now()}-${safeName}`;
    const stored = await storageService.uploadFile(BUCKETS.VERIFICATION_DOCS, path, file);
    const { data, error } = await supabase.from('verification_documents').insert({
      contractor_id: userId,
      document_type: documentType,
      file_path: stored.path,
      file_name: file.name,
      file_size_bytes: file.size,
      mime_type: file.type,
    }).select().single();
    if (error) {
      // This object was just uploaded by this caller and is covered by the owner delete policy.
      await storageService.deleteFile(BUCKETS.VERIFICATION_DOCS, stored.path).catch(() => {});
      throw error;
    }
    return data;
  },

  async getVerificationDocumentUrl(path) {
    return storageService.createSignedUrl(BUCKETS.VERIFICATION_DOCS, path, 300);
  },
};
