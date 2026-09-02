ALTER TABLE public.deals
  ADD COLUMN IF NOT EXISTS zoning_summary text,
  ADD COLUMN IF NOT EXISTS arv_basis text,
  ADD COLUMN IF NOT EXISTS risk_flags jsonb NOT NULL DEFAULT '[]'::jsonb;