CREATE TABLE public.company_vendors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  company_id uuid REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  category text,
  contact_name text,
  email text,
  phone text,
  address text,
  city text,
  state text,
  website text,
  license_number text,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_vendors TO authenticated;
GRANT ALL ON public.company_vendors TO service_role;

ALTER TABLE public.company_vendors ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view company vendors"
  ON public.company_vendors FOR SELECT TO authenticated
  USING (owner_id = auth.uid() OR (company_id IS NOT NULL AND company_id IN (SELECT public.user_company_ids(auth.uid()))));

CREATE POLICY "Members can add company vendors"
  ON public.company_vendors FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid() AND (company_id IS NULL OR company_id IN (SELECT public.user_company_ids(auth.uid()))));

CREATE POLICY "Members can update company vendors"
  ON public.company_vendors FOR UPDATE TO authenticated
  USING (owner_id = auth.uid() OR (company_id IS NOT NULL AND company_id IN (SELECT public.user_company_ids(auth.uid()))))
  WITH CHECK (owner_id = auth.uid() OR (company_id IS NOT NULL AND company_id IN (SELECT public.user_company_ids(auth.uid()))));

CREATE POLICY "Members can delete company vendors"
  ON public.company_vendors FOR DELETE TO authenticated
  USING (owner_id = auth.uid() OR (company_id IS NOT NULL AND company_id IN (SELECT public.user_company_ids(auth.uid()))));

CREATE TRIGGER company_vendors_touch
  BEFORE UPDATE ON public.company_vendors
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX company_vendors_company_idx ON public.company_vendors (company_id);
CREATE INDEX company_vendors_owner_idx ON public.company_vendors (owner_id);

ALTER TABLE public.estimate_items
  ADD COLUMN vendor_id uuid REFERENCES public.company_vendors(id) ON DELETE SET NULL;

ALTER TABLE public.schedule_tasks
  ADD COLUMN vendor_id uuid REFERENCES public.company_vendors(id) ON DELETE SET NULL;