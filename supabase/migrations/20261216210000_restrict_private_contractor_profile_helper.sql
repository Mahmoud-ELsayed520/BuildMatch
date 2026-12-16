-- Use a trusted definer boundary so API roles need no EXECUTE privilege on the private helper.
-- Keep private-schema USAGE for other existing invoker wrappers that call private policy helpers.
CREATE OR REPLACE FUNCTION public.get_public_contractor_profile(p_contractor_id UUID)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = pg_catalog
AS $$
  SELECT private.get_public_contractor_profile(p_contractor_id);
$$;

REVOKE ALL ON FUNCTION private.get_public_contractor_profile(UUID)
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_public_contractor_profile(UUID)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_public_contractor_profile(UUID)
  TO anon, authenticated;

-- Keep the wrapper owner aligned with the trusted definer implementation.
DO $owner$
DECLARE
  v_helper_owner name;
BEGIN
  SELECT role.rolname
  INTO v_helper_owner
  FROM pg_catalog.pg_proc AS procedure
  JOIN pg_catalog.pg_roles AS role ON role.oid = procedure.proowner
  WHERE procedure.oid = 'private.get_public_contractor_profile(uuid)'::regprocedure;

  IF v_helper_owner IS NULL OR v_helper_owner IN ('anon', 'authenticated', 'service_role') THEN
    RAISE EXCEPTION 'Private contractor profile helper must have a trusted owner.';
  END IF;

  EXECUTE pg_catalog.format(
    'GRANT USAGE ON SCHEMA private TO %I',
    v_helper_owner
  );
  EXECUTE pg_catalog.format(
    'ALTER FUNCTION public.get_public_contractor_profile(uuid) OWNER TO %I',
    v_helper_owner
  );
END;
$owner$;
