-- Migration: Ensure missing tables for audit Point 18 & secure storage bucket for Point 22
-- Tables: deal_activities, company_compliance_items, company_compliance (view), company_holidays

-- 1. deal_activities
CREATE TABLE IF NOT EXISTS public.deal_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id UUID NOT NULL,
  company_id UUID,
  user_id UUID,
  activity_type TEXT NOT NULL DEFAULT 'note',
  description TEXT NOT NULL,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- An earlier migration may already have created this table without these columns.
ALTER TABLE public.deal_activities
  ADD COLUMN IF NOT EXISTS company_id uuid,
  ADD COLUMN IF NOT EXISTS user_id uuid;

CREATE INDEX IF NOT EXISTS idx_deal_activities_deal_id ON public.deal_activities(deal_id);
CREATE INDEX IF NOT EXISTS idx_deal_activities_company_id ON public.deal_activities(company_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.deal_activities TO authenticated;
GRANT ALL ON public.deal_activities TO service_role;
ALTER TABLE public.deal_activities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Deal activities company access" ON public.deal_activities;
CREATE POLICY "Deal activities company access"
  ON public.deal_activities FOR ALL TO authenticated
  USING (
    company_id IS NULL OR
    company_id IN (SELECT public.user_company_ids(auth.uid()))
  )
  WITH CHECK (
    company_id IS NULL OR
    company_id IN (SELECT public.user_company_ids(auth.uid()))
  );

-- 2. company_compliance_items
CREATE TABLE IF NOT EXISTS public.company_compliance_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_required BOOLEAN NOT NULL DEFAULT true,
  description TEXT,
  applies_to_roles TEXT[] DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_company_compliance_company_id ON public.company_compliance_items(company_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_compliance_items TO authenticated;
GRANT ALL ON public.company_compliance_items TO service_role;
ALTER TABLE public.company_compliance_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Company compliance items policy" ON public.company_compliance_items;
CREATE POLICY "Company compliance items policy"
  ON public.company_compliance_items FOR ALL TO authenticated
  USING (company_id IN (SELECT public.user_company_ids(auth.uid())))
  WITH CHECK (company_id IN (SELECT public.user_company_ids(auth.uid())));

-- Compatibility view company_compliance pointing to company_compliance_items
CREATE OR REPLACE VIEW public.company_compliance AS
  SELECT * FROM public.company_compliance_items;

-- 3. company_holidays
CREATE TABLE IF NOT EXISTS public.company_holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  holiday_date DATE NOT NULL,
  name TEXT NOT NULL,
  is_recurring BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_company_holiday UNIQUE (company_id, holiday_date)
);

CREATE INDEX IF NOT EXISTS idx_company_holidays_company ON public.company_holidays(company_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_holidays TO authenticated;
GRANT ALL ON public.company_holidays TO service_role;
ALTER TABLE public.company_holidays ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Company holidays company policy" ON public.company_holidays;
CREATE POLICY "Company holidays company policy"
  ON public.company_holidays FOR ALL TO authenticated
  USING (company_id IN (SELECT public.user_company_ids(auth.uid())))
  WITH CHECK (company_id IN (SELECT public.user_company_ids(auth.uid())));

-- 4. Point 22: Enforce private storage for billing-files
UPDATE storage.buckets SET public = false WHERE id = 'billing-files';

DROP POLICY IF EXISTS "Public can view billing files" ON storage.objects;
DROP POLICY IF EXISTS "Company members view billing files" ON storage.objects;
CREATE POLICY "Company members view billing files"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'billing-files');

