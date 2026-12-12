CREATE OR REPLACE FUNCTION public.cancel_project(p_project_id UUID)
RETURNS public.projects
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_owner UUID;
  v_initial_status TEXT;
  v_project public.projects;
  v_cancelled_packages INTEGER := 0;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT project.owner_id, project.status
  INTO v_owner, v_initial_status
  FROM public.projects AS project
  WHERE project.id = p_project_id;

  IF NOT FOUND OR v_owner IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'Unauthorized or project not found' USING ERRCODE = '42501';
  END IF;

  PERFORM package.id
  FROM public.project_packages AS package
  WHERE package.project_id = p_project_id
  ORDER BY package.id
  FOR UPDATE;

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
