-- Published projects must make eligible draft packages available to contractors.
-- Existing published projects are normalized in the same forward migration.

CREATE OR REPLACE FUNCTION public.publish_project(p_project_id UUID)
RETURNS public.projects
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_project public.projects;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT p.*
  INTO v_project
  FROM public.projects AS p
  WHERE p.id = p_project_id
  FOR UPDATE;

  IF NOT FOUND OR (v_project.owner_id <> v_actor AND NOT private.is_admin()) THEN
    RAISE EXCEPTION 'Unauthorized or project not found' USING ERRCODE = '42501';
  END IF;

  IF v_project.status <> 'draft' THEN
    RAISE EXCEPTION 'Only draft projects can be published' USING ERRCODE = '23514';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.project_packages AS pkg
    WHERE pkg.project_id = p_project_id
      AND pkg.status IN ('draft', 'open', 'under_review')
      AND pkg.assigned_contractor_id IS NULL
      AND pkg.assigned_proposal_id IS NULL
  ) THEN
    RAISE EXCEPTION 'A project needs at least one available package before publication'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.project_packages AS pkg
  SET status = 'open',
      updated_at = pg_catalog.now()
  WHERE pkg.project_id = p_project_id
    AND pkg.status = 'draft'
    AND pkg.assigned_contractor_id IS NULL
    AND pkg.assigned_proposal_id IS NULL;

  UPDATE public.projects AS p
  SET status = 'open_for_proposals',
      updated_at = pg_catalog.now()
  WHERE p.id = p_project_id
  RETURNING p.* INTO v_project;

  RETURN v_project;
END;
$$;

REVOKE ALL ON FUNCTION public.publish_project(UUID) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.publish_project(UUID) TO authenticated;

UPDATE public.project_packages AS pkg
SET status = 'open',
    updated_at = pg_catalog.now()
FROM public.projects AS project
WHERE project.id = pkg.project_id
  AND project.status IN ('open_for_proposals', 'under_review')
  AND pkg.status = 'draft'
  AND pkg.assigned_contractor_id IS NULL
  AND pkg.assigned_proposal_id IS NULL;
