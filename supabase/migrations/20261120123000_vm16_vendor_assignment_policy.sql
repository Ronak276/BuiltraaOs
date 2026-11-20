ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS vendor_assignment_policy text NOT NULL DEFAULT 'warning_only'
  CHECK (vendor_assignment_policy IN ('warning_only', 'hard_stop'));
