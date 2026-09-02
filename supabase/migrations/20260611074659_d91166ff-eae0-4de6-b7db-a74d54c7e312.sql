ALTER TABLE public.deals
  ADD COLUMN IF NOT EXISTS proforma_confirmed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS dev_memo jsonb,
  ADD COLUMN IF NOT EXISTS pitch_deck jsonb;