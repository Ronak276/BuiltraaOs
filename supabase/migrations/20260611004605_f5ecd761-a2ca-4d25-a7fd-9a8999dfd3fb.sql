ALTER TYPE public.schedule_task_type ADD VALUE IF NOT EXISTS 'draw_request';
ALTER TABLE public.schedule_tasks ADD COLUMN IF NOT EXISTS amount numeric;