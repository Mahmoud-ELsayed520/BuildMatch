-- Phase 4 remediation: completion revalidation, Change Request concurrency,
-- strict owner/contractor milestone roles, evidence existence, and audit events.

CREATE OR REPLACE FUNCTION public.create_milestone(
  p_package_id UUID,
  p_title TEXT,
  p_description TEXT,
  p_sequence_order INTEGER,
  p_due_date DATE DEFAULT NULL,
  p_payment_percentage NUMERIC DEFAULT 0,
  p_payment_amount NUMERIC DEFAULT NULL
)
RETURNS public.milestones
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_owner UUID;
  v_status TEXT;
  v_milestone public.milestones;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT project.owner_id, package.status
  INTO v_owner, v_status
  FROM public.project_packages AS package
  JOIN public.projects AS project ON project.id = package.project_id
  WHERE package.id = p_package_id
  FOR UPDATE OF package;

  IF NOT FOUND OR v_owner IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'Only the project owner can create milestones'
      USING ERRCODE = '42501';
  END IF;

  IF v_status NOT IN ('assigned', 'in_progress') THEN
    RAISE EXCEPTION 'Milestones can only be created during assigned or in-progress execution'
      USING ERRCODE = '23514';
  END IF;

  IF pg_catalog.btrim(COALESCE(p_title, '')) = '' OR pg_catalog.length(p_title) > 200
     OR pg_catalog.btrim(COALESCE(p_description, '')) = '' OR pg_catalog.length(p_description) > 2000
     OR p_sequence_order IS NULL OR p_sequence_order < 1
     OR p_payment_percentage IS NULL OR p_payment_percentage < 0 OR p_payment_percentage > 100
     OR (p_payment_amount IS NOT NULL AND p_payment_amount < 0) THEN
    RAISE EXCEPTION 'Milestone fields are invalid'
      USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.milestones AS milestone
    WHERE milestone.package_id = p_package_id
      AND milestone.sequence_order = p_sequence_order
  ) THEN
    RAISE EXCEPTION 'Milestone sequence is already used'
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.milestones (
    package_id, title, description, sequence_order, due_date,
    payment_percentage, payment_amount, status
  )
  VALUES (
    p_package_id, pg_catalog.btrim(p_title), pg_catalog.btrim(p_description),
    p_sequence_order, p_due_date, p_payment_percentage, p_payment_amount, 'pending'
  )
  RETURNING * INTO v_milestone;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (
    v_actor,
    'CREATE_MILESTONE',
    'milestones',
    v_milestone.id,
    jsonb_build_object('package_id', p_package_id, 'sequence_order', p_sequence_order)
  );

  RETURN v_milestone;
END;
$$;

