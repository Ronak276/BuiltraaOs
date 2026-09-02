
-- Fix 1: company_members insert policy — require invited_by = auth.uid()
DROP POLICY IF EXISTS "Company owners can invite members" ON public.company_members;
CREATE POLICY "Company owners can invite members"
ON public.company_members
FOR INSERT
TO authenticated
WITH CHECK (
  company_id IN (SELECT companies.id FROM public.companies WHERE companies.owner_id = auth.uid())
  AND (invited_by IS NULL OR invited_by = auth.uid())
);

-- Fix 2: drop redundant public-role policy on deal_checklist_items
DROP POLICY IF EXISTS "Owners manage their checklist items" ON public.deal_checklist_items;
