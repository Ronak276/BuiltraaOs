DROP POLICY IF EXISTS "Users manage own schedules" ON public.schedules;
CREATE POLICY "Users manage own schedules" ON public.schedules
  FOR ALL TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "Users manage own schedule tasks" ON public.schedule_tasks;
CREATE POLICY "Users manage own schedule tasks" ON public.schedule_tasks
  FOR ALL TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "Users manage own defaults" ON public.platform_defaults;
CREATE POLICY "Users manage own defaults" ON public.platform_defaults
  FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Owner manages deal checklist" ON public.deal_checklist_items;
DROP POLICY IF EXISTS "Owners manage deal checklist" ON public.deal_checklist_items;
CREATE POLICY "Owners manage deal checklist" ON public.deal_checklist_items
  FOR ALL TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "Users view own profile" ON public.profiles;
CREATE POLICY "Users view own profile" ON public.profiles
  FOR SELECT TO authenticated USING (auth.uid() = id);

DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users insert own profile" ON public.profiles;
CREATE POLICY "Users insert own profile" ON public.profiles
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);