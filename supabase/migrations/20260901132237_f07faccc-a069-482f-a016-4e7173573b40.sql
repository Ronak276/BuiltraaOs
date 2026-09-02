CREATE TABLE public.owners_rep_agreements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  deal_id uuid REFERENCES public.deals(id) ON DELETE SET NULL,
  service_id uuid REFERENCES public.services(id) ON DELETE SET NULL,
  tier text NOT NULL,
  tier_label text NOT NULL,
  tier_pct numeric NOT NULL,
  construction_cost numeric NOT NULL DEFAULT 0,
  fee numeric NOT NULL DEFAULT 0,
  mobilization_fee numeric NOT NULL DEFAULT 0,
  onboarding_fee numeric NOT NULL DEFAULT 0,
  balance numeric NOT NULL DEFAULT 0,
  monthly_installment numeric NOT NULL DEFAULT 0,
  installment_count integer NOT NULL DEFAULT 10,
  minimum_applied boolean NOT NULL DEFAULT false,
  property_address text,
  sections jsonb NOT NULL DEFAULT '[]'::jsonb,
  initials jsonb NOT NULL DEFAULT '[]'::jsonb,
  signed_name text,
  signed_initials text,
  signature_data_url text,
  signed_at timestamptz,
  signed_ip text,
  status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.owners_rep_agreements TO authenticated;
GRANT ALL ON public.owners_rep_agreements TO service_role;

ALTER TABLE public.owners_rep_agreements ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners manage their own owner's rep agreements"
  ON public.owners_rep_agreements FOR ALL
  TO authenticated
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

CREATE INDEX owners_rep_agreements_owner_deal_idx ON public.owners_rep_agreements (owner_id, deal_id);

CREATE TRIGGER owners_rep_agreements_touch
  BEFORE UPDATE ON public.owners_rep_agreements
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();