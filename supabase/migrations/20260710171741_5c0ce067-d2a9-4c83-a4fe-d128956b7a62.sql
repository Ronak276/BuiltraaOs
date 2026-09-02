
CREATE OR REPLACE FUNCTION public.guard_company_members_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN
    RAISE EXCEPTION 'company_id cannot be changed';
  END IF;
  IF NEW.invited_by IS DISTINCT FROM OLD.invited_by THEN
    RAISE EXCEPTION 'invited_by cannot be changed';
  END IF;
  IF OLD.user_id IS NOT NULL AND NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'user_id cannot be reassigned';
  END IF;
  IF NEW.role::text = 'owner' AND (OLD.role IS NULL OR OLD.role::text <> 'owner') THEN
    RAISE EXCEPTION 'role "owner" cannot be assigned via company_members';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_company_members_update ON public.company_members;
CREATE TRIGGER guard_company_members_update
BEFORE UPDATE ON public.company_members
FOR EACH ROW EXECUTE FUNCTION public.guard_company_members_update();
