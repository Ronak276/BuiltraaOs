CREATE TABLE public.company_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  company_id uuid REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  contact_type text NOT NULL DEFAULT 'client',
  company_name text,
  email text,
  phone text,
  city text,
  state text,
  notes text,
  deal_id uuid REFERENCES public.deals(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_contacts TO authenticated;
GRANT ALL ON public.company_contacts TO service_role;

ALTER TABLE public.company_contacts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Workspace can view contacts" ON public.company_contacts
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

CREATE POLICY "Workspace can add contacts" ON public.company_contacts
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

CREATE POLICY "Workspace can update contacts" ON public.company_contacts
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

CREATE POLICY "Workspace can delete contacts" ON public.company_contacts
  FOR DELETE TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

CREATE TRIGGER company_contacts_touch BEFORE UPDATE ON public.company_contacts
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX company_contacts_owner_idx ON public.company_contacts (owner_id);
CREATE INDEX company_contacts_deal_idx ON public.company_contacts (deal_id);