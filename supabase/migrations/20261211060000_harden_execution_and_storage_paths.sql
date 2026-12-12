-- Tighten execution lifecycle transitions and private object path ownership.

CREATE OR REPLACE FUNCTION public.request_package_handover(p_package_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_assigned_contractor UUID;
  v_owner_id UUID;
  v_package_status TEXT;
  v_package_title TEXT;
  v_milestone_count INTEGER;
  v_unapproved_count INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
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

  IF v_assigned_contractor IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Unauthorized: Only the assigned contractor can request handover.'
      USING ERRCODE = '42501';
  END IF;

  IF v_package_status NOT IN ('assigned', 'in_progress') THEN
    RAISE EXCEPTION 'Package must be assigned or in progress to request handover.'
      USING ERRCODE = '23514';
  END IF;

  SELECT count(*)
  INTO v_milestone_count
  FROM public.milestones AS milestone
  WHERE milestone.package_id = p_package_id;

  IF v_milestone_count < 1 THEN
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

CREATE OR REPLACE FUNCTION public.approve_package_completion(p_package_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_project_id UUID;
  v_owner_id UUID;
  v_assigned_contractor UUID;
  v_status TEXT;
  v_remaining_incomplete INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT project.id, project.owner_id, pkg.assigned_contractor_id, pkg.status
  INTO v_project_id, v_owner_id, v_assigned_contractor, v_status
  FROM public.project_packages AS pkg
  JOIN public.projects AS project ON project.id = pkg.project_id
  WHERE pkg.id = p_package_id
  FOR UPDATE OF pkg;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Work Package not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_owner_id IS DISTINCT FROM auth.uid() AND NOT private.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Only the landowner or platform admin can approve completion.'
      USING ERRCODE = '42501';
  END IF;

  IF v_status <> 'pending_handover' THEN
    RAISE EXCEPTION 'Package must be in pending_handover state to approve completion.'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.project_packages AS pkg
  SET status = 'completed',
      completed_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  WHERE pkg.id = p_package_id;

  SELECT count(*)
  INTO v_remaining_incomplete
  FROM public.project_packages AS pkg
  WHERE pkg.project_id = v_project_id
    AND pkg.status <> 'completed';

  IF v_remaining_incomplete = 0 THEN
    UPDATE public.projects AS project
    SET status = 'completed',
        updated_at = pg_catalog.now()
    WHERE project.id = v_project_id;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (
    auth.uid(),
    'APPROVE_PACKAGE_COMPLETION',
    'project_packages',
    p_package_id,
    jsonb_build_object('project_id', v_project_id, 'all_completed', (v_remaining_incomplete = 0))
  );

  IF v_assigned_contractor IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, title, message, link, type)
    VALUES (
      v_assigned_contractor,
      'تم اعتماد اكتمال حزمة العمل بنجاح',
      'قام مالك المشروع باعتماد اكتمال حزمة العمل وإغلاقها رسميًا.',
      '/contractor/packages/' || p_package_id,
      'package_completed'
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'package_id', p_package_id,
    'project_completed', (v_remaining_incomplete = 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_package_completion(UUID) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.approve_package_completion(UUID) TO authenticated;

-- Normalize private verification object paths to one contractor-owned filename.
DROP POLICY IF EXISTS "verification_docs_storage_select" ON storage.objects;
CREATE POLICY "verification_docs_storage_select"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'verification-docs'
    AND (
      public.is_admin()
      OR name ~ ('^' || auth.uid()::text || '/[A-Za-z0-9._-]+$')
    )
  );

DROP POLICY IF EXISTS "verification_docs_storage_insert" ON storage.objects;
CREATE POLICY "verification_docs_storage_insert"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'verification-docs'
    AND (
      public.is_admin()
      OR name ~ ('^' || auth.uid()::text || '/[A-Za-z0-9._-]+$')
    )
  );

DROP POLICY IF EXISTS "verification_docs_storage_delete" ON storage.objects;
CREATE POLICY "verification_docs_storage_delete"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'verification-docs'
    AND (
      public.is_admin()
      OR name ~ ('^' || auth.uid()::text || '/[A-Za-z0-9._-]+$')
    )
  );