REVOKE ALL ON FUNCTION public.create_milestone(UUID, TEXT, TEXT, INTEGER, DATE, NUMERIC, NUMERIC)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.create_milestone(UUID, TEXT, TEXT, INTEGER, DATE, NUMERIC, NUMERIC)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.update_milestone_status(
  p_milestone_id UUID,
  p_status TEXT,
  p_rework_notes TEXT DEFAULT NULL
)
RETURNS public.milestones
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_milestone public.milestones;
  v_package public.project_packages;
  v_owner UUID;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF private.is_admin() THEN
    RAISE EXCEPTION 'Administrators cannot modify execution milestones'
      USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('pending', 'in_progress', 'submitted_for_review', 'approved', 'rework_required') THEN
    RAISE EXCEPTION 'Unsupported milestone status' USING ERRCODE = '22023';
  END IF;

  SELECT milestone.*
  INTO v_milestone
  FROM public.milestones AS milestone
  WHERE milestone.id = p_milestone_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Milestone not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT package.*
  INTO v_package
  FROM public.project_packages AS package
  WHERE package.id = v_milestone.package_id
  FOR UPDATE;

  SELECT milestone.*
  INTO v_milestone
  FROM public.milestones AS milestone
  WHERE milestone.id = p_milestone_id
  FOR UPDATE;

  SELECT project.owner_id
  INTO v_owner
  FROM public.projects AS project
  WHERE project.id = v_package.project_id;

  IF v_actor IS DISTINCT FROM v_owner
     AND v_actor IS DISTINCT FROM v_package.assigned_contractor_id THEN
    RAISE EXCEPTION 'Not authorized to update this milestone'
      USING ERRCODE = '42501';
  END IF;

  IF v_actor IS NOT DISTINCT FROM v_package.assigned_contractor_id THEN
    IF p_status IN ('approved', 'rework_required') THEN
      RAISE EXCEPTION 'The assigned contractor cannot approve or rework its own submitted work'
        USING ERRCODE = '42501';
    END IF;
    IF NOT (
      v_milestone.status = 'pending' AND p_status = 'in_progress'
      OR v_milestone.status = 'in_progress' AND p_status = 'submitted_for_review'
      OR v_milestone.status = 'rework_required' AND p_status = 'in_progress'
    ) THEN
      RAISE EXCEPTION 'Contractor milestone transition is not permitted'
        USING ERRCODE = '42501';
    END IF;
  ELSIF v_actor IS NOT DISTINCT FROM v_owner THEN
    IF NOT (
      v_milestone.status = 'submitted_for_review'
      AND p_status IN ('approved', 'rework_required')
    ) THEN
      RAISE EXCEPTION 'Landowner milestone review transition is not permitted'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_status = 'rework_required'
     AND pg_catalog.length(pg_catalog.btrim(COALESCE(p_rework_notes, ''))) < 3 THEN
    RAISE EXCEPTION 'A meaningful rework reason is required'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.milestones AS milestone
  SET status = p_status,
      submitted_at = CASE WHEN p_status = 'submitted_for_review' THEN pg_catalog.now() ELSE milestone.submitted_at END,
      approved_at = CASE
        WHEN p_status = 'approved' THEN pg_catalog.now()
        WHEN p_status IN ('in_progress', 'submitted_for_review', 'rework_required') THEN NULL
        ELSE milestone.approved_at
      END,
      rework_notes = CASE
        WHEN p_status = 'rework_required' THEN pg_catalog.btrim(p_rework_notes)
        WHEN p_status = 'approved' THEN NULL
        ELSE milestone.rework_notes
      END,
      updated_at = pg_catalog.now()
  WHERE milestone.id = p_milestone_id
  RETURNING milestone.* INTO v_milestone;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (
    v_actor,
    CASE
      WHEN p_status = 'approved' THEN 'APPROVE_MILESTONE'
      WHEN p_status = 'rework_required' THEN 'REQUEST_MILESTONE_REWORK'
      WHEN p_status = 'submitted_for_review' THEN 'SUBMIT_MILESTONE'
      ELSE 'UPDATE_MILESTONE_STATUS'
    END,
    'milestones',
    p_milestone_id,
    jsonb_build_object('status', p_status, 'package_id', v_milestone.package_id)
  );

  RETURN v_milestone;
END;
$$;

