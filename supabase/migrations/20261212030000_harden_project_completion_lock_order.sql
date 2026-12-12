-- Keep the package-parent exception limited to direct trusted owner sessions.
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

  IF TG_OP = 'UPDATE'
     AND OLD.status IN ('completed', 'cancelled')
  THEN
    RAISE EXCEPTION 'Completed or cancelled packages cannot be moved between projects'
      USING ERRCODE = '23514';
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
     AND NOT (
       current_user = session_user
       AND current_user = (
         SELECT owner_role.rolname
         FROM pg_catalog.pg_class AS relation
         JOIN pg_catalog.pg_roles AS owner_role
           ON owner_role.oid = relation.relowner
         WHERE relation.oid = 'public.projects'::pg_catalog.regclass
       )
     )
  THEN
    RAISE EXCEPTION 'Packages can only be inserted into or moved to draft projects'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

-- Acquire the project before the package, then revalidate the package's parent
-- and lifecycle state under the package lock.
CREATE OR REPLACE FUNCTION public.approve_package_completion(p_package_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_project_id UUID;
  v_project public.projects;
  v_package public.project_packages;
  v_remaining INTEGER;
  v_unapproved_count INTEGER;
  v_milestone_count INTEGER;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF private.is_admin() THEN
    RAISE EXCEPTION 'Administrators cannot approve execution completion'
      USING ERRCODE = '42501';
  END IF;

  SELECT package.project_id
  INTO v_project_id
  FROM public.project_packages AS package
  WHERE package.id = p_package_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Work Package not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT project.*
  INTO v_project
  FROM public.projects AS project
  WHERE project.id = v_project_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Work Package not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT package.*
  INTO v_package
  FROM public.project_packages AS package
  WHERE package.id = p_package_id
    AND package.project_id = v_project_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Work Package not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_project.owner_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'Only the landowner can approve completion'
      USING ERRCODE = '42501';
  END IF;

  IF v_package.status <> 'pending_handover' THEN
    RAISE EXCEPTION 'Package must be in pending_handover state'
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
    RAISE EXCEPTION 'Completion requires at least one milestone'
      USING ERRCODE = '23514';
  END IF;

  SELECT count(*)
  INTO v_unapproved_count
  FROM public.milestones AS milestone
  WHERE milestone.package_id = p_package_id
    AND milestone.status <> 'approved';

  IF v_unapproved_count > 0 THEN
    RAISE EXCEPTION 'All milestones must be approved before completion'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.project_packages AS package
  SET status = 'completed',
      completed_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  WHERE package.id = p_package_id;

  SELECT count(*) INTO v_remaining
  FROM public.project_packages AS package
  WHERE package.project_id = v_project.id
    AND package.status <> 'completed';

  IF v_remaining = 0 THEN
    UPDATE public.projects AS project
    SET status = 'completed', updated_at = pg_catalog.now()
    WHERE project.id = v_project.id;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (
    v_actor,
    'APPROVE_PACKAGE_COMPLETION',
    'project_packages',
    p_package_id,
    jsonb_build_object('project_id', v_project.id, 'all_completed', v_remaining = 0)
  );

  IF v_package.assigned_contractor_id IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, title, message, link, type)
    VALUES (
      v_package.assigned_contractor_id,
      'تم اعتماد اكتمال حزمة العمل بنجاح',
      'قام مالك المشروع باعتماد اكتمال حزمة العمل وإغلاقها رسميًا.',
      '/contractor/packages/' || p_package_id,
      'package_completed'
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'package_id', p_package_id,
    'project_completed', v_remaining = 0
  );
END;
$$;
