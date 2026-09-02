-- Add project linkage and metadata columns (additive, non-destructive)

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS deal_id uuid REFERENCES public.deals(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS estimate_id uuid REFERENCES public.estimates(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS current_phase text DEFAULT 'Pre-Construction',
  ADD COLUMN IF NOT EXISTS status text DEFAULT 'Active',
  ADD COLUMN IF NOT EXISTS start_date date DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS target_completion date DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS contract_value numeric DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS property_type text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS finished_living_sf numeric DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS gross_construction_sf numeric DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS bedrooms int DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS bathrooms numeric DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS finish_level text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS converted_from_deal bool DEFAULT false,
  ADD COLUMN IF NOT EXISTS photo_url text DEFAULT NULL;

ALTER TABLE public.deals
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS converted_to_project bool DEFAULT false;

ALTER TABLE public.estimates
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'schedules') THEN
    EXECUTE 'ALTER TABLE public.schedules ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL';
  END IF;
END $$;