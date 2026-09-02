
ALTER TABLE public.deal_acquisition
  ADD COLUMN IF NOT EXISTS feasibility_period_days integer,
  ADD COLUMN IF NOT EXISTS feasibility_tests jsonb NOT NULL DEFAULT '[]'::jsonb;
