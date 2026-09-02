ALTER TABLE public.deals
  ADD COLUMN arv_status text DEFAULT 'deferred',
  ADD COLUMN subject_program jsonb DEFAULT NULL,
  ADD COLUMN arv_assumptions jsonb DEFAULT NULL;