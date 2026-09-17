-- Optional schema enhancement for company compliance items
-- Adds review jsonb and reviewed_at timestamp columns to public.company_compliance_items

ALTER TABLE public.company_compliance_items 
  ADD COLUMN IF NOT EXISTS review jsonb,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

-- Ensure authenticated users and service_role can select and update
GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_compliance_items TO authenticated;
GRANT ALL ON public.company_compliance_items TO service_role;
