-- Fix RLS policies on deal_checklist_items to allow authenticated users to manage tasks on deals

GRANT SELECT, INSERT, UPDATE, DELETE ON public.deal_checklist_items TO authenticated;
GRANT ALL ON public.deal_checklist_items TO service_role;

ALTER TABLE public.deal_checklist_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners manage their checklist items" ON public.deal_checklist_items;
DROP POLICY IF EXISTS "Owner manages deal checklist" ON public.deal_checklist_items;
DROP POLICY IF EXISTS "Owners manage deal checklist" ON public.deal_checklist_items;
DROP POLICY IF EXISTS "Users manage deal checklist" ON public.deal_checklist_items;
DROP POLICY IF EXISTS "Authenticated users manage deal checklist" ON public.deal_checklist_items;

CREATE POLICY "Authenticated users manage deal checklist"
  ON public.deal_checklist_items
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);
