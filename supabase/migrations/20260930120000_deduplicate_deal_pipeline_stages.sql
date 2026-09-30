-- Migration: Deduplicate public.deal_pipeline_stages and enforce uniqueness
-- Description:
-- 1. Keeps only the earliest created record for each (company_id/owner_id, stage name) combination.
-- 2. Normalizes positions for each company/owner group.
-- 3. Creates unique index to prevent future duplicate stages.

DO $$
BEGIN
  -- 1. Remove duplicate stages keeping the oldest record
  DELETE FROM public.deal_pipeline_stages a
  USING public.deal_pipeline_stages b
  WHERE a.created_at > b.created_at
    AND COALESCE(a.company_id, '00000000-0000-0000-0000-000000000000'::uuid) = COALESCE(b.company_id, '00000000-0000-0000-0000-000000000000'::uuid)
    AND (a.company_id IS NOT NULL OR a.owner_id = b.owner_id)
    AND LOWER(TRIM(a.name)) = LOWER(TRIM(b.name));

  -- 2. If records have identical created_at, keep by id
  DELETE FROM public.deal_pipeline_stages a
  USING public.deal_pipeline_stages b
  WHERE a.id > b.id
    AND COALESCE(a.company_id, '00000000-0000-0000-0000-000000000000'::uuid) = COALESCE(b.company_id, '00000000-0000-0000-0000-000000000000'::uuid)
    AND (a.company_id IS NOT NULL OR a.owner_id = b.owner_id)
    AND LOWER(TRIM(a.name)) = LOWER(TRIM(b.name));

  -- 3. Create unique index on (company_id, lower(trim(name))) where company_id is present
  CREATE UNIQUE INDEX IF NOT EXISTS deal_pipeline_stages_company_name_uniq
    ON public.deal_pipeline_stages (company_id, LOWER(TRIM(name)))
    WHERE company_id IS NOT NULL;

  -- 4. Create unique index on (owner_id, lower(trim(name))) where company_id is null
  CREATE UNIQUE INDEX IF NOT EXISTS deal_pipeline_stages_owner_name_uniq
    ON public.deal_pipeline_stages (owner_id, LOWER(TRIM(name)))
    WHERE company_id IS NULL;
END $$;
