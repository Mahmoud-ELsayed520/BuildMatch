CREATE OR REPLACE FUNCTION public.decide_change_request(
  p_request_id UUID,
  p_decision TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_initial_package_id UUID;
  v_request public.change_requests;
  v_package public.project_packages;
  v_owner UUID;
  v_notes TEXT;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF private.is_admin() THEN
    RAISE EXCEPTION 'Administrators cannot decide Change Requests'
      USING ERRCODE = '42501';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Decision must be approved or rejected'
      USING ERRCODE = '22023';
  END IF;

  SELECT request.package_id
  INTO v_initial_package_id
  FROM public.change_requests AS request
  WHERE request.id = p_request_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Change Request not found'
      USING ERRCODE = 'P0002';
  END IF;

  SELECT package.*
  INTO v_package
  FROM public.project_packages AS package
  WHERE package.id = v_initial_package_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Work Package not found'
      USING ERRCODE = 'P0002';
  END IF;

  SELECT project.owner_id
  INTO v_owner
  FROM public.projects AS project
  WHERE project.id = v_package.project_id;

  IF v_owner IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'Only the project landowner can decide Change Requests'
      USING ERRCODE = '42501';
  END IF;

  SELECT request.*
  INTO v_request
  FROM public.change_requests AS request
  WHERE request.id = p_request_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Change Request not found'
      USING ERRCODE = 'P0002';
  END IF;
  IF v_request.package_id IS DISTINCT FROM v_initial_package_id THEN
    RAISE EXCEPTION 'Change Request package changed during decision; retry the operation'
      USING ERRCODE = '40001';
  END IF;
  IF v_request.status <> 'submitted' THEN
    RAISE EXCEPTION 'Change Request is already decided'
      USING ERRCODE = '23514';
  END IF;

  IF p_decision = 'approved' AND v_package.status = 'completed' THEN
    RAISE EXCEPTION 'Change Request approval is not permitted after package completion'
      USING ERRCODE = 'BM001';
  END IF;

  v_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

  UPDATE public.change_requests AS request
  SET status = p_decision,
      decision_by = v_actor,
      decision_notes = v_notes,
      decided_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  WHERE request.id = p_request_id;

  IF p_decision = 'approved' THEN
    UPDATE public.project_packages AS package
    SET estimated_budget = CASE
          WHEN v_request.cost_impact <> 0
            THEN COALESCE(package.estimated_budget, 0) + v_request.cost_impact
          ELSE package.estimated_budget
        END,
        target_duration_days = CASE
          WHEN v_request.time_impact_days <> 0
            THEN COALESCE(package.target_duration_days, 0) + v_request.time_impact_days
          ELSE package.target_duration_days
        END,
        updated_at = pg_catalog.now()
    WHERE package.id = v_request.package_id;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (
    v_actor,
    'DECIDE_CHANGE_REQUEST',
    'change_requests',
    p_request_id,
    jsonb_build_object('decision', p_decision, 'package_id', v_request.package_id)
  );

  INSERT INTO public.notifications (user_id, title, message, link, type)
  VALUES (
    v_request.requested_by,
    'تحديث طلب التغيير',
    'تم ' || CASE WHEN p_decision = 'approved' THEN 'الموافقة على' ELSE 'رفض' END || ' طلب التغيير المقدم.',
    '/execution/change-requests/' || p_request_id,
    'change_request_' || p_decision
  );

  RETURN jsonb_build_object('success', true, 'status', p_decision);
END;
$$;

REVOKE ALL ON FUNCTION public.decide_change_request(UUID, TEXT, TEXT)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.decide_change_request(UUID, TEXT, TEXT)
  TO authenticated;
