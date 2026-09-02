ALTER TABLE public.estimate_items
  ADD COLUMN IF NOT EXISTS benchmark_flag TEXT CHECK (benchmark_flag IN ('high','in_range','low')),
  ADD COLUMN IF NOT EXISTS benchmark_basis TEXT;