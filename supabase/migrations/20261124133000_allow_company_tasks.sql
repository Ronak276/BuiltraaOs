-- A company task belongs to its owner's workspace and has no project.
ALTER TABLE public.tasks ALTER COLUMN project_id DROP NOT NULL;
