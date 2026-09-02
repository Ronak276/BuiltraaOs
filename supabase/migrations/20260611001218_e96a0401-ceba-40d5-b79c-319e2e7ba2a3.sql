ALTER TABLE public.estimates
  ADD COLUMN IF NOT EXISTS deal_id uuid REFERENCES public.deals(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS estimates_deal_id_idx ON public.estimates(deal_id);
CREATE INDEX IF NOT EXISTS estimates_project_id_idx ON public.estimates(project_id);