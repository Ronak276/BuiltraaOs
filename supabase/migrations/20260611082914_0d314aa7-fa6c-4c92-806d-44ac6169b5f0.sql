
DELETE FROM public.deal_checklist_items a
USING public.deal_checklist_items b
WHERE a.deal_id = b.deal_id
  AND a.stage = b.stage
  AND a.title = b.title
  AND a.created_at > b.created_at;

CREATE UNIQUE INDEX IF NOT EXISTS deal_checklist_items_unique_title
  ON public.deal_checklist_items(deal_id, stage, title);
