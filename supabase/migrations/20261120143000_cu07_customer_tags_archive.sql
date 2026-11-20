ALTER TABLE public.company_contacts
  ADD COLUMN customer_tags text[] NOT NULL DEFAULT '{}',
  ADD COLUMN archived_at timestamptz;
