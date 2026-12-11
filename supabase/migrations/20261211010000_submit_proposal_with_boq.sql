-- Submit a proposal and its BOQ as one authenticated transaction. The client
-- cannot set ownership or workflow state; those values come from the session
-- and this function's checked transition.
CREATE OR REPLACE FUNCTION public.submit_proposal_with_boq(
  p_package_id UUID,
  p_proposal JSONB,
  p_items JSONB
)
RETURNS public.proposals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_total_input NUMERIC;
  v_total NUMERIC(14, 2);
  v_duration INTEGER;
  v_currency TEXT;
  v_scope TEXT;
  v_payment_terms TEXT;
  v_item JSONB;
  v_description TEXT;
  v_unit TEXT;
  v_quantity_input NUMERIC;
  v_quantity NUMERIC(10, 2);
  v_unit_price_input NUMERIC;
  v_unit_price NUMERIC(14, 2);
  v_line_total NUMERIC(14, 2);
  v_items_total NUMERIC(14, 2) := 0;
  v_proposal public.proposals;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT private.is_approved_contractor() THEN
    RAISE EXCEPTION 'Approved contractor verification is required' USING ERRCODE = '42501';
  END IF;

  PERFORM 1
  FROM public.project_packages AS pkg
  JOIN public.projects AS project ON project.id = pkg.project_id
  WHERE pkg.id = p_package_id
    AND pkg.status IN ('open', 'under_review')
    AND project.status IN ('open_for_proposals', 'under_review')
  FOR UPDATE OF pkg;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Package is not available for proposals' USING ERRCODE = '42501';
  END IF;

  IF pg_catalog.jsonb_typeof(p_proposal) IS DISTINCT FROM 'object'
     OR pg_catalog.jsonb_typeof(p_items) IS DISTINCT FROM 'array'
     OR pg_catalog.jsonb_array_length(p_items) < 1
     OR pg_catalog.jsonb_array_length(p_items) > 100 THEN
    RAISE EXCEPTION 'Proposal and BOQ payload is invalid' USING ERRCODE = '22023';
  END IF;

  v_total_input := (p_proposal->>'total_price')::NUMERIC;
  v_total := v_total_input::NUMERIC(14, 2);
  v_duration := (p_proposal->>'proposed_duration_days')::INTEGER;
  v_currency := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_proposal->>'currency', 'EGP')));
  v_scope := pg_catalog.btrim(COALESCE(p_proposal->>'scope_summary', ''));
  v_payment_terms := pg_catalog.btrim(COALESCE(p_proposal->>'payment_schedule_terms', ''));

  IF v_total <= 0 OR v_total_input <> v_total OR v_total > 999999999999
     OR v_duration <= 0 OR v_duration > 3650 OR v_currency <> 'EGP'
     OR pg_catalog.length(v_scope) < 15 OR pg_catalog.length(v_scope) > 2000
     OR pg_catalog.length(v_payment_terms) < 10 OR pg_catalog.length(v_payment_terms) > 1000
     OR pg_catalog.length(COALESCE(p_proposal->>'included_materials', '')) > 1000
     OR pg_catalog.length(COALESCE(p_proposal->>'excluded_work', '')) > 1000
     OR pg_catalog.length(COALESCE(p_proposal->>'notes', '')) > 1000 THEN
    RAISE EXCEPTION 'Proposal fields are invalid' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.proposals (
    package_id, contractor_id, total_price, currency, proposed_duration_days,
    scope_summary, included_materials, excluded_work, payment_schedule_terms,
    notes, status
  ) VALUES (
    p_package_id, v_actor, v_total, v_currency, v_duration,
    v_scope, NULLIF(pg_catalog.btrim(p_proposal->>'included_materials'), ''),
    NULLIF(pg_catalog.btrim(p_proposal->>'excluded_work'), ''), v_payment_terms,
    NULLIF(pg_catalog.btrim(p_proposal->>'notes'), ''), 'draft'
  ) RETURNING * INTO v_proposal;

  FOR v_item IN SELECT value FROM pg_catalog.jsonb_array_elements(p_items)
  LOOP
    IF pg_catalog.jsonb_typeof(v_item) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'BOQ item is invalid' USING ERRCODE = '22023';
    END IF;

    v_description := pg_catalog.btrim(COALESCE(v_item->>'item_description', ''));
    v_unit := pg_catalog.btrim(COALESCE(v_item->>'unit', ''));
    v_quantity_input := (v_item->>'quantity')::NUMERIC;
    v_quantity := v_quantity_input::NUMERIC(10, 2);
    v_unit_price_input := (v_item->>'unit_price')::NUMERIC;
    v_unit_price := v_unit_price_input::NUMERIC(14, 2);

    IF pg_catalog.length(v_description) < 2 OR pg_catalog.length(v_description) > 200
       OR v_unit = '' OR v_quantity <= 0 OR v_quantity > 99999999
       OR v_quantity_input <> v_quantity OR v_unit_price < 0
       OR v_unit_price > 999999999 OR v_unit_price_input <> v_unit_price THEN
      RAISE EXCEPTION 'BOQ item fields are invalid' USING ERRCODE = '23514';
    END IF;

    v_line_total := pg_catalog.round(v_quantity * v_unit_price, 2);
    v_items_total := v_items_total + v_line_total;

    INSERT INTO public.proposal_items (
      proposal_id, item_description, quantity, unit, unit_price, total_price
    ) VALUES (
      v_proposal.id, v_description, v_quantity, v_unit, v_unit_price, v_line_total
    );
  END LOOP;

  IF v_items_total <> v_total THEN
    RAISE EXCEPTION 'Proposal total must equal the BOQ total' USING ERRCODE = '23514';
  END IF;

  UPDATE public.proposals AS proposal
  SET status = 'submitted', submitted_at = pg_catalog.now()
  WHERE proposal.id = v_proposal.id
  RETURNING * INTO v_proposal;

  RETURN v_proposal;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_proposal_with_boq(UUID, JSONB, JSONB) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.submit_proposal_with_boq(UUID, JSONB, JSONB) TO authenticated;
