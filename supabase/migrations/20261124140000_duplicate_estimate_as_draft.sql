-- Copy planned scope in one transaction using the caller's existing RLS access.
CREATE OR REPLACE FUNCTION public.duplicate_estimate_as_draft(source_estimate_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  editor_id uuid := auth.uid();
  draft_id uuid;
BEGIN
  IF editor_id IS NULL THEN
    RAISE EXCEPTION 'Sign in to duplicate an estimate.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.estimates (
    owner_id, name, status, estimate_type, tax_pct, margin_pct, params,
    notes, schedule_notes, terms_and_conditions
  )
  SELECT editor_id, e.name || ' (Draft copy)', 'draft', e.estimate_type, e.tax_pct,
         e.margin_pct,
         CASE WHEN jsonb_typeof(e.params) = 'object'
           THEN e.params - ARRAY['deal_id', 'project_id', 'plan_files']
         END,
         e.notes, e.schedule_notes, e.terms_and_conditions
  FROM public.estimates e
  WHERE e.id = source_estimate_id
  RETURNING id INTO draft_id;

  IF draft_id IS NULL THEN
    RAISE EXCEPTION 'Estimate is unavailable.';
  END IF;

  INSERT INTO public.estimate_items (
    estimate_id, owner_id, category, category_name, line_type, description,
    details, quantity, unit, unit_cost, markup_pct, sort_order, vendor_id,
    benchmark_basis, benchmark_flag
  )
  SELECT draft_id, editor_id, i.category, i.category_name, i.line_type, i.description,
         i.details, i.quantity, i.unit, i.unit_cost, i.markup_pct, i.sort_order, i.vendor_id,
         i.benchmark_basis, i.benchmark_flag
  FROM public.estimate_items i
  WHERE i.estimate_id = source_estimate_id;

  RETURN draft_id;
END;
$$;

REVOKE ALL ON FUNCTION public.duplicate_estimate_as_draft(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.duplicate_estimate_as_draft(uuid) TO authenticated;
