CREATE OR REPLACE FUNCTION public.admin_get_dashboard_metrics()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_result JSONB;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required'
      USING ERRCODE = '42501';
  END IF;

  WITH profile_counts AS (
    SELECT
      pg_catalog.count(*) AS total_users,
      pg_catalog.count(*) FILTER (WHERE role = 'landowner') AS total_landowners
    FROM public.profiles
  ),
  contractor_counts AS (
    SELECT
      pg_catalog.count(*) AS total_contractors,
      pg_catalog.count(*) FILTER (WHERE verification_status = 'pending') AS pending_verifications,
      pg_catalog.count(*) FILTER (WHERE verification_status = 'approved') AS approved_contractors,
      pg_catalog.count(*) FILTER (WHERE verification_status = 'rejected') AS rejected_verifications
    FROM public.contractor_profiles
  ),
  project_counts AS (
    SELECT
      pg_catalog.count(*) AS total_projects,
      pg_catalog.count(*) FILTER (WHERE status = 'open_for_proposals') AS open_projects,
      pg_catalog.count(*) FILTER (WHERE status = 'in_progress') AS projects_in_progress,
      pg_catalog.count(*) FILTER (WHERE status = 'completed') AS completed_projects
    FROM public.projects
  ),
  report_counts AS (
    SELECT
      pg_catalog.count(*) FILTER (WHERE status = 'pending') AS pending_reports,
      pg_catalog.count(*) FILTER (WHERE status = 'investigating') AS investigating_reports,
      pg_catalog.count(*) FILTER (WHERE status = 'resolved') AS resolved_reports,
      pg_catalog.count(*) FILTER (WHERE status = 'dismissed') AS dismissed_reports
    FROM public.reports
  )
  SELECT pg_catalog.jsonb_build_object(
    'counts', pg_catalog.jsonb_build_object(
      'totalUsers', profile_counts.total_users,
      'totalLandowners', profile_counts.total_landowners,
      'totalContractors', contractor_counts.total_contractors,
      'pendingVerifications', contractor_counts.pending_verifications,
      'approvedContractors', contractor_counts.approved_contractors,
      'rejectedVerifications', contractor_counts.rejected_verifications,
      'totalProjects', project_counts.total_projects,
      'openProjects', project_counts.open_projects,
      'projectsInProgress', project_counts.projects_in_progress,
      'completedProjects', project_counts.completed_projects,
      'pendingReports', report_counts.pending_reports,
      'investigatingReports', report_counts.investigating_reports,
      'resolvedReports', report_counts.resolved_reports,
      'dismissedReports', report_counts.dismissed_reports
    ),
    'recentActivity',
    COALESCE(
      (
        SELECT pg_catalog.jsonb_agg(
          activity.event
          ORDER BY activity.created_at DESC, activity.id DESC
        )
        FROM (
          SELECT
            audit.id,
            audit.created_at,
            pg_catalog.jsonb_build_object(
              'action', audit.action,
              'actorName', actor.full_name,
              'createdAt', audit.created_at
            ) AS event
          FROM public.audit_logs AS audit
          LEFT JOIN public.profiles AS actor ON actor.id = audit.actor_id
          WHERE audit.action IN ('ADMIN_VERIFY_CONTRACTOR', 'ADMIN_RESOLVE_REPORT')
          ORDER BY audit.created_at DESC, audit.id DESC
          LIMIT 5
        ) AS activity
      ),
      '[]'::JSONB
    )
  )
  INTO v_result
  FROM profile_counts
  CROSS JOIN contractor_counts
  CROSS JOIN project_counts
  CROSS JOIN report_counts;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_dashboard_metrics()
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.admin_get_dashboard_metrics()
  TO authenticated;

CREATE OR REPLACE FUNCTION private.prevent_duplicate_active_report()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor UUID := auth.uid();
BEGIN
  IF v_actor IS NULL OR NEW.reporter_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'Authenticated reporter required'
      USING ERRCODE = '42501';
  END IF;

  -- Serialize inserts for one reporter and target before checking active rows.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      v_actor::TEXT || ':' || NEW.reported_type || ':' || NEW.reported_id::TEXT,
      0::BIGINT
    )
  );

  IF EXISTS (
    SELECT 1
    FROM public.reports AS existing
    WHERE existing.reporter_id = v_actor
      AND existing.reported_type = NEW.reported_type
      AND existing.reported_id = NEW.reported_id
      AND existing.status IN ('pending', 'investigating')
  ) THEN
    RAISE EXCEPTION 'An active report already exists for this target.'
      USING ERRCODE = 'BM006';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.prevent_duplicate_active_report()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE INDEX IF NOT EXISTS idx_reports_active_duplicate_lookup
  ON public.reports (reporter_id, reported_type, reported_id)
  WHERE status IN ('pending', 'investigating');

DROP TRIGGER IF EXISTS reports_z_prevent_active_duplicates ON public.reports;
CREATE TRIGGER reports_z_prevent_active_duplicates
  BEFORE INSERT ON public.reports
  FOR EACH ROW
  EXECUTE FUNCTION private.prevent_duplicate_active_report();
