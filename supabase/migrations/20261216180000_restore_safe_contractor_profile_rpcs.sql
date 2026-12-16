-- Keep public profile access on the invoker wrapper/private definer boundary.
CREATE OR REPLACE FUNCTION public.get_public_contractor_profile(p_contractor_id UUID)
RETURNS JSONB
LANGUAGE sql
SECURITY INVOKER
STABLE
SET search_path = pg_catalog
AS $$
  SELECT private.get_public_contractor_profile(p_contractor_id);
$$;

REVOKE ALL ON FUNCTION private.get_public_contractor_profile(UUID)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.get_public_contractor_profile(UUID)
  TO anon, authenticated;

REVOKE ALL ON FUNCTION public.get_public_contractor_profile(UUID)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_public_contractor_profile(UUID)
  TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.update_my_contractor_profile(
  p_business_name TEXT,
  p_bio TEXT,
  p_years_of_experience INTEGER,
  p_specializations TEXT[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_role TEXT;
  v_profile JSONB;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  SELECT profile.role
  INTO v_role
  FROM public.profiles AS profile
  WHERE profile.id = v_actor
  FOR SHARE;

  IF NOT FOUND OR v_role <> 'contractor' THEN
    RAISE EXCEPTION 'Contractor profile access required'
      USING ERRCODE = '42501';
  END IF;

  IF p_business_name IS NULL
     OR pg_catalog.char_length(pg_catalog.btrim(p_business_name)) NOT BETWEEN 2 AND 120
     OR p_bio IS NULL
     OR pg_catalog.char_length(pg_catalog.btrim(p_bio)) > 1000
     OR p_years_of_experience IS NULL
     OR p_years_of_experience NOT BETWEEN 0 AND 80
     OR p_specializations IS NULL
     OR pg_catalog.cardinality(p_specializations) < 1
     OR pg_catalog.cardinality(p_specializations) > 13
     OR pg_catalog.cardinality(p_specializations) <> (
       SELECT pg_catalog.count(DISTINCT specialization.value)::INTEGER
       FROM pg_catalog.unnest(p_specializations) AS specialization(value)
     )
     OR EXISTS (
       SELECT 1
       FROM pg_catalog.unnest(p_specializations) AS specialization(value)
       WHERE specialization.value IS NULL
          OR specialization.value <> ALL (ARRAY[
            'excavation_foundation',
            'concrete_skeleton',
            'masonry',
            'plumbing_sanitary',
            'electrical',
            'hvac',
            'insulation',
            'plaster_gypsum',
            'flooring_tiling',
            'painting',
            'carpentry_aluminum',
            'facades',
            'turnkey'
          ]::TEXT[])
     )
  THEN
    RAISE EXCEPTION 'Invalid contractor profile data'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.contractor_profiles AS contractor
  SET business_name = pg_catalog.btrim(p_business_name),
      bio = pg_catalog.btrim(p_bio),
      years_of_experience = p_years_of_experience,
      specializations = p_specializations
  WHERE contractor.id = v_actor
  RETURNING pg_catalog.jsonb_build_object(
    'id', contractor.id,
    'business_name', contractor.business_name,
    'bio', contractor.bio,
    'specializations', contractor.specializations,
    'years_of_experience', contractor.years_of_experience,
    'portfolio_items', contractor.portfolio_items,
    'updated_at', contractor.updated_at
  )
  INTO v_profile;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contractor profile not found'
      USING ERRCODE = '42501';
  END IF;

  RETURN v_profile;
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_contractor_profile(TEXT, TEXT, INTEGER, TEXT[])
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_my_contractor_profile(TEXT, TEXT, INTEGER, TEXT[])
  TO authenticated;
