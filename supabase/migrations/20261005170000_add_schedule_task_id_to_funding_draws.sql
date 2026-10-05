-- Migration: Add schedule_task_id to funding_draws
-- This links finance draw records with their corresponding schedule tasks on the build schedule

ALTER TABLE public.funding_draws
  ADD COLUMN IF NOT EXISTS schedule_task_id uuid REFERENCES public.schedule_tasks(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS funding_draws_schedule_task_idx 
  ON public.funding_draws (schedule_task_id);

-- Notify PostgREST to reload its schema cache immediately
NOTIFY pgrst, 'reload schema';
