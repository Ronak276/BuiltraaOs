
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS full_name text,
  ADD COLUMN IF NOT EXISTS company text,
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS user_type text,
  ADD COLUMN IF NOT EXISTS primary_use_case text,
  ADD COLUMN IF NOT EXISTS annual_volume text,
  ADD COLUMN IF NOT EXISTS heard_about text,
  ADD COLUMN IF NOT EXISTS pipedrive_person_id text,
  ADD COLUMN IF NOT EXISTS pipedrive_deal_id text,
  ADD COLUMN IF NOT EXISTS pipedrive_synced boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS onboarding_completed boolean NOT NULL DEFAULT false;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_user_type_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_user_type_check
  CHECK (user_type IS NULL OR user_type IN ('developer','builder_gc','investor','other'));

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_annual_volume_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_annual_volume_check
  CHECK (annual_volume IS NULL OR annual_volume IN ('1-2','3-5','6-10','10+'));
