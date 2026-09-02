
-- Create deals table
CREATE TABLE public.deals (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  owner_id uuid NOT NULL,
  address text NOT NULL,
  city text,
  state text,
  apn text,
  status text NOT NULL DEFAULT 'New',
  decision text,
  zoning_code text,
  lot_size_sf numeric,
  setbacks_front numeric,
  setbacks_side numeric,
  setbacks_rear numeric,
  max_height_ft numeric,
  max_width_ft numeric,
  max_depth_ft numeric,
  max_buildable_sf numeric,
  arv_estimate numeric,
  strategy text,
  strategy_options jsonb NOT NULL DEFAULT '[]'::jsonb,
  feasibility_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT deals_status_check CHECK (status IN ('New','Feasibility','Strategy','Underwriting','Decision')),
  CONSTRAINT deals_decision_check CHECK (decision IS NULL OR decision IN ('Go','Pass','Hold'))
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.deals TO authenticated;
GRANT ALL ON public.deals TO service_role;

ALTER TABLE public.deals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners manage deals" ON public.deals
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE TRIGGER deals_touch_updated_at
  BEFORE UPDATE ON public.deals
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Extend projects
ALTER TABLE public.projects
  ADD COLUMN source_deal_id uuid REFERENCES public.deals(id) ON DELETE SET NULL,
  ADD COLUMN phase text NOT NULL DEFAULT 'Pre-Construction';

ALTER TABLE public.projects
  ADD CONSTRAINT projects_phase_check CHECK (phase IN ('Pre-Construction','Horizontal','Vertical','Closeout'));
