-- Forward-only hardening of the public contractor directory.
-- Only approved, non-sensitive contractor fields are exposed.

CREATE OR REPLACE VIEW public.contractor_public_directory AS
SELECT
  cp.id,
  cp.business_name,
  cp.bio,
  cp.specializations,
  cp.years_of_experience,
  cp.portfolio_items,
  p.city,
  p.avatar_url
FROM public.contractor_profiles cp
JOIN public.profiles p ON p.id = cp.id
WHERE cp.verification_status = 'approved';

ALTER VIEW public.contractor_public_directory
  SET (security_invoker = false);
ALTER VIEW public.contractor_public_directory
  SET (security_barrier = true);

REVOKE ALL ON TABLE public.contractor_public_directory
  FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id,
  business_name,
  bio,
  specializations,
  years_of_experience,
  portfolio_items,
  city,
  avatar_url
) ON TABLE public.contractor_public_directory
TO authenticated;

REVOKE ALL ON TABLE public.contractor_profiles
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
) ON TABLE public.contractor_profiles
TO authenticated;

CREATE OR REPLACE FUNCTION public.get_public_contractor_profile(p_contractor_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = pg_catalog
AS $$
DECLARE
  v_result JSONB;
BEGIN
  IF p_contractor_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT pg_catalog.jsonb_build_object(
    'id', cp.id,
    'business_name', cp.business_name,
    'bio', cp.bio,
    'specializations', cp.specializations,
    'years_of_experience', cp.years_of_experience,
    'portfolio_items', cp.portfolio_items,
    'city', p.city,
    'avatar_url', p.avatar_url
  )
  INTO v_result
  FROM public.contractor_profiles cp
  JOIN public.profiles p ON p.id = cp.id
  WHERE cp.id = p_contractor_id
    AND cp.verification_status = 'approved';

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_contractor_profile(UUID)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_public_contractor_profile(UUID)
  TO anon, authenticated;
