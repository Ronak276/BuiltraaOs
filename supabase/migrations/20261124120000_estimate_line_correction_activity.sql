-- Audit user-attributed estimate line corrections in the same transaction as the edit.
ALTER TABLE public.deal_activities
  ADD COLUMN IF NOT EXISTS actor text,
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS file_name text,
  ADD COLUMN IF NOT EXISTS file_url text,
  ADD COLUMN IF NOT EXISTS storage_path text;

CREATE POLICY "Read corrections for accessible deals"
ON public.deal_activities FOR SELECT TO authenticated
USING (
  activity_type = 'estimate_line_corrected'
  AND EXISTS (SELECT 1 FROM public.deals d WHERE d.id = deal_activities.deal_id)
);

CREATE POLICY "Restrict estimate correction visibility"
ON public.deal_activities AS RESTRICTIVE FOR SELECT TO authenticated
USING (
  activity_type <> 'estimate_line_corrected'
  OR EXISTS (SELECT 1 FROM public.deals d WHERE d.id = deal_activities.deal_id)
);

CREATE POLICY "Prevent replacing estimate corrections"
ON public.deal_activities AS RESTRICTIVE FOR UPDATE TO authenticated
USING (activity_type <> 'estimate_line_corrected')
WITH CHECK (activity_type <> 'estimate_line_corrected');

CREATE POLICY "Prevent deleting estimate corrections"
ON public.deal_activities AS RESTRICTIVE FOR DELETE TO authenticated
USING (activity_type <> 'estimate_line_corrected');

CREATE POLICY "Prevent inserting estimate corrections directly"
ON public.deal_activities AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (activity_type <> 'estimate_line_corrected');

CREATE OR REPLACE FUNCTION public.audit_estimate_line_correction()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  editor_id uuid := auth.uid();
  linked_deal uuid;
  editor_name text;
  changes jsonb;
  summary text;
BEGIN
  IF editor_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT coalesce(e.deal_id, p.deal_id, p.source_deal_id)
  INTO linked_deal
  FROM public.estimates e
  LEFT JOIN public.projects p ON p.id = e.project_id
  WHERE e.id = NEW.estimate_id;

  IF linked_deal IS NULL THEN
    SELECT coalesce(p.deal_id, p.source_deal_id) INTO linked_deal
    FROM public.projects p
    WHERE p.estimate_id = NEW.estimate_id
      AND coalesce(p.deal_id, p.source_deal_id) IS NOT NULL
    ORDER BY p.id
    LIMIT 1;
  END IF;

  IF linked_deal IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT jsonb_object_agg(n.key, jsonb_build_object('old', o.value, 'new', n.value)),
         string_agg(
           replace(n.key, '_', ' ') || ': ' ||
           coalesce(o.value #>> '{}', 'empty') || ' → ' ||
           coalesce(n.value #>> '{}', 'empty'),
           E'\n' ORDER BY n.key
         )
  INTO changes, summary
  FROM jsonb_each(to_jsonb(NEW)) AS n
  JOIN jsonb_each(to_jsonb(OLD)) AS o USING (key)
  WHERE n.value IS DISTINCT FROM o.value
    AND n.key IN (
      'description', 'quantity', 'unit', 'unit_cost', 'markup_pct',
      'category', 'category_name', 'line_type', 'vendor_id', 'actual_cost',
      'cost_to_complete', 'is_complete'
    );

  IF changes IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT nullif(display_name, '') INTO editor_name
  FROM public.profiles WHERE id = editor_id;

  INSERT INTO public.deal_activities (deal_id, actor, activity_type, title, description, metadata, created_at)
  VALUES (
    linked_deal, coalesce(editor_name, editor_id::text), 'estimate_line_corrected',
    'Estimate line corrected: ' || coalesce(NEW.description, 'Estimate line item'),
    summary,
    jsonb_build_object('estimate_id', NEW.estimate_id, 'item_id', NEW.id, 'user_id', editor_id, 'changes', changes),
    clock_timestamp()
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS audit_estimate_line_correction ON public.estimate_items;
CREATE TRIGGER audit_estimate_line_correction
AFTER UPDATE ON public.estimate_items
FOR EACH ROW EXECUTE FUNCTION public.audit_estimate_line_correction();

REVOKE EXECUTE ON FUNCTION public.audit_estimate_line_correction() FROM PUBLIC, anon, authenticated;
