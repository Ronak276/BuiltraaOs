
-- ============ COMPANIES ============
CREATE TABLE public.companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT 'My Company',
  logo_url TEXT,
  address TEXT,
  phone TEXT,
  license_number TEXT,
  website TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.companies TO authenticated;
GRANT ALL ON public.companies TO service_role;

ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER companies_touch_updated_at
  BEFORE UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ============ COMPANY MEMBERS ============
CREATE TYPE public.company_role AS ENUM ('super_admin', 'admin', 'member');
CREATE TYPE public.member_status AS ENUM ('pending', 'active', 'disabled');

CREATE TABLE public.company_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  email TEXT NOT NULL,
  role public.company_role NOT NULL DEFAULT 'member',
  status public.member_status NOT NULL DEFAULT 'pending',
  invited_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  invited_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  joined_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, email)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_members TO authenticated;
GRANT ALL ON public.company_members TO service_role;

ALTER TABLE public.company_members ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER company_members_touch_updated_at
  BEFORE UPDATE ON public.company_members
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX company_members_company_idx ON public.company_members(company_id);
CREATE INDEX company_members_user_idx ON public.company_members(user_id);

-- ============ HELPER: which companies can current user see? ============
CREATE OR REPLACE FUNCTION public.user_company_ids(_user_id UUID)
RETURNS SETOF UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.companies WHERE owner_id = _user_id
  UNION
  SELECT company_id FROM public.company_members
   WHERE user_id = _user_id AND status = 'active'
$$;

-- ============ POLICIES: companies ============
CREATE POLICY "Users can view companies they belong to"
  ON public.companies FOR SELECT TO authenticated
  USING (id IN (SELECT public.user_company_ids(auth.uid())));

CREATE POLICY "Users can create their own company"
  ON public.companies FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY "Owners can update their company"
  ON public.companies FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY "Owners can delete their company"
  ON public.companies FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

-- ============ POLICIES: company_members ============
CREATE POLICY "Members can view their company roster"
  ON public.company_members FOR SELECT TO authenticated
  USING (company_id IN (SELECT public.user_company_ids(auth.uid())));

CREATE POLICY "Company owners can invite members"
  ON public.company_members FOR INSERT TO authenticated
  WITH CHECK (
    company_id IN (SELECT id FROM public.companies WHERE owner_id = auth.uid())
  );

CREATE POLICY "Company owners can update members"
  ON public.company_members FOR UPDATE TO authenticated
  USING (company_id IN (SELECT id FROM public.companies WHERE owner_id = auth.uid()))
  WITH CHECK (company_id IN (SELECT id FROM public.companies WHERE owner_id = auth.uid()));

CREATE POLICY "Company owners can remove members"
  ON public.company_members FOR DELETE TO authenticated
  USING (company_id IN (SELECT id FROM public.companies WHERE owner_id = auth.uid()));