REVOKE ALL ON FUNCTION public.update_milestone_status(UUID, TEXT, TEXT)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.update_milestone_status(UUID, TEXT, TEXT)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_milestone_progress(
  p_milestone_id UUID,
  p_notes TEXT,
  p_percentage INTEGER,
  p_photos JSONB DEFAULT '[]'::jsonb
)
RETURNS public.milestones
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_milestone public.milestones;
  v_package public.project_packages;
  v_photo TEXT;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF pg_catalog.btrim(COALESCE(p_notes, '')) = '' OR pg_catalog.length(p_notes) > 4000
     OR p_percentage IS NULL OR p_percentage < 0 OR p_percentage > 100
     OR pg_catalog.jsonb_typeof(p_photos) IS DISTINCT FROM 'array'
     OR pg_catalog.jsonb_array_length(p_photos) > 20 THEN
    RAISE EXCEPTION 'Progress submission fields are invalid'
      USING ERRCODE = '23514';
  END IF;

  SELECT milestone.*
  INTO v_milestone
  FROM public.milestones AS milestone
  WHERE milestone.id = p_milestone_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Milestone not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT package.*
  INTO v_package
  FROM public.project_packages AS package
  WHERE package.id = v_milestone.package_id
  FOR UPDATE;

  SELECT milestone.*
  INTO v_milestone
  FROM public.milestones AS milestone
  WHERE milestone.id = p_milestone_id
  FOR UPDATE;

  IF v_package.assigned_contractor_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'Only the assigned contractor can submit progress'
      USING ERRCODE = '42501';
  END IF;

  IF v_milestone.status <> 'in_progress' THEN
    RAISE EXCEPTION 'Progress can only be submitted for an in-progress milestone'
      USING ERRCODE = '23514';
  END IF;

  FOR v_photo IN
    SELECT pg_catalog.jsonb_array_elements_text(p_photos)
  LOOP
    IF v_photo !~ ('^' || v_package.id::text || '/' || v_milestone.id::text || '/[A-Za-z0-9._-]+$') THEN
      RAISE EXCEPTION 'Evidence path does not belong to this package and milestone'
        USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM storage.objects AS object
      WHERE object.bucket_id = 'progress-photos'
        AND object.name = v_photo
        AND object.owner = v_actor
    ) THEN
      RAISE EXCEPTION 'Submitted evidence object does not exist'
        USING ERRCODE = 'P0002';
    END IF;
  END LOOP;

  INSERT INTO public.progress_updates (
    milestone_id, contractor_id, notes, percentage_completed, photos
  )
  VALUES (
    p_milestone_id, v_actor, pg_catalog.btrim(p_notes),
    p_percentage, p_photos
  );

  UPDATE public.milestones AS milestone
  SET status = 'submitted_for_review',
      submitted_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  WHERE milestone.id = p_milestone_id
  RETURNING milestone.* INTO v_milestone;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (
    v_actor,
    'SUBMIT_MILESTONE',
    'milestones',
    p_milestone_id,
    jsonb_build_object('package_id', v_milestone.package_id, 'percentage', p_percentage)
  );

  RETURN v_milestone;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_milestone_progress(UUID, TEXT, INTEGER, JSONB)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.submit_milestone_progress(UUID, TEXT, INTEGER, JSONB)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.approve_package_completion(p_package_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_project public.projects;
  v_package public.project_packages;
  v_remaining INTEGER;
  v_unapproved_count INTEGER;
  v_milestone_count INTEGER;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT package.*
  INTO v_package
  FROM public.project_packages AS package
  WHERE package.id = p_package_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Work Package not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT project.*
  INTO v_project
  FROM public.projects AS project
  WHERE project.id = v_package.project_id
  FOR UPDATE;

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

  RETURN jsonb_build_object(
    'success', true,
    'package_id', p_package_id,
    'project_completed', v_remaining = 0
  );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_package_completion(UUID) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.approve_package_completion(UUID) TO authenticated;

DROP POLICY IF EXISTS progress_photos_storage_insert ON storage.objects;
CREATE POLICY progress_photos_storage_insert
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'progress-photos'
    AND EXISTS (
      SELECT 1
      FROM public.project_packages AS package
      JOIN public.milestones AS milestone ON milestone.package_id = package.id
      WHERE package.assigned_contractor_id = auth.uid()
        AND milestone.status = 'in_progress'
        AND name ~ ('^' || package.id::text || '/' || milestone.id::text || '/[A-Za-z0-9._-]+$')
    )
  );

DROP POLICY IF EXISTS progress_photos_storage_delete ON storage.objects;
CREATE POLICY progress_photos_storage_delete
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'progress-photos'
    AND owner = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.project_packages AS package
      JOIN public.milestones AS milestone ON milestone.package_id = package.id
      WHERE package.assigned_contractor_id = auth.uid()
        AND milestone.status = 'in_progress'
        AND name ~ ('^' || package.id::text || '/' || milestone.id::text || '/[A-Za-z0-9._-]+$')
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.progress_updates AS update
      WHERE update.photos @> jsonb_build_array(storage.objects.name)
    )
  );

DROP POLICY IF EXISTS milestones_insert_policy ON public.milestones;
CREATE POLICY milestones_insert_policy ON public.milestones FOR INSERT
WITH CHECK (
  status = 'pending'
  AND submitted_at IS NULL
  AND approved_at IS NULL
  AND rework_notes IS NULL
  AND EXISTS (
    SELECT 1
    FROM public.project_packages AS package
    JOIN public.projects AS project ON project.id = package.project_id
    WHERE package.id = milestones.package_id
      AND project.owner_id = auth.uid()
      AND package.status IN ('assigned', 'in_progress')
  )
);
