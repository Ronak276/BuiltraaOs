CREATE OR REPLACE FUNCTION public.user_company_ids(_user_id uuid)
RETURNS SETOF uuid
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT id FROM public.companies
   WHERE owner_id = _user_id AND _user_id = auth.uid()
  UNION
  SELECT company_id FROM public.company_members
   WHERE user_id = _user_id AND status = 'active' AND _user_id = auth.uid()
$$;

GRANT EXECUTE ON FUNCTION public.user_company_ids(uuid) TO authenticated, service_role;