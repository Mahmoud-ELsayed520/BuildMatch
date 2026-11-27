-- Phase 1 local security closure. Forward-only; safe after migration 09.

-- Keep policy helpers available to policy/RPC callers, but do not run them
-- with an attacker-controlled public search_path. The private schema is not in
-- Supabase's exposed API schema list.
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO anon, authenticated;

CREATE OR REPLACE FUNCTION private.is_admin()
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = pg_catalog
AS $$ SELECT EXISTS (
  SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin'
); $$;
CREATE OR REPLACE FUNCTION private.is_approved_contractor()
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = pg_catalog
AS $$ SELECT EXISTS (
  SELECT 1 FROM public.contractor_profiles cp
  WHERE cp.id = auth.uid() AND cp.verification_status = 'approved'
); $$;
CREATE OR REPLACE FUNCTION private.current_user_role()
RETURNS TEXT LANGUAGE sql SECURITY DEFINER STABLE SET search_path = pg_catalog
AS $$ SELECT p.role FROM public.profiles p WHERE p.id = auth.uid(); $$;

REVOKE ALL ON FUNCTION private.is_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.is_approved_contractor() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.current_user_role() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_admin() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_approved_contractor() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN LANGUAGE sql SECURITY INVOKER STABLE SET search_path = pg_catalog
AS $$ SELECT private.is_admin(); $$;
CREATE OR REPLACE FUNCTION public.is_approved_contractor()
RETURNS BOOLEAN LANGUAGE sql SECURITY INVOKER STABLE SET search_path = pg_catalog
AS $$ SELECT private.is_approved_contractor(); $$;
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT LANGUAGE sql SECURITY INVOKER STABLE SET search_path = pg_catalog
AS $$ SELECT private.current_user_role(); $$;

