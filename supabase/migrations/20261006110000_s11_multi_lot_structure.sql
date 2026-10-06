-- Migration for S11: Multi-Lot Structure & Cost Allocation
-- Adds parent-child relationship, lot metadata, and shared cost allocation fields.

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS parent_project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS is_parent BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS lot_number TEXT,
  ADD COLUMN IF NOT EXISTS model_name TEXT,
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS entity_id TEXT,
  ADD COLUMN IF NOT EXISTS allocation_basis TEXT NOT NULL DEFAULT 'even',
  ADD COLUMN IF NOT EXISTS allocation_weight NUMERIC,
  ADD COLUMN IF NOT EXISTS permit_record JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS shared_site_costs JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_projects_parent_project_id ON public.projects(parent_project_id);
CREATE INDEX IF NOT EXISTS idx_projects_entity_id ON public.projects(entity_id);

ALTER TABLE public.deals
  ADD COLUMN IF NOT EXISTS parent_deal_id UUID REFERENCES public.deals(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS is_parent BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS lot_number TEXT,
  ADD COLUMN IF NOT EXISTS model_name TEXT;

CREATE INDEX IF NOT EXISTS idx_deals_parent_deal_id ON public.deals(parent_deal_id);

ALTER TABLE public.estimate_items
  ADD COLUMN IF NOT EXISTS is_allocated_from_parent BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS parent_item_id TEXT,
  ADD COLUMN IF NOT EXISTS allocation_basis_label TEXT;
