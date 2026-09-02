ALTER TABLE public.deal_checklist_items
  ADD COLUMN IF NOT EXISTS assignee text,
  ADD COLUMN IF NOT EXISTS due_date date;