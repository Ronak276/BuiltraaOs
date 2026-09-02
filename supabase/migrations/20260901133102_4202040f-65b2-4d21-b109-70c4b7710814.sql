ALTER TABLE public.deals
  ADD COLUMN IF NOT EXISTS lifecycle text NOT NULL DEFAULT 'pipeline';

ALTER TABLE public.deals
  DROP CONSTRAINT IF EXISTS deals_lifecycle_check;

ALTER TABLE public.deals
  ADD CONSTRAINT deals_lifecycle_check
  CHECK (lifecycle IN ('pipeline','preconstruction','permitting','construction','disposition','completed'));

UPDATE public.deals
SET lifecycle = 'construction'
WHERE lifecycle = 'pipeline'
  AND (converted_to_project IS TRUE OR project_id IS NOT NULL);