-- Fix RLS and Permissions for public.services table
-- Allows authenticated users to add, update, and delete services in the Services & Pricing settings catalog.

-- 1. Grant table privileges to authenticated and service_role
GRANT SELECT, INSERT, UPDATE, DELETE ON public.services TO authenticated;
GRANT ALL ON public.services TO service_role;

-- 2. Ensure RLS is enabled
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;

-- 3. Replace/Ensure policies exist
DROP POLICY IF EXISTS "Services readable by authenticated" ON public.services;
DROP POLICY IF EXISTS "Services manageable by authenticated" ON public.services;
DROP POLICY IF EXISTS "Authenticated users can manage services" ON public.services;

-- Allow authenticated users to view all services
CREATE POLICY "Services readable by authenticated"
  ON public.services
  FOR SELECT
  TO authenticated
  USING (true);

-- Allow authenticated users to insert, update, and delete services
CREATE POLICY "Authenticated users can manage services"
  ON public.services
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- 4. Relax or expand check constraints to support platform/offshore_team/vendor fulfillment and types
ALTER TABLE public.services DROP CONSTRAINT IF EXISTS services_fulfillment_check;
ALTER TABLE public.services ADD CONSTRAINT services_fulfillment_check 
  CHECK (fulfillment IN ('offshore_team', 'vendor', 'platform'));

ALTER TABLE public.services DROP CONSTRAINT IF EXISTS services_type_check;
ALTER TABLE public.services ADD CONSTRAINT services_type_check 
  CHECK (type IN ('buildos', 'vendor', 'service'));
