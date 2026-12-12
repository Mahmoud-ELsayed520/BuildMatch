-- Keep SECURITY DEFINER business endpoints independent of caller-controlled
-- schemas. Their referenced application objects are schema-qualified.
ALTER FUNCTION public.select_contractor_for_package(UUID, UUID)
  SET search_path = pg_catalog;
ALTER FUNCTION public.request_package_handover(UUID)
  SET search_path = pg_catalog;
ALTER FUNCTION public.approve_package_completion(UUID)
  SET search_path = pg_catalog;
ALTER FUNCTION public.decide_change_request(UUID, TEXT, TEXT)
  SET search_path = pg_catalog;
ALTER FUNCTION public.admin_verify_contractor(UUID, TEXT, TEXT)
  SET search_path = pg_catalog;
ALTER FUNCTION public.update_milestone_status(UUID, TEXT, TEXT)
  SET search_path = pg_catalog;
