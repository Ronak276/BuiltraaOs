ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS project_manager text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS superintendent text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS coordinator text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS team_subs jsonb NOT NULL DEFAULT '[]'::jsonb;