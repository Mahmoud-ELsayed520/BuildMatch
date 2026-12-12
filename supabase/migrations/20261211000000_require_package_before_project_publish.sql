-- A project must have at least one non-terminal package before its lifecycle
-- can be opened to contractors. Keep this check inside the existing RPC.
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

  SELECT p.* INTO v_project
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
  ) THEN
    RAISE EXCEPTION 'A project needs at least one package before publication'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.projects AS p
  SET status = 'open_for_proposals'
  WHERE p.id = p_project_id
  RETURNING p.* INTO v_project;

  RETURN v_project;
END;
$$;

REVOKE ALL ON FUNCTION public.publish_project(UUID) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.publish_project(UUID) TO authenticated;

-- Keep discovery visibility aligned with proposal eligibility. The helper
-- reads package rows as its owner so the project SELECT policy does not recurse
-- through the package SELECT policy.
CREATE OR REPLACE FUNCTION private.project_has_available_packages(p_project_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.project_packages AS pkg
    WHERE pkg.project_id = p_project_id
      AND pkg.status IN ('open', 'under_review')
  );
$$;

CREATE OR REPLACE FUNCTION private.is_assigned_to_project(p_project_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.project_packages AS pkg
    WHERE pkg.project_id = p_project_id
      AND pkg.assigned_contractor_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION private.project_has_available_packages(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_assigned_to_project(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.project_has_available_packages(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_assigned_to_project(UUID) TO authenticated;

DROP POLICY IF EXISTS "projects_select_policy" ON public.projects;
CREATE POLICY "projects_select_policy"
  ON public.projects FOR SELECT
  USING (
    owner_id = auth.uid()
    OR public.is_admin()
    OR private.is_assigned_to_project(id)
    OR (
      auth.role() = 'authenticated'
      AND status IN ('open_for_proposals', 'under_review')
      AND private.project_has_available_packages(id)
    )
  );

DROP POLICY IF EXISTS "packages_select_policy" ON public.project_packages;
CREATE POLICY "packages_select_policy"
  ON public.project_packages FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.projects AS p
      WHERE p.id = project_packages.project_id
        AND p.owner_id = auth.uid()
    )
    OR assigned_contractor_id = auth.uid()
    OR public.is_admin()
    OR (
      public.is_approved_contractor()
      AND status IN ('open', 'under_review')
      AND EXISTS (
        SELECT 1
        FROM public.projects AS p
        WHERE p.id = project_packages.project_id
          AND p.status IN ('open_for_proposals', 'under_review')
      )
    )
  );
