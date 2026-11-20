ALTER TABLE public.estimate_item_bills
  ADD COLUMN IF NOT EXISTS due_date date,
  ADD COLUMN IF NOT EXISTS payment_terms text,
  ADD COLUMN IF NOT EXISTS net_days integer,
  ADD COLUMN IF NOT EXISTS deposit_pct numeric,
  ADD COLUMN IF NOT EXISTS retainage_pct numeric,
  ADD COLUMN IF NOT EXISTS paid_amount numeric;
