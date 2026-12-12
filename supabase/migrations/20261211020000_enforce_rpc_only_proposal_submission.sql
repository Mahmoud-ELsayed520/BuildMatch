-- Proposal submission and BOQ creation are a single validated RPC operation.
-- Contractors have no direct proposal creation or BOQ mutation workflow; edits
-- to proposal terms remain available through the existing owner-scoped columns.

-- REVOKE table and column ACLs: a table-level revoke alone does not remove
-- independently granted column privileges from earlier migrations.
REVOKE INSERT, DELETE ON TABLE public.proposals FROM PUBLIC, anon, authenticated, service_role;
REVOKE INSERT (
  id, package_id, contractor_id, total_price, currency, proposed_duration_days,
  scope_summary, included_materials, excluded_work, payment_schedule_terms,
  notes, status, submitted_at, decision_at, decision_reason, version,
  created_at, updated_at
) ON TABLE public.proposals FROM PUBLIC, anon, authenticated, service_role;

-- Workflow state is already absent from the contractor UPDATE allowlist; make
-- that invariant explicit and keep only the existing editable business fields.
REVOKE UPDATE ON TABLE public.proposals FROM PUBLIC, anon, authenticated, service_role;
REVOKE UPDATE (
  id, package_id, contractor_id, total_price, currency, proposed_duration_days,
  scope_summary, included_materials, excluded_work, payment_schedule_terms,
  notes, status, submitted_at, decision_at, decision_reason, version,
  created_at, updated_at
) ON TABLE public.proposals FROM PUBLIC, anon, authenticated, service_role;
GRANT UPDATE (
  proposed_duration_days, scope_summary,
  included_materials, excluded_work, payment_schedule_terms, notes
) ON TABLE public.proposals TO authenticated;

-- Proposal items are immutable through PostgREST. The SECURITY DEFINER RPC
-- inserts them atomically as its owner after validating the complete payload.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.proposal_items FROM PUBLIC, anon, authenticated, service_role;
REVOKE INSERT (
  id, proposal_id, item_description, quantity, unit, unit_price, total_price, created_at
) ON TABLE public.proposal_items FROM PUBLIC, anon, authenticated, service_role;
REVOKE UPDATE (
  id, proposal_id, item_description, quantity, unit, unit_price, total_price, created_at
) ON TABLE public.proposal_items FROM PUBLIC, anon, authenticated, service_role;

-- No supported direct draft creation exists in the application contract.
-- Draft is an internal transient state within submit_proposal_with_boq only.
DROP POLICY IF EXISTS proposals_insert_policy ON public.proposals;
DROP POLICY IF EXISTS proposal_items_insert_policy ON public.proposal_items;

-- Reassert the RPC's narrow execution boundary after the table ACL changes.
REVOKE ALL ON FUNCTION public.submit_proposal_with_boq(UUID, JSONB, JSONB)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.submit_proposal_with_boq(UUID, JSONB, JSONB)
  TO authenticated;
