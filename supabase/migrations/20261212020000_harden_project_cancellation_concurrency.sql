-- Serialize package insertion and movement with cancellation through the parent
-- project row. Cancellation takes this lock before inspecting dependent packages.
CREATE OR REPLACE FUNCTION private.guard_project_package_parent_state()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
  v_project_status TEXT;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.project_id IS NOT DISTINCT FROM OLD.project_id THEN
    RETURN NEW;
  END IF;

  SELECT project.status
  INTO v_project_status
  FROM public.projects AS project
  WHERE project.id = NEW.project_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF v_project_status IS DISTINCT FROM 'draft'
     AND NOT pg_catalog.pg_has_role(
       current_user,
       (
         SELECT relation.relowner
         FROM pg_catalog.pg_class AS relation
         WHERE relation.oid = 'public.projects'::pg_catalog.regclass
       ),
       'USAGE'
     )
  THEN
    RAISE EXCEPTION 'Packages can only be inserted into or moved to draft projects'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_project_package_parent_state()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS guard_project_package_parent_state
  ON public.project_packages;
CREATE TRIGGER guard_project_package_parent_state
  BEFORE INSERT OR UPDATE OF project_id ON public.project_packages
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_project_package_parent_state();

CREATE OR REPLACE FUNCTION public.cancel_project(p_project_id UUID)
RETURNS public.projects
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_initial_status TEXT;
  v_project public.projects;
  v_cancelled_packages INTEGER := 0;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT project.*
  INTO v_project
  FROM public.projects AS project
  WHERE project.id = p_project_id
  FOR UPDATE;

  IF NOT FOUND OR v_project.owner_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'Unauthorized or project not found' USING ERRCODE = '42501';
  END IF;

  v_initial_status := v_project.status;
  IF v_project.status NOT IN ('draft', 'open_for_proposals', 'under_review') THEN
    RAISE EXCEPTION 'Project cannot be cancelled from its current state'
      USING ERRCODE = '23514';
  END IF;

  PERFORM package.id
  FROM public.project_packages AS package
  WHERE package.project_id = p_project_id
  ORDER BY package.id
  FOR UPDATE;

  IF EXISTS (
    SELECT 1
    FROM public.project_packages AS package
    WHERE package.project_id = p_project_id
      AND (
        package.assigned_contractor_id IS NOT NULL
        OR package.assigned_proposal_id IS NOT NULL
        OR package.status NOT IN ('draft', 'open', 'under_review', 'cancelled')
      )
  ) THEN
    RAISE EXCEPTION 'Project has an assigned or active work package'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.project_packages AS package
  SET status = 'cancelled'
  WHERE package.project_id = p_project_id
    AND package.status IN ('draft', 'open', 'under_review')
    AND package.assigned_contractor_id IS NULL
    AND package.assigned_proposal_id IS NULL;
  GET DIAGNOSTICS v_cancelled_packages = ROW_COUNT;

  UPDATE public.projects AS project
  SET status = 'cancelled'
  WHERE project.id = p_project_id
  RETURNING project.* INTO v_project;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (
    v_actor,
    'CANCEL_PROJECT',
    'projects',
    p_project_id,
    jsonb_build_object(
      'previous_status', v_initial_status,
      'cancelled_package_count', v_cancelled_packages
    )
  );

  RETURN v_project;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_project(UUID) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.cancel_project(UUID) TO authenticated;

