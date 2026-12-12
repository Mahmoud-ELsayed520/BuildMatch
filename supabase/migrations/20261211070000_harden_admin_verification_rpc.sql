-- Make contractor verification decisions pending-only and auditable.
CREATE OR REPLACE FUNCTION public.admin_verify_contractor(
  p_contractor_id UUID,
  p_decision TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_profile public.contractor_profiles;
  v_notes TEXT;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Administrator access required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Decision must be approved or rejected.'
      USING ERRCODE = '22023';
  END IF;

  IF p_decision = 'rejected' THEN
    v_notes := pg_catalog.btrim(COALESCE(p_notes, ''));
    IF v_notes = '' OR pg_catalog.length(v_notes) < 3 OR pg_catalog.length(v_notes) > 1000 THEN
      RAISE EXCEPTION 'A meaningful rejection reason is required.'
        USING ERRCODE = '22023';
    END IF;
  ELSE
    v_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');
  END IF;

  SELECT profile.*
  INTO v_profile
  FROM public.contractor_profiles AS profile
  WHERE profile.id = p_contractor_id
    AND profile.verification_status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contractor verification request is missing or already decided.'
      USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.contractor_profiles AS profile
  SET verification_status = p_decision,
      verification_notes = v_notes,
      verified_at = pg_catalog.now(),
      verified_by = auth.uid(),
      updated_at = pg_catalog.now()
  WHERE profile.id = p_contractor_id
    AND profile.verification_status = 'pending';

  UPDATE public.verification_documents AS document
  SET verification_status = p_decision,
      notes = v_notes
  WHERE document.contractor_id = p_contractor_id
    AND document.verification_status = 'pending';

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (
    auth.uid(),
    'ADMIN_VERIFY_CONTRACTOR',
    'contractor_profiles',
    p_contractor_id,
    jsonb_build_object('decision', p_decision, 'notes', v_notes)
  );

  INSERT INTO public.notifications (user_id, title, message, link, type)
  VALUES (
    p_contractor_id,
    'حالة توثيق حساب المقاول',
    CASE
      WHEN p_decision = 'approved'
        THEN 'تهانينا! تم توثيق حسابك بنجاح. يمكنك الآن تصفح وتقديم العروض على حزم العمل.'
      ELSE 'نأسف، تم رفض طلب التوثيق. السبب: ' || v_notes
    END,
    '/contractor/profile',
    'verification_update'
  );

  RETURN jsonb_build_object('success', true, 'verification_status', p_decision);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_verify_contractor(UUID, TEXT, TEXT) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.admin_verify_contractor(UUID, TEXT, TEXT) TO authenticated;
