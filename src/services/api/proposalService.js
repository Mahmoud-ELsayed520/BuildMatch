import { supabase } from '../supabase/client';

const PROPOSAL_FIELDS = [
  'total_price', 'currency', 'proposed_duration_days', 'scope_summary',
  'included_materials', 'excluded_work', 'payment_schedule_terms', 'notes',
];
const PROPOSAL_EDIT_FIELDS = [
  'proposed_duration_days', 'scope_summary',
  'included_materials', 'excluded_work', 'payment_schedule_terms', 'notes',
];

function pickProposalFields(values) {
  return Object.fromEntries(PROPOSAL_FIELDS
    .filter((field) => values[field] !== undefined)
    .map((field) => [field, values[field]]));
}

function pickProposalEditFields(values) {
  return Object.fromEntries(PROPOSAL_EDIT_FIELDS
    .filter((field) => values[field] !== undefined)
    .map((field) => [field, values[field]]));
}

export const proposalService = {
  async getProposalsForPackage(packageId) {
    const { data, error } = await supabase
      .from('proposals')
      .select('*, contractor:contractor_profiles(id, business_name, verification_status, years_of_experience), proposal_items(*)')
      .eq('package_id', packageId)
      .order('total_price', { ascending: true });

    if (error) throw error;
    return data;
  },

  async getMyProposals() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Unauthenticated');

    const { data, error } = await supabase
      .from('proposals')
      .select('*, package:project_packages!proposals_package_id_fkey(*, project:projects(title, city)), proposal_items(*)')
      .eq('contractor_id', user.id)
      .order('created_at', { ascending: false });

    if (error) throw error;
    if (!Array.isArray(data)) throw new Error('Invalid contractor proposals response.');
    return data;
  },

  async submitProposalWithBoq(packageId, proposalData, items) {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw Object.assign(new Error('Authentication required'), { code: 'AUTH_REQUIRED' });
    if (typeof packageId !== 'string' || !packageId.trim()) {
      throw Object.assign(new Error('A package is required'), { code: '23514' });
    }
    if (!Array.isArray(items) || items.length < 1 || items.length > 100) {
      throw Object.assign(new Error('At least one valid BOQ item is required'), { code: '23514' });
    }

    const normalizedItems = items.map((item) => ({
      item_description: String(item?.item_description ?? '').trim(),
      quantity: Number(item?.quantity),
      unit: String(item?.unit ?? '').trim(),
      unit_price: Number(item?.unit_price),
      total_price: Number(item?.total_price),
    }));

    const invalidItem = normalizedItems.find((item) =>
      item.item_description.length < 2
      || item.item_description.length > 200
      || !item.unit
      || !Number.isFinite(item.quantity)
      || item.quantity <= 0
      || item.quantity > 99999999
      || !Number.isFinite(item.unit_price)
      || item.unit_price < 0
      || item.unit_price > 999999999
    );
    if (invalidItem) throw Object.assign(new Error('BOQ item fields are invalid'), { code: '23514' });

    const { data, error } = await supabase.rpc('submit_proposal_with_boq', {
      p_package_id: packageId,
      p_proposal: pickProposalFields(proposalData),
      p_items: normalizedItems,
    });

    if (error) throw error;
    return data;
  },

  async updateMyProposal(proposalId, updates) {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Unauthenticated');
    const fields = pickProposalEditFields(updates);
    if (Object.keys(fields).length === 0) throw new Error('At least one proposal field must be updated.');

    const { data, error } = await supabase
      .from('proposals')
      .update(fields)
      .eq('id', proposalId)
      .eq('contractor_id', user.id)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async withdrawProposal(proposalId) {
    const { data, error } = await supabase.rpc('withdraw_proposal', {
      p_proposal_id: proposalId,
    });
    if (error) throw error;
    return data;
  },

  // ATOMIC CONTRACTOR SELECTION via RPC
  async selectContractorProposal(packageId, proposalId) {
    const { data, error } = await supabase.rpc('select_contractor_for_package', {
      p_package_id: packageId,
      p_proposal_id: proposalId,
    });

    if (error) throw error;
    return data;
  },
};
