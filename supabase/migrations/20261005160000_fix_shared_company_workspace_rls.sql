-- Migration: 20261005160000_fix_shared_company_workspace_rls.sql
-- Enables shared workspace access across all active company members and company owner.
-- Extends workspace_user_ids() to core business tables: deals, projects, estimates, schedules, tasks.

-- 1. Ensure helper function for workspace users exists and covers both owner and active members
CREATE OR REPLACE FUNCTION public.workspace_user_ids(_user_id uuid)
RETURNS SETOF uuid
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT _user_id
  UNION
  SELECT cm.user_id 
  FROM public.company_members cm
  WHERE cm.company_id IN (
    SELECT id FROM public.companies WHERE owner_id = _user_id
    UNION
    SELECT company_id FROM public.company_members WHERE user_id = _user_id AND status = 'active'
  )
  AND cm.status = 'active'
  AND cm.user_id IS NOT NULL
  UNION
  SELECT c.owner_id
  FROM public.companies c
  WHERE c.id IN (
    SELECT company_id FROM public.company_members WHERE user_id = _user_id AND status = 'active'
  );
$$;

GRANT EXECUTE ON FUNCTION public.workspace_user_ids(uuid) TO authenticated, service_role;

-- Backward compatibility alias
CREATE OR REPLACE FUNCTION public.company_user_ids(_user_id uuid)
RETURNS SETOF uuid
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT * FROM public.workspace_user_ids(_user_id);
$$;
GRANT EXECUTE ON FUNCTION public.company_user_ids(uuid) TO authenticated, service_role;

-- 2. DEALS: Shared company workspace policy
ALTER TABLE public.deals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own deals" ON public.deals;
DROP POLICY IF EXISTS "Owners manage deals" ON public.deals;
DROP POLICY IF EXISTS "Company users manage deals" ON public.deals;
DROP POLICY IF EXISTS "Workspace manages deals" ON public.deals;

CREATE POLICY "Workspace manages deals"
  ON public.deals
  FOR ALL
  TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

-- 3. PROJECTS: Shared company workspace policy
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own projects" ON public.projects;
DROP POLICY IF EXISTS "Owners manage projects" ON public.projects;
DROP POLICY IF EXISTS "Company users manage projects" ON public.projects;
DROP POLICY IF EXISTS "Workspace manages projects" ON public.projects;

CREATE POLICY "Workspace manages projects"
  ON public.projects
  FOR ALL
  TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

-- 4. ESTIMATES: Shared company workspace policy
ALTER TABLE public.estimates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own estimates" ON public.estimates;
DROP POLICY IF EXISTS "Owners manage estimates" ON public.estimates;
DROP POLICY IF EXISTS "Company users manage estimates" ON public.estimates;
DROP POLICY IF EXISTS "Workspace manages estimates" ON public.estimates;

CREATE POLICY "Workspace manages estimates"
  ON public.estimates
  FOR ALL
  TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

-- 5. ESTIMATE ITEMS: Shared company workspace policy
ALTER TABLE public.estimate_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own estimate items" ON public.estimate_items;
DROP POLICY IF EXISTS "Company users manage estimate items" ON public.estimate_items;
DROP POLICY IF EXISTS "Workspace manages estimate items" ON public.estimate_items;

CREATE POLICY "Workspace manages estimate items"
  ON public.estimate_items
  FOR ALL
  TO authenticated
  USING (
    estimate_id IN (
      SELECT id FROM public.estimates 
      WHERE owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid()))
    )
  )
  WITH CHECK (
    estimate_id IN (
      SELECT id FROM public.estimates 
      WHERE owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid()))
    )
  );

-- 6. SCHEDULES: Shared company workspace policy
ALTER TABLE public.schedules ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own schedules" ON public.schedules;
DROP POLICY IF EXISTS "Owners manage schedules" ON public.schedules;
DROP POLICY IF EXISTS "Company users manage schedules" ON public.schedules;
DROP POLICY IF EXISTS "Workspace manages schedules" ON public.schedules;

CREATE POLICY "Workspace manages schedules"
  ON public.schedules
  FOR ALL
  TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

-- 7. SCHEDULE TASKS: Shared company workspace policy
ALTER TABLE public.schedule_tasks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own schedule tasks" ON public.schedule_tasks;
DROP POLICY IF EXISTS "Company users manage schedule tasks" ON public.schedule_tasks;
DROP POLICY IF EXISTS "Workspace manages schedule tasks" ON public.schedule_tasks;

CREATE POLICY "Workspace manages schedule tasks"
  ON public.schedule_tasks
  FOR ALL
  TO authenticated
  USING (
    schedule_id IN (
      SELECT id FROM public.schedules 
      WHERE owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid()))
    )
  )
  WITH CHECK (
    schedule_id IN (
      SELECT id FROM public.schedules 
      WHERE owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid()))
    )
  );

-- 8. TASKS: Shared company workspace policy
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own tasks" ON public.tasks;
DROP POLICY IF EXISTS "Company users manage tasks" ON public.tasks;
DROP POLICY IF EXISTS "Workspace manages tasks" ON public.tasks;

CREATE POLICY "Workspace manages tasks"
  ON public.tasks
  FOR ALL
  TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

-- 9. DEAL CHECKLIST ITEMS: Shared company workspace policy
ALTER TABLE public.deal_checklist_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Authenticated users manage deal checklist" ON public.deal_checklist_items;
DROP POLICY IF EXISTS "Company users manage deal checklist" ON public.deal_checklist_items;
DROP POLICY IF EXISTS "Workspace manages deal checklist" ON public.deal_checklist_items;

CREATE POLICY "Workspace manages deal checklist"
  ON public.deal_checklist_items
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- 10. DAILY LOGS: Shared company workspace policy
ALTER TABLE public.daily_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage their own daily logs" ON public.daily_logs;
DROP POLICY IF EXISTS "Workspace manages daily logs" ON public.daily_logs;

CREATE POLICY "Workspace manages daily logs"
  ON public.daily_logs
  FOR ALL
  TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

-- 11. DAILY LOG ENTRIES: Shared company workspace policy
ALTER TABLE public.daily_log_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage log entries" ON public.daily_log_entries;
DROP POLICY IF EXISTS "Workspace manages log entries" ON public.daily_log_entries;

CREATE POLICY "Workspace manages log entries"
  ON public.daily_log_entries
  FOR ALL
  TO authenticated
  USING (
    log_id IN (
      SELECT id FROM public.daily_logs 
      WHERE owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid()))
    )
  )
  WITH CHECK (
    log_id IN (
      SELECT id FROM public.daily_logs 
      WHERE owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid()))
    )
  );

-- 12. ORDERS: Shared company workspace policy
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owners manage own orders" ON public.orders;
DROP POLICY IF EXISTS "Workspace manages orders" ON public.orders;

CREATE POLICY "Workspace manages orders"
  ON public.orders
  FOR ALL
  TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
