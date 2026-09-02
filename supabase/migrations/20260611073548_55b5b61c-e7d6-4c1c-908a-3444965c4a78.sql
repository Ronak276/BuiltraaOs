CREATE TABLE public.deal_checklist_items (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  deal_id UUID NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL,
  stage INT NOT NULL CHECK (stage BETWEEN 1 AND 7),
  title TEXT NOT NULL,
  done BOOLEAN NOT NULL DEFAULT FALSE,
  position INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX deal_checklist_items_deal_stage_idx ON public.deal_checklist_items(deal_id, stage, position);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.deal_checklist_items TO authenticated;
GRANT ALL ON public.deal_checklist_items TO service_role;

ALTER TABLE public.deal_checklist_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners manage their checklist items"
  ON public.deal_checklist_items
  FOR ALL
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

CREATE TRIGGER trg_deal_checklist_items_touch
  BEFORE UPDATE ON public.deal_checklist_items
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();