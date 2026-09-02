-- Migration: 20260712000000_cost_category_spine_and_actuals.sql
-- Description: Adds the 6-category spine enum and project_cost_items table for line-level project actuals and Build Sheet v1.

-- 1. Create Spine Category Enum if not exists
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'cost_category_spine') THEN
    CREATE TYPE cost_category_spine AS ENUM ('ACQ', 'PRE', 'CON', 'FIN', 'HOLD', 'DIS', 'REV');
  END IF;
END $$;

-- 2. Create project_cost_items Table
CREATE TABLE IF NOT EXISTS public.project_cost_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  deal_id UUID REFERENCES public.deals(id) ON DELETE SET NULL,
  estimate_id UUID REFERENCES public.estimates(id) ON DELETE SET NULL,
  owner_id UUID NOT NULL,
  spine_category cost_category_spine NOT NULL,
  subcategory TEXT NOT NULL,
  cost_code TEXT,
  description TEXT NOT NULL,
  vendor TEXT,
  invoice_number TEXT,
  doc_date DATE,
  quantity NUMERIC DEFAULT 1,
  unit TEXT DEFAULT 'ea',
  unit_cost NUMERIC,
  amount NUMERIC NOT NULL,
  source_type TEXT DEFAULT 'extracted', -- 'extracted' | 'manual' | 'contract'
  source_doc_name TEXT,
  source_doc_id TEXT,
  source_storage_path TEXT,
  confidence_score NUMERIC,
  needs_review BOOLEAN DEFAULT false,
  audit_note TEXT,
  is_excluded BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Indexes for fast aggregation and querying
CREATE INDEX IF NOT EXISTS idx_project_cost_items_project_id ON public.project_cost_items(project_id);
CREATE INDEX IF NOT EXISTS idx_project_cost_items_category ON public.project_cost_items(project_id, spine_category);
CREATE INDEX IF NOT EXISTS idx_project_cost_items_owner_id ON public.project_cost_items(owner_id);

-- 4. Enable Row Level Security (RLS)
ALTER TABLE public.project_cost_items ENABLE ROW LEVEL SECURITY;

-- 5. RLS Policies
DROP POLICY IF EXISTS "Users can view project cost items for their projects" ON public.project_cost_items;
CREATE POLICY "Users can view project cost items for their projects"
  ON public.project_cost_items FOR SELECT
  USING (
    owner_id = auth.uid()
    OR project_id IN (SELECT id FROM public.projects WHERE owner_id = auth.uid())
  );

DROP POLICY IF EXISTS "Users can insert project cost items for their projects" ON public.project_cost_items;
CREATE POLICY "Users can insert project cost items for their projects"
  ON public.project_cost_items FOR INSERT
  WITH CHECK (
    owner_id = auth.uid()
    OR project_id IN (SELECT id FROM public.projects WHERE owner_id = auth.uid())
  );

DROP POLICY IF EXISTS "Users can update project cost items for their projects" ON public.project_cost_items;
CREATE POLICY "Users can update project cost items for their projects"
  ON public.project_cost_items FOR UPDATE
  USING (
    owner_id = auth.uid()
    OR project_id IN (SELECT id FROM public.projects WHERE owner_id = auth.uid())
  );

DROP POLICY IF EXISTS "Users can delete project cost items for their projects" ON public.project_cost_items;
CREATE POLICY "Users can delete project cost items for their projects"
  ON public.project_cost_items FOR DELETE
  USING (
    owner_id = auth.uid()
    OR project_id IN (SELECT id FROM public.projects WHERE owner_id = auth.uid())
  );

-- 6. Add budget_by_category JSON column on projects if not present for category budget tracking
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'projects' AND column_name = 'budget_by_category'
  ) THEN
    ALTER TABLE public.projects ADD COLUMN budget_by_category JSONB DEFAULT '{}'::jsonb;
  END IF;
END $$;