-- The public detail endpoint intentionally returns only approved directory
-- fields. Its data access runs in a private definer routine; the API wrapper
-- itself is invoker and its result remains sanitized.
CREATE OR REPLACE FUNCTION private.get_public_contractor_profile(p_contractor_id UUID)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER STABLE SET search_path = pg_catalog
AS $$ SELECT pg_catalog.jsonb_build_object(
  'id', cp.id, 'business_name', cp.business_name, 'bio', cp.bio,
  'specializations', cp.specializations,
  'years_of_experience', cp.years_of_experience,
  'portfolio_items', cp.portfolio_items, 'city', p.city, 'avatar_url', p.avatar_url
)
FROM public.contractor_profiles cp
JOIN public.profiles p ON p.id = cp.id
WHERE cp.id = p_contractor_id AND cp.verification_status = 'approved'; $$;
REVOKE ALL ON FUNCTION private.get_public_contractor_profile(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.get_public_contractor_profile(UUID) TO anon, authenticated;
CREATE OR REPLACE FUNCTION public.get_public_contractor_profile(p_contractor_id UUID)
RETURNS JSONB LANGUAGE sql SECURITY INVOKER STABLE SET search_path = pg_catalog
AS $$ SELECT private.get_public_contractor_profile(p_contractor_id); $$;

-- Timestamp trigger needs no definer rights and must not resolve attacker
-- supplied objects through search_path.
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog
AS $$ BEGIN NEW.updated_at := pg_catalog.now(); RETURN NEW; END; $$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.is_approved_contractor() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.handle_updated_at() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_approved_contractor() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_contractor_profile(UUID) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.get_public_contractor_profile(UUID) FROM PUBLIC, service_role;

-- User-facing business RPCs are authenticated JWT endpoints. A service-role
-- key must not become an alternate bypass path for their caller checks.
REVOKE ALL ON FUNCTION public.select_contractor_for_package(UUID, UUID) FROM service_role;
REVOKE ALL ON FUNCTION public.request_package_handover(UUID) FROM service_role;
REVOKE ALL ON FUNCTION public.approve_package_completion(UUID) FROM service_role;
REVOKE ALL ON FUNCTION public.decide_change_request(UUID, TEXT, TEXT) FROM service_role;
REVOKE ALL ON FUNCTION public.admin_verify_contractor(UUID, TEXT, TEXT) FROM service_role;
REVOKE ALL ON FUNCTION public.update_milestone_status(UUID, TEXT, TEXT) FROM service_role;
REVOKE ALL ON FUNCTION public.publish_project_package(UUID) FROM service_role;
REVOKE ALL ON FUNCTION public.withdraw_proposal(UUID) FROM service_role;

-- Revoke implicit/default Supabase table grants, then grant only the operations
-- used by the application. RLS continues to decide which rows can be touched.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.profiles, public.contractor_profiles,
  public.verification_documents, public.projects, public.project_files,
  public.project_packages, public.proposals, public.proposal_items,
  public.milestones, public.progress_updates, public.change_requests,
  public.reviews, public.notifications, public.reports,
  public.audit_logs, public.contractor_public_directory TO authenticated;

-- Profile creation is Auth-trigger owned. Users may edit ordinary profile data.
GRANT UPDATE (full_name, phone, city, avatar_url) ON public.profiles TO authenticated;
GRANT UPDATE (business_name, bio, specializations, years_of_experience, portfolio_items)
  ON public.contractor_profiles TO authenticated;

GRANT INSERT (contractor_id, document_type, file_path, file_name, file_size_bytes, mime_type)
  ON public.verification_documents TO authenticated;
GRANT UPDATE (verification_status, notes) ON public.verification_documents TO authenticated;
GRANT DELETE ON public.verification_documents TO authenticated;

GRANT INSERT (owner_id, title, description, city, district, land_area_sqm, floors_count,
  construction_type, estimated_budget, currency, expected_start_date, expected_completion_date)
  ON public.projects TO authenticated;
GRANT UPDATE (title, description, city, district, land_area_sqm, floors_count,
  construction_type, estimated_budget, currency, expected_start_date, expected_completion_date)
  ON public.projects TO authenticated;
GRANT DELETE ON public.projects TO authenticated;
GRANT INSERT (project_id, file_category, file_path, file_name, file_size_bytes, is_public)
  ON public.project_files TO authenticated;
GRANT DELETE ON public.project_files TO authenticated;

-- Retain the existing package/proposal content allowlists after the global
-- table ACL reset. Workflow state stays RPC-only.
GRANT INSERT (project_id, title, category, description, scope_of_work, estimated_budget, target_duration_days)
  ON public.project_packages TO authenticated;
GRANT UPDATE (title, category, description, scope_of_work, estimated_budget, target_duration_days)
  ON public.project_packages TO authenticated;
GRANT DELETE ON public.project_packages TO authenticated;
GRANT INSERT (package_id, contractor_id, total_price, currency, proposed_duration_days,
  scope_summary, included_materials, excluded_work, payment_schedule_terms, notes, status)
  ON public.proposals TO authenticated;
GRANT UPDATE (total_price, currency, proposed_duration_days, scope_summary,
  included_materials, excluded_work, payment_schedule_terms, notes)
  ON public.proposals TO authenticated;
GRANT INSERT (proposal_id, item_description, quantity, unit, unit_price, total_price)
  ON public.proposal_items TO authenticated;
GRANT INSERT (package_id, title, description, sequence_order, due_date, payment_percentage, payment_amount)
  ON public.milestones TO authenticated;
GRANT INSERT (milestone_id, contractor_id, notes, percentage_completed, photos)
  ON public.progress_updates TO authenticated;
GRANT INSERT (package_id, requested_by, title, reason, scope_change_description, cost_impact, time_impact_days)
  ON public.change_requests TO authenticated;
GRANT INSERT (package_id, reviewer_id, contractor_id, rating_overall, rating_quality,
  rating_punctuality, rating_communication, comment) ON public.reviews TO authenticated;
GRANT UPDATE (status) ON public.reviews TO authenticated;
GRANT UPDATE (is_read) ON public.notifications TO authenticated;
GRANT INSERT (reporter_id, reported_type, reported_id, reason) ON public.reports TO authenticated;
GRANT UPDATE (status, admin_notes, resolved_by, resolved_at) ON public.reports TO authenticated;

-- No API client may write immutable audit history.
DROP POLICY IF EXISTS audit_logs_insert_policy ON public.audit_logs;

-- Inserts must start in the valid, undecided business state; column ACLs prevent
-- setting server-owned identity/timestamps/decision fields.
DROP POLICY IF EXISTS milestones_insert_policy ON public.milestones;
CREATE POLICY milestones_insert_policy ON public.milestones FOR INSERT
WITH CHECK (status = 'pending' AND submitted_at IS NULL AND approved_at IS NULL
  AND rework_notes IS NULL AND EXISTS (
    SELECT 1 FROM public.project_packages pkg JOIN public.projects p ON p.id = pkg.project_id
    WHERE pkg.id = milestones.package_id AND (p.owner_id = auth.uid() OR private.is_admin())
  ));

DROP POLICY IF EXISTS change_requests_insert_policy ON public.change_requests;
CREATE POLICY change_requests_insert_policy ON public.change_requests FOR INSERT
WITH CHECK (requested_by = auth.uid() AND status = 'submitted' AND decision_by IS NULL
  AND decision_notes IS NULL AND decided_at IS NULL AND EXISTS (
    SELECT 1 FROM public.project_packages pkg JOIN public.projects p ON p.id = pkg.project_id
    WHERE pkg.id = change_requests.package_id
      AND (p.owner_id = auth.uid() OR pkg.assigned_contractor_id = auth.uid())
  ));

DROP POLICY IF EXISTS progress_updates_insert_policy ON public.progress_updates;
CREATE POLICY progress_updates_insert_policy ON public.progress_updates FOR INSERT
WITH CHECK (contractor_id = auth.uid() AND jsonb_typeof(photos) = 'array' AND EXISTS (
  SELECT 1 FROM public.milestones m JOIN public.project_packages pkg ON pkg.id = m.package_id
  WHERE m.id = progress_updates.milestone_id AND m.status = 'in_progress'
    AND pkg.assigned_contractor_id = auth.uid()
    AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.jsonb_array_elements_text(progress_updates.photos) AS photo(path)
      WHERE photo.path !~ ('^' || pkg.id::text || '/' || m.id::text || '/[^/].*$')
    )
));

