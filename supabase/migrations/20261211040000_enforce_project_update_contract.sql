-- Align owner writes with the editable states exposed by the project editor.
DROP POLICY IF EXISTS "projects_update_policy" ON public.projects;
CREATE POLICY "projects_update_policy"
  ON public.projects FOR UPDATE
  USING (owner_id = auth.uid() OR public.is_admin())
  WITH CHECK (
    (owner_id = auth.uid() AND status IN ('draft', 'open_for_proposals', 'under_review'))
    OR public.is_admin()
  );

-- Preserve proposal assumptions by preventing changes to locked project terms
-- after publication, including writes that bypass the browser form.
CREATE OR REPLACE FUNCTION private.enforce_project_edit_contract()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
BEGIN
  IF OLD.status <> 'draft' AND (
    NEW.construction_type IS DISTINCT FROM OLD.construction_type
    OR NEW.land_area_sqm IS DISTINCT FROM OLD.land_area_sqm
    OR NEW.floors_count IS DISTINCT FROM OLD.floors_count
    OR NEW.estimated_budget IS DISTINCT FROM OLD.estimated_budget
  ) THEN
    RAISE EXCEPTION 'Core project terms cannot be changed after publication.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.enforce_project_edit_contract() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS enforce_project_edit_contract ON public.projects;
CREATE TRIGGER enforce_project_edit_contract
  BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION private.enforce_project_edit_contract();
