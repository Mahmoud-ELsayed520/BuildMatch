REVOKE SELECT ON TABLE public.contractor_profiles
  FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id,
  business_name,
  bio,
  specializations,
  years_of_experience,
  verification_status,
  portfolio_items,
  created_at,
  updated_at
) ON TABLE public.contractor_profiles TO authenticated;

ALTER VIEW public.contractor_public_directory
  SET (security_invoker = false);

CREATE OR REPLACE FUNCTION public.get_my_contractor_profile()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_profile JSONB;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    WHERE profile.id = v_actor
      AND profile.role = 'contractor'
  ) THEN
    RAISE EXCEPTION 'Contractor profile access required'
      USING ERRCODE = '42501';
  END IF;

  SELECT pg_catalog.to_jsonb(contractor)
  INTO v_profile
  FROM public.contractor_profiles AS contractor
  WHERE contractor.id = v_actor;

  RETURN v_profile;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_contractor_profile()
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_contractor_profile()
  TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_get_pending_verifications()
RETURNS SETOF JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT pg_catalog.jsonb_build_object(
    'id', contractor.id,
    'business_name', contractor.business_name,
    'bio', contractor.bio,
    'specializations', contractor.specializations,
    'years_of_experience', contractor.years_of_experience,
    'verification_status', contractor.verification_status,
    'verification_notes', contractor.verification_notes,
    'verified_at', contractor.verified_at,
    'verified_by', contractor.verified_by,
    'portfolio_items', contractor.portfolio_items,
    'created_at', contractor.created_at,
    'updated_at', contractor.updated_at,
    'profiles', pg_catalog.jsonb_build_object(
      'full_name', profile.full_name,
      'phone', profile.phone,
      'city', profile.city
    ),
    'verification_documents', COALESCE(
      (
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.to_jsonb(document)
          ORDER BY document.uploaded_at DESC
        )
        FROM public.verification_documents AS document
        WHERE document.contractor_id = contractor.id
      ),
      '[]'::JSONB
    )
  )
  FROM public.contractor_profiles AS contractor
  JOIN public.profiles AS profile ON profile.id = contractor.id
  WHERE contractor.verification_status = 'pending'
  ORDER BY contractor.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_pending_verifications()
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.admin_get_pending_verifications()
  TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_get_user_by_id(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_user JSONB;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required'
      USING ERRCODE = '42501';
  END IF;

  SELECT pg_catalog.to_jsonb(profile) || pg_catalog.jsonb_build_object(
    'contractor_profiles', (
      SELECT pg_catalog.to_jsonb(contractor)
      FROM public.contractor_profiles AS contractor
      WHERE contractor.id = profile.id
    ),
    'verification_documents', COALESCE(
      (
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.to_jsonb(document)
          ORDER BY document.uploaded_at DESC
        )
        FROM public.verification_documents AS document
        WHERE document.contractor_id = profile.id
      ),
      '[]'::JSONB
    )
  )
  INTO v_user
  FROM public.profiles AS profile
  WHERE profile.id = p_user_id;

  RETURN v_user;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_user_by_id(UUID)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.admin_get_user_by_id(UUID)
  TO authenticated;

CREATE OR REPLACE FUNCTION private.validate_report_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_target_accessible BOOLEAN := FALSE;
BEGIN
  IF v_actor IS NULL OR NEW.reporter_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'Authenticated reporter required'
      USING ERRCODE = '42501';
  END IF;

  NEW.reason := pg_catalog.regexp_replace(
    NEW.reason,
    '^[[:space:]]+|[[:space:]]+$',
    '',
    'g'
  );
  IF NEW.reason IS NULL OR NEW.reason !~ '[^[:space:]]' THEN
    RAISE EXCEPTION 'Report reason must not be blank'
      USING ERRCODE = 'BM004';
  END IF;

  CASE NEW.reported_type
    WHEN 'project' THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.projects AS project
        WHERE project.id = NEW.reported_id
          AND project.owner_id IS DISTINCT FROM v_actor
      )
      INTO v_target_accessible;
    WHEN 'contractor' THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.contractor_profiles AS contractor
        WHERE contractor.id = NEW.reported_id
          AND contractor.verification_status = 'approved'
          AND contractor.id IS DISTINCT FROM v_actor
      )
      INTO v_target_accessible;
    WHEN 'proposal' THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.proposals AS proposal
        WHERE proposal.id = NEW.reported_id
          AND proposal.contractor_id IS DISTINCT FROM v_actor
      )
      INTO v_target_accessible;
    WHEN 'review' THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.reviews AS review
        WHERE review.id = NEW.reported_id
          AND review.status = 'published'
          AND review.reviewer_id IS DISTINCT FROM v_actor
      )
      INTO v_target_accessible;
    WHEN 'user' THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.profiles AS profile
        WHERE profile.id = NEW.reported_id
          AND profile.id IS DISTINCT FROM v_actor
      )
      INTO v_target_accessible;
    ELSE
      v_target_accessible := FALSE;
  END CASE;

  IF NOT v_target_accessible THEN
    RAISE EXCEPTION 'Report target is unavailable or not accessible'
      USING ERRCODE = 'BM003';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.validate_report_insert()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS reports_validate_insert ON public.reports;
CREATE TRIGGER reports_validate_insert
  BEFORE INSERT ON public.reports
  FOR EACH ROW
  EXECUTE FUNCTION private.validate_report_insert();
