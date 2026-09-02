
ALTER TABLE public.estimates
  ADD COLUMN IF NOT EXISTS estimate_type text NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS params jsonb,
  ADD COLUMN IF NOT EXISTS notes text;

ALTER TABLE public.estimate_items
  ADD COLUMN IF NOT EXISTS category_name text,
  ADD COLUMN IF NOT EXISTS line_type text,
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0;

ALTER TABLE public.estimate_items ALTER COLUMN category DROP NOT NULL;
