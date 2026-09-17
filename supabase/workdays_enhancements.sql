-- Optional schema enhancements for Workdays & Holidays
-- Adds is_observed, end_date, notes and expands check constraints

ALTER TABLE public.company_workday_exceptions
  ADD COLUMN IF NOT EXISTS is_observed boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS end_date date,
  ADD COLUMN IF NOT EXISTS notes text;

-- Broaden constraints to allow friendly names
ALTER TABLE public.company_workday_exceptions DROP CONSTRAINT IF EXISTS company_workday_exceptions_kind_check;
ALTER TABLE public.company_workday_exceptions ADD CONSTRAINT company_workday_exceptions_kind_check 
  CHECK (kind IN ('holiday', 'custom_off', 'working_override', 'closure', 'working_day'));

ALTER TABLE public.company_workday_exceptions DROP CONSTRAINT IF EXISTS company_workday_exceptions_source_check;
ALTER TABLE public.company_workday_exceptions ADD CONSTRAINT company_workday_exceptions_source_check 
  CHECK (source IN ('us_federal', 'custom', 'builtin'));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_workday_exceptions TO authenticated;
GRANT ALL ON public.company_workday_exceptions TO service_role;
