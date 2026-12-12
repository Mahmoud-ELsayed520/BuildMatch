-- Replace client-controlled report resolution with one locked, audited RPC.
CREATE OR REPLACE FUNCTION public.resolve_admin_report(
  p_report_id UUID,
  p_status TEXT,
  p_admin_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_report public.reports;
  v_notes TEXT;
  v_old_status TEXT;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Administrator access required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('investigating', 'resolved', 'dismissed') THEN
    RAISE EXCEPTION 'Invalid report resolution state.'
      USING ERRCODE = '22023';
  END IF;

  v_notes := NULLIF(pg_catalog.btrim(COALESCE(p_admin_notes, '')), '');
  IF p_status IN ('resolved', 'dismissed') AND v_notes IS NOT NULL AND pg_catalog.length(v_notes) > 2000 THEN
    RAISE EXCEPTION 'Resolution notes must not exceed 2000 characters.'
      USING ERRCODE = '22023';
  END IF;

  SELECT report.*
  INTO v_report
  FROM public.reports AS report
  WHERE report.id = p_report_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report not found.'
      USING ERRCODE = 'P0002';
  END IF;

  v_old_status := v_report.status;

  IF v_old_status IN ('resolved', 'dismissed') THEN
    RAISE EXCEPTION 'Terminal report decisions cannot be changed.'
      USING ERRCODE = 'BM005';
  END IF;

  IF v_old_status = p_status THEN
    RAISE EXCEPTION 'Repeated report state transition is not allowed.'
      USING ERRCODE = 'BM005';
  END IF;

  IF v_old_status = 'investigating'
     AND p_status NOT IN ('resolved', 'dismissed') THEN
    RAISE EXCEPTION 'Invalid report state transition.'
      USING ERRCODE = '22023';
  END IF;

  IF v_old_status NOT IN ('pending', 'investigating') THEN
    RAISE EXCEPTION 'Invalid report state transition.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.reports AS report
  SET status = p_status,
      admin_notes = v_notes,
      resolved_by = CASE
        WHEN p_status IN ('resolved', 'dismissed') THEN v_actor
        ELSE NULL
      END,
      resolved_at = CASE
        WHEN p_status IN ('resolved', 'dismissed') THEN pg_catalog.now()
        ELSE NULL
      END
  WHERE report.id = p_report_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (
    v_actor,
    'ADMIN_RESOLVE_REPORT',
    'reports',
    p_report_id,
    pg_catalog.jsonb_build_object(
      'previous_status', v_old_status,
      'new_status', p_status,
      'admin_notes', v_notes,
      'reported_type', v_report.reported_type,
      'reported_id', v_report.reported_id,
      'resolved_at', CASE
        WHEN p_status IN ('resolved', 'dismissed') THEN pg_catalog.to_jsonb(pg_catalog.now())
        ELSE NULL
      END
    )
  );

  IF p_status IN ('resolved', 'dismissed') THEN
    INSERT INTO public.notifications (
      user_id,
      title,
      message,
      link,
      type,
      is_read
    )
    VALUES (
      v_report.reporter_id,
      CASE
        WHEN p_status = 'resolved' THEN 'تمت معالجة البلاغ'
        ELSE 'تم رفض البلاغ'
      END,
      CASE
        WHEN p_status = 'resolved'
          THEN 'قام فريق الإدارة بمعالجة البلاغ الذي أرسلته.'
        ELSE 'قام فريق الإدارة بمراجعة البلاغ الذي أرسلته وإغلاقه دون اتخاذ إجراء.'
      END,
      NULL,
      'report_resolved',
      FALSE
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'id', p_report_id,
    'status', p_status,
    'admin_notes', v_notes,
    'resolved_by', CASE WHEN p_status IN ('resolved', 'dismissed') THEN v_actor ELSE NULL END,
    'resolved_at', CASE WHEN p_status IN ('resolved', 'dismissed') THEN pg_catalog.now() ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_admin_report(UUID, TEXT, TEXT)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.resolve_admin_report(UUID, TEXT, TEXT)
  TO authenticated;

REVOKE UPDATE ON TABLE public.reports
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE UPDATE (
  status,
  admin_notes,
  resolved_by,
  resolved_at
) ON TABLE public.reports
  FROM PUBLIC, anon, authenticated, service_role;

DROP POLICY IF EXISTS "reports_update_policy" ON public.reports;