-- Acquire the parent project before the package so assignment serializes with
-- cancellation using the same parent-first lock order.
CREATE OR REPLACE FUNCTION public.select_contractor_for_package(
  p_package_id UUID,
  p_proposal_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_project_id UUID;
  v_owner_id UUID;
  v_package_status TEXT;
  v_contractor_id UUID;
  v_proposal_status TEXT;
  v_contractor_approved BOOLEAN;
  v_total_packages INTEGER;
  v_assigned_packages INTEGER;
BEGIN
  SELECT package.project_id
  INTO v_project_id
  FROM public.project_packages AS package
  WHERE package.id = p_package_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Work Package not found.';
  END IF;

  SELECT project.owner_id
  INTO v_owner_id
  FROM public.projects AS project
  WHERE project.id = v_project_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Work Package not found.';
  END IF;

  IF auth.uid() IS NULL
     OR (
       v_owner_id IS DISTINCT FROM auth.uid()
       AND NOT public.is_admin()
     )
  THEN
    RAISE EXCEPTION 'Unauthorized: Only the project owner can award this work package.';
  END IF;

  SELECT package.status
  INTO v_package_status
  FROM public.project_packages AS package
  WHERE package.id = p_package_id
    AND package.project_id = v_project_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Work Package not found.';
  END IF;

  IF v_package_status NOT IN ('open', 'under_review') THEN
    RAISE EXCEPTION 'Package is not currently open for selection. Current status: %', v_package_status;
  END IF;

  SELECT proposal.contractor_id, proposal.status
  INTO v_contractor_id, v_proposal_status
  FROM public.proposals AS proposal
  WHERE proposal.id = p_proposal_id
    AND proposal.package_id = p_package_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Proposal does not exist for this package.';
  END IF;

  IF v_proposal_status <> 'submitted' THEN
    RAISE EXCEPTION 'Only submitted proposals can be accepted. Current status: %', v_proposal_status;
  END IF;

  SELECT contractor.verification_status = 'approved'
  INTO v_contractor_approved
  FROM public.contractor_profiles AS contractor
  WHERE contractor.id = v_contractor_id;

  IF NOT COALESCE(v_contractor_approved, false) THEN
    RAISE EXCEPTION 'Cannot award work package to an unverified or rejected contractor.';
  END IF;

  UPDATE public.proposals
  SET status = 'accepted',
      decision_at = NOW(),
      decision_reason = 'Selected by project owner',
      updated_at = NOW()
  WHERE id = p_proposal_id;

  UPDATE public.proposals
  SET status = 'rejected',
      decision_at = NOW(),
      decision_reason = 'Another contractor was selected for this package',
      updated_at = NOW()
  WHERE package_id = p_package_id
    AND id <> p_proposal_id
    AND status = 'submitted';

  UPDATE public.project_packages
  SET status = 'assigned',
      assigned_contractor_id = v_contractor_id,
      assigned_proposal_id = p_proposal_id,
      assigned_at = NOW(),
      updated_at = NOW()
  WHERE id = p_package_id;

  SELECT COUNT(*), COUNT(CASE WHEN status IN ('assigned', 'in_progress', 'completed') THEN 1 END)
  INTO v_total_packages, v_assigned_packages
  FROM public.project_packages
  WHERE project_id = v_project_id;

  IF v_assigned_packages = v_total_packages THEN
    UPDATE public.projects
    SET status = 'assigned', updated_at = NOW()
    WHERE id = v_project_id;
  ELSE
    UPDATE public.projects
    SET status = 'partially_assigned', updated_at = NOW()
    WHERE id = v_project_id;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (
    auth.uid(),
    'SELECT_CONTRACTOR_PROPOSAL',
    'project_packages',
    p_package_id,
    jsonb_build_object(
      'proposal_id', p_proposal_id,
      'contractor_id', v_contractor_id,
      'project_id', v_project_id
    )
  );

  INSERT INTO public.notifications (user_id, title, message, link, type)
  VALUES (
    v_contractor_id,
    'مبروك! تم قبول عرضك',
    'لقد تم اختيار عرضك لتنفيذ حزمة العمل بنجاح. يمكنك الآن بدء خطة التنفيذ والمراحل.',
    '/contractor/packages/' || p_package_id,
    'proposal_accepted'
  );

  RETURN jsonb_build_object(
    'success', true,
    'package_id', p_package_id,
    'proposal_id', p_proposal_id,
    'assigned_contractor_id', v_contractor_id,
    'assigned_at', NOW()
  );
END;
$$;
