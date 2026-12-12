-- Add admin-only, paginated user directory and safe email detail access.
CREATE OR REPLACE FUNCTION public.admin_list_users(
  p_search TEXT DEFAULT '',
  p_role TEXT DEFAULT NULL,
  p_verification_status TEXT DEFAULT NULL,
  p_page INTEGER DEFAULT 1,
  p_page_size INTEGER DEFAULT 20
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_search TEXT := pg_catalog.btrim(COALESCE(p_search, ''));
  v_offset INTEGER;
  v_total INTEGER;
  v_users JSONB;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required'
      USING ERRCODE = '42501';
  END IF;

  IF p_page IS NULL OR p_page < 1 THEN
    RAISE EXCEPTION 'Invalid page.'
      USING ERRCODE = '22023';
  END IF;
  IF p_page_size IS NULL OR p_page_size < 1 OR p_page_size > 100 THEN
    RAISE EXCEPTION 'Invalid page size.'
      USING ERRCODE = '22023';
  END IF;
  IF p_role IS NOT NULL AND p_role NOT IN ('landowner', 'contractor', 'admin') THEN
    RAISE EXCEPTION 'Invalid role filter.'
      USING ERRCODE = '22023';
  END IF;
  IF p_verification_status IS NOT NULL
     AND p_verification_status NOT IN ('pending', 'approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid verification filter.'
      USING ERRCODE = '22023';
  END IF;

  v_offset := (p_page - 1) * p_page_size;

  WITH filtered AS (
    SELECT
      profile.id,
      profile.role,
      profile.full_name,
      profile.phone,
      profile.city,
      profile.avatar_url,
      profile.created_at,
      profile.updated_at,
      auth_user.email,
      contractor.verification_status
    FROM public.profiles AS profile
    JOIN auth.users AS auth_user ON auth_user.id = profile.id
    LEFT JOIN public.contractor_profiles AS contractor ON contractor.id = profile.id
    WHERE (p_role IS NULL OR profile.role = p_role)
      AND (p_verification_status IS NULL
           OR (profile.role = 'contractor'
               AND contractor.verification_status = p_verification_status))
      AND (
        v_search = ''
        OR pg_catalog.lower(COALESCE(profile.full_name, ''))
           LIKE '%' || pg_catalog.lower(v_search) || '%'
        OR pg_catalog.lower(COALESCE(profile.phone, ''))
           LIKE '%' || pg_catalog.lower(v_search) || '%'
        OR pg_catalog.lower(COALESCE(auth_user.email, ''))
           LIKE '%' || pg_catalog.lower(v_search) || '%'
        OR profile.id::TEXT LIKE '%' || v_search || '%'
      )
  )
  SELECT pg_catalog.count(*)::INTEGER
  INTO v_total
  FROM filtered;

  WITH filtered AS (
    SELECT
      profile.id,
      profile.role,
      profile.full_name,
      profile.phone,
      profile.city,
      profile.avatar_url,
      profile.created_at,
      profile.updated_at,
      auth_user.email,
      contractor.verification_status
    FROM public.profiles AS profile
    JOIN auth.users AS auth_user ON auth_user.id = profile.id
    LEFT JOIN public.contractor_profiles AS contractor ON contractor.id = profile.id
    WHERE (p_role IS NULL OR profile.role = p_role)
      AND (p_verification_status IS NULL
           OR (profile.role = 'contractor'
               AND contractor.verification_status = p_verification_status))
      AND (
        v_search = ''
        OR pg_catalog.lower(COALESCE(profile.full_name, ''))
           LIKE '%' || pg_catalog.lower(v_search) || '%'
        OR pg_catalog.lower(COALESCE(profile.phone, ''))
           LIKE '%' || pg_catalog.lower(v_search) || '%'
        OR pg_catalog.lower(COALESCE(auth_user.email, ''))
           LIKE '%' || pg_catalog.lower(v_search) || '%'
        OR profile.id::TEXT LIKE '%' || v_search || '%'
      )
  )
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.to_jsonb(filtered)
      ORDER BY filtered.created_at DESC, filtered.id
    ),
    '[]'::JSONB
  )
  INTO v_users
  FROM (
    SELECT *
    FROM filtered
    ORDER BY created_at DESC, id
    LIMIT p_page_size
    OFFSET v_offset
  ) AS filtered;

  RETURN pg_catalog.jsonb_build_object(
    'users', v_users,
    'total', v_total,
    'page', p_page,
    'pageSize', p_page_size
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_users(TEXT, TEXT, TEXT, INTEGER, INTEGER)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.admin_list_users(TEXT, TEXT, TEXT, INTEGER, INTEGER)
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

  SELECT pg_catalog.jsonb_build_object(
    'id', profile.id,
    'role', profile.role,
    'full_name', profile.full_name,
    'phone', profile.phone,
    'city', profile.city,
    'avatar_url', profile.avatar_url,
    'created_at', profile.created_at,
    'updated_at', profile.updated_at,
    'email', auth_user.email,
    'contractor_profiles', (
      SELECT pg_catalog.to_jsonb(contractor)
      FROM public.contractor_profiles AS contractor
      WHERE contractor.id = profile.id
    ),
    'verification_documents', CASE
      WHEN profile.role = 'contractor' THEN COALESCE(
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
      ELSE '[]'::JSONB
    END
  )
  INTO v_user
  FROM public.profiles AS profile
  JOIN auth.users AS auth_user ON auth_user.id = profile.id
  WHERE profile.id = p_user_id;

  RETURN v_user;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_user_by_id(UUID)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.admin_get_user_by_id(UUID)
  TO authenticated;
