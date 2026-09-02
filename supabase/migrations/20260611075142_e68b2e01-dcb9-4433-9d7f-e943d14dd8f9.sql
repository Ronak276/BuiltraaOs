
CREATE TABLE IF NOT EXISTS public.deal_acquisition (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id uuid NOT NULL UNIQUE REFERENCES public.deals(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL,
  listing_agent text,
  buyer_agent text,
  commission_fees numeric,
  other_acquisition_costs numeric,
  lender_name text,
  lender_contact text,
  contract_date date,
  tentative_close_date date,
  actual_close_date date,
  purchase_price numeric,
  title_company text,
  title_company_contact text,
  status text DEFAULT 'draft',
  notes text,
  contract_storage_path text,
  contract_file_name text,
  ai_extraction jsonb,
  ai_extracted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.deal_acquisition TO authenticated;
GRANT ALL ON public.deal_acquisition TO service_role;

ALTER TABLE public.deal_acquisition ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners manage their deal acquisition"
ON public.deal_acquisition
FOR ALL
TO authenticated
USING (owner_id = auth.uid())
WITH CHECK (owner_id = auth.uid());

CREATE TRIGGER deal_acquisition_touch
BEFORE UPDATE ON public.deal_acquisition
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Storage policies for the deal-files bucket (path layout: {owner_id}/{deal_id}/...)
CREATE POLICY "Users read their own deal files"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'deal-files' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "Users upload their own deal files"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'deal-files' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "Users update their own deal files"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'deal-files' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "Users delete their own deal files"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'deal-files' AND (storage.foldername(name))[1] = auth.uid()::text);