DROP POLICY IF EXISTS reviews_insert_policy ON public.reviews;
CREATE POLICY reviews_insert_policy ON public.reviews FOR INSERT
WITH CHECK (reviewer_id = auth.uid() AND is_verified_completion = TRUE AND status = 'published'
  AND EXISTS (
    SELECT 1 FROM public.project_packages pkg JOIN public.projects p ON p.id = pkg.project_id
    WHERE pkg.id = reviews.package_id AND p.owner_id = auth.uid()
      AND pkg.assigned_contractor_id = reviews.contractor_id AND pkg.status = 'completed'
  ));

DROP POLICY IF EXISTS reports_insert_policy ON public.reports;
CREATE POLICY reports_insert_policy ON public.reports FOR INSERT
WITH CHECK (reporter_id = auth.uid() AND status = 'pending'
  AND admin_notes IS NULL AND resolved_by IS NULL AND resolved_at IS NULL);

DROP POLICY IF EXISTS notifications_update_policy ON public.notifications;
CREATE POLICY notifications_update_policy ON public.notifications FOR UPDATE
USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Project lifecycle changes use a checked, single-purpose endpoint.
CREATE OR REPLACE FUNCTION public.publish_project(p_project_id UUID)
RETURNS public.projects LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE v_actor UUID := auth.uid(); v_project public.projects;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT p.* INTO v_project FROM public.projects p WHERE p.id = p_project_id FOR UPDATE;
  IF NOT FOUND OR (v_project.owner_id <> v_actor AND NOT private.is_admin()) THEN
    RAISE EXCEPTION 'Unauthorized or project not found' USING ERRCODE = '42501';
  END IF;
  IF v_project.status <> 'draft' THEN RAISE EXCEPTION 'Only draft projects can be published' USING ERRCODE = '23514'; END IF;
  UPDATE public.projects p SET status = 'open_for_proposals' WHERE p.id = p_project_id RETURNING p.* INTO v_project;
  RETURN v_project;
END; $$;
REVOKE ALL ON FUNCTION public.publish_project(UUID) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.publish_project(UUID) TO authenticated;
