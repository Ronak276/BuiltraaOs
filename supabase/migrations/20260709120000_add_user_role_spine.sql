-- Coarse role spine: profiles.user_role ('homeowner' | 'pro').
-- Derived once from the finer profiles.user_type, then owned independently.
-- text + CHECK to match the repo convention (no native enum type).
--
-- Fine-grained user_type is intentionally KEPT: it still powers the dashboard
-- builder sub-persona and the Pipedrive sync payload. user_role is the new
-- coarse classifier that dashboard / nav / terminology branch on.

-- 1. Columns (idempotent). Existing rows receive the column DEFAULTs:
--    user_role = 'homeowner', role_confirmed = false. The backfill below then
--    promotes rows that already carry an unambiguous user_type.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS user_role text NOT NULL DEFAULT 'homeowner',
  ADD COLUMN IF NOT EXISTS role_confirmed boolean NOT NULL DEFAULT false;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_user_role_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_user_role_check
  CHECK (user_role IN ('homeowner','pro'));

-- 2. Idempotent backfill from user_type + count logging.
--    Mapping:
--      landowner                      -> homeowner, confirmed
--      developer / builder_gc / investor -> pro, confirmed
--      other / NULL                   -> homeowner placeholder, NOT confirmed
--                                        (already the column default; left for
--                                         the blocking one-time re-pick on login)
--    Re-running is safe: the WHERE guards skip rows already in their target
--    state, so a user who has since re-picked (role_confirmed = true, user_type
--    still NULL/other) is never reset.
DO $$
DECLARE
  n_pro int;
  n_homeowner int;
  n_flagged int;
  t_pro int;
  t_homeowner int;
BEGIN
  UPDATE public.profiles
     SET user_role = 'pro', role_confirmed = true
   WHERE user_type IN ('developer','builder_gc','investor')
     AND (user_role IS DISTINCT FROM 'pro' OR role_confirmed IS DISTINCT FROM true);
  GET DIAGNOSTICS n_pro = ROW_COUNT;

  UPDATE public.profiles
     SET user_role = 'homeowner', role_confirmed = true
   WHERE user_type = 'landowner'
     AND (user_role IS DISTINCT FROM 'homeowner' OR role_confirmed IS DISTINCT FROM true);
  GET DIAGNOSTICS n_homeowner = ROW_COUNT;

  SELECT count(*) FILTER (WHERE role_confirmed = false),
         count(*) FILTER (WHERE user_role = 'pro'),
         count(*) FILTER (WHERE user_role = 'homeowner')
    INTO n_flagged, t_pro, t_homeowner
    FROM public.profiles;

  RAISE NOTICE 'user_role backfill — mapped this run: % -> pro (confirmed), % -> homeowner (confirmed from landowner). Flagged for blocking re-pick: %. Final totals: % pro / % homeowner.',
    n_pro, n_homeowner, n_flagged, t_pro, t_homeowner;
END $$;

-- 3. New signups start homeowner + unconfirmed. onboarding_completed still
--    gates them into /onboarding, whose required two-option picker sets
--    role_confirmed = true — so brand-new users never hit the blocking gate.
--    (Behaviour is identical to the column DEFAULTs; recreated explicitly so
--    the intended new-row state is self-documenting.)
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name, user_role, role_confirmed)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email, '@', 1)),
    'homeowner',
    false
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
