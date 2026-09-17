-- =====================================================================
-- BUILDBUDDY - FIX COMPANY PROFILE, PERMISSIONS & MISSING COLUMNS
-- Run this SQL in your Supabase Dashboard -> SQL Editor (Project: vagmlwffogmiggmzfwka)
-- =====================================================================

-- 1. Fix RLS function permissions & RLS policies on companies
GRANT EXECUTE ON FUNCTION public.user_company_ids(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.user_company_ids(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.user_company_ids(uuid) TO anon;

-- Update RLS policies to be direct and resilient
DROP POLICY IF EXISTS "Users can view companies they belong to" ON public.companies;
DROP POLICY IF EXISTS "Users view their company" ON public.companies;
CREATE POLICY "Users view their company"
  ON public.companies FOR SELECT TO authenticated
  USING (
    owner_id = auth.uid() OR id IN (
      SELECT company_id FROM public.company_members WHERE user_id = auth.uid() AND status = 'active'
    )
  );

DROP POLICY IF EXISTS "Owners can update their company" ON public.companies;
DROP POLICY IF EXISTS "Users update their company" ON public.companies;
CREATE POLICY "Users update their company"
  ON public.companies FOR UPDATE TO authenticated
  USING (
    owner_id = auth.uid() OR id IN (
      SELECT company_id FROM public.company_members WHERE user_id = auth.uid() AND role IN ('super_admin', 'admin')
    )
  )
  WITH CHECK (
    owner_id = auth.uid() OR id IN (
      SELECT company_id FROM public.company_members WHERE user_id = auth.uid() AND role IN ('super_admin', 'admin')
    )
  );

DROP POLICY IF EXISTS "Users can create their own company" ON public.companies;
CREATE POLICY "Users can create their own company"
  ON public.companies FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

-- 2. Ensure company_members table has required columns and safe policies
ALTER TABLE public.company_members
  ADD COLUMN IF NOT EXISTS permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'member',
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';

DROP POLICY IF EXISTS "Members can view their company roster" ON public.company_members;
CREATE POLICY "Members can view their company roster"
  ON public.company_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR company_id IN (
    SELECT id FROM public.companies WHERE owner_id = auth.uid()
  ));

-- 2. Add all missing columns on public.companies
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS legal_name text,
  ADD COLUMN IF NOT EXISTS dba_name text,
  ADD COLUMN IF NOT EXISTS entity_type text,
  ADD COLUMN IF NOT EXISTS tax_id text,
  ADD COLUMN IF NOT EXISTS documents_logo_url text,
  ADD COLUMN IF NOT EXISTS address_line2 text,
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS state text,
  ADD COLUMN IF NOT EXISTS postal_code text,
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS license_state text,
  ADD COLUMN IF NOT EXISTS license_expires_on date,
  ADD COLUMN IF NOT EXISTS bid_limit numeric,
  ADD COLUMN IF NOT EXISTS year_founded integer,
  ADD COLUMN IF NOT EXISTS trade_focus text,
  ADD COLUMN IF NOT EXISTS work_days jsonb NOT NULL DEFAULT '["monday","tuesday","wednesday","thursday","friday"]'::jsonb;

-- 3. Ensure storage bucket for company-assets exists and is accessible
INSERT INTO storage.buckets (id, name, public)
VALUES ('company-assets', 'company-assets', true)
ON CONFLICT (id) DO UPDATE SET public = true;

-- 4. Storage policies for company-assets
DROP POLICY IF EXISTS "Authenticated users can upload company assets" ON storage.objects;
CREATE POLICY "Authenticated users can upload company assets"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'company-assets');

DROP POLICY IF EXISTS "Authenticated users can update company assets" ON storage.objects;
CREATE POLICY "Authenticated users can update company assets"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'company-assets');

DROP POLICY IF EXISTS "Authenticated users can delete company assets" ON storage.objects;
CREATE POLICY "Authenticated users can delete company assets"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'company-assets');

DROP POLICY IF EXISTS "Public can view company assets" ON storage.objects;
CREATE POLICY "Public can view company assets"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'company-assets');
