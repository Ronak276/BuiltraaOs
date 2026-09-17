-- Fix RLS and Permissions for public.vendors table
-- Allows authenticated users to add, update, and delete vendors in the Vendors settings directory.

-- 1. Grant table privileges to authenticated and service_role
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vendors TO authenticated;
GRANT ALL ON public.vendors TO service_role;

-- 2. Ensure RLS is enabled
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;

-- 3. Replace/Ensure policies exist
DROP POLICY IF EXISTS "Vendors readable by authenticated" ON public.vendors;
DROP POLICY IF EXISTS "Vendors manageable by authenticated" ON public.vendors;
DROP POLICY IF EXISTS "Authenticated users can manage vendors" ON public.vendors;

-- Allow authenticated users to view all vendors
CREATE POLICY "Vendors readable by authenticated"
  ON public.vendors
  FOR SELECT
  TO authenticated
  USING (true);

-- Allow authenticated users to insert, update, and delete vendors
CREATE POLICY "Authenticated users can manage vendors"
  ON public.vendors
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- 4. Relax or expand category check constraint
ALTER TABLE public.vendors DROP CONSTRAINT IF EXISTS vendors_category_check;
ALTER TABLE public.vendors ADD CONSTRAINT vendors_category_check 
  CHECK (category IN ('survey', 'surveyor', 'geotech', 'environmental', 'general'));
