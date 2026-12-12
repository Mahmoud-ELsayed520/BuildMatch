CREATE OR REPLACE FUNCTION public.request_package_handover(p_package_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_assigned_contractor UUID;
  v_owner_id UUID;
  v_package_status TEXT;
  v_package_title TEXT;
  v_milestone_count INTEGER;
  v_unapproved_count INTEGER;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF private.is_admin() THEN
    RAISE EXCEPTION 'Administrators cannot submit execution handover'
      USING ERRCODE = '42501';
  END IF;

  SELECT pkg.assigned_contractor_id, project.owner_id, pkg.status, pkg.title
  INTO v_assigned_contractor, v_owner_id, v_package_status, v_package_title
  FROM public.project_packages AS pkg
  JOIN public.projects AS project ON project.id = pkg.project_id
  WHERE pkg.id = p_package_id
  FOR UPDATE OF pkg;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Work Package not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_assigned_contractor IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'Unauthorized: Only the assigned contractor can request handover.'
      USING ERRCODE = '42501';
  END IF;
  IF v_package_status NOT IN ('assigned', 'in_progress') THEN
    RAISE EXCEPTION 'Package must be assigned or in progress to request handover.'
      USING ERRCODE = '23514';
  END IF;

  PERFORM 1
  FROM public.milestones AS milestone
  WHERE milestone.package_id = p_package_id
  FOR UPDATE;

  SELECT count(*)
  INTO v_milestone_count
  FROM public.milestones AS milestone
  WHERE milestone.package_id = p_package_id;

  IF v_milestone_count = 0 THEN
    RAISE EXCEPTION 'Cannot request handover without at least one milestone.'
      USING ERRCODE = '23514';
  END IF;

  SELECT count(*)
  INTO v_unapproved_count
  FROM public.milestones AS milestone
  WHERE milestone.package_id = p_package_id
    AND milestone.status <> 'approved';

  IF v_unapproved_count > 0 THEN
    RAISE EXCEPTION 'Cannot request handover: % milestone(s) are not yet approved.',
      v_unapproved_count
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.project_packages AS pkg
  SET status = 'pending_handover',
      handover_requested_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  WHERE pkg.id = p_package_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (
    v_actor,
    'SUBMIT_HANDOVER',
    'project_packages',
    p_package_id,
    jsonb_build_object('project_owner_id', v_owner_id, 'package_status', 'pending_handover')
  );

  INSERT INTO public.notifications (user_id, title, message, link, type)
  VALUES (
    v_owner_id,
    'طلب استلام حزمة عمل',
    'طلب المقاول استلام حزمة العمل: ' || v_package_title || '. يرجى المعاينة وتأكيد الاكتمال.',
    '/landowner/packages/' || p_package_id,
    'handover_requested'
  );

  RETURN jsonb_build_object('success', true, 'status', 'pending_handover');
END;
$$;

REVOKE ALL ON FUNCTION public.request_package_handover(UUID) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.request_package_handover(UUID) TO authenticated;
