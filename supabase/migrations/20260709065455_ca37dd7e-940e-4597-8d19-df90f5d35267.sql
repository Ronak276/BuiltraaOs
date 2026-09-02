ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS user_role text
    CHECK (user_role IN ('homeowner', 'pro')),
  ADD COLUMN IF NOT EXISTS role_confirmed boolean NOT NULL DEFAULT false;