-- =====================================================================
-- BUILDBUDDY - COMPLETE SAFE MIGRATIONS & SCHEMA SETUP
-- Run this in Supabase Dashboard -> SQL Editor (Project: vagmlwffogmiggmzfwka)
-- All statements use IF NOT EXISTS / DROP IF EXISTS to avoid duplicate errors.
-- =====================================================================

-- Helper Trigger Function
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------
-- 0. COMPANIES & COMPANY MEMBERS (Fixes 403 Forbidden & 400 Bad Request)
-- ---------------------------------------------------------------------
ALTER TABLE public.company_members
  ADD COLUMN IF NOT EXISTS permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'member',
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';

DROP POLICY IF EXISTS "Users can view companies they belong to" ON public.companies;
DROP POLICY IF EXISTS "Users view their company" ON public.companies;
CREATE POLICY "Users view their company"
  ON public.companies FOR SELECT TO authenticated
  USING (owner_id = auth.uid() OR id IN (
    SELECT company_id FROM public.company_members WHERE user_id = auth.uid()
  ));

DROP POLICY IF EXISTS "Members can view their company roster" ON public.company_members;
CREATE POLICY "Members can view their company roster"
  ON public.company_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR company_id IN (
    SELECT id FROM public.companies WHERE owner_id = auth.uid()
  ));

-- ---------------------------------------------------------------------
-- 1. DEAL CHECKLIST ITEMS & TASKS COLUMNS
-- ---------------------------------------------------------------------
ALTER TABLE public.deal_checklist_items
  ADD COLUMN IF NOT EXISTS assignee text,
  ADD COLUMN IF NOT EXISTS due_date date;

ALTER TABLE public.schedule_tasks
  ADD COLUMN IF NOT EXISTS assignee text,
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS cost_code text,
  ADD COLUMN IF NOT EXISTS category_id uuid,
  ADD COLUMN IF NOT EXISTS baseline_start date,
  ADD COLUMN IF NOT EXISTS baseline_end date,
  ADD COLUMN IF NOT EXISTS actual_start date,
  ADD COLUMN IF NOT EXISTS actual_end date,
  ADD COLUMN IF NOT EXISTS start_confirmed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS end_confirmed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS repeat_rule text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS checklist jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS percent_complete integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS assignee_kind text NOT NULL DEFAULT 'unassigned',
  ADD COLUMN IF NOT EXISTS assignee_member_id uuid;

-- ---------------------------------------------------------------------
-- 2. DEAL DOCUMENTS
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.deal_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id uuid NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES public.deal_documents(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'file' CHECK (kind IN ('folder','file')),
  name text NOT NULL,
  storage_path text,
  mime_type text,
  size_bytes bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS deal_documents_deal_parent_idx ON public.deal_documents (deal_id, parent_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.deal_documents TO authenticated;
GRANT ALL ON public.deal_documents TO service_role;
ALTER TABLE public.deal_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners manage their deal documents" ON public.deal_documents;
CREATE POLICY "Owners manage their deal documents"
ON public.deal_documents FOR ALL TO authenticated
USING (owner_id = auth.uid())
WITH CHECK (owner_id = auth.uid());

DROP TRIGGER IF EXISTS deal_documents_touch_updated_at ON public.deal_documents;
CREATE TRIGGER deal_documents_touch_updated_at
BEFORE UPDATE ON public.deal_documents
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 3. USER COMPANY IDS HELPER FUNCTION
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.user_company_ids(_user_id uuid)
RETURNS SETOF uuid
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT id FROM public.companies
   WHERE owner_id = _user_id AND _user_id = auth.uid()
  UNION
  SELECT company_id FROM public.company_members
   WHERE user_id = _user_id AND status = 'active' AND _user_id = auth.uid()
$$;

GRANT EXECUTE ON FUNCTION public.user_company_ids(uuid) TO authenticated, service_role;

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
  UNION
  SELECT c.owner_id
  FROM public.companies c
  WHERE c.id IN (
    SELECT company_id FROM public.company_members WHERE user_id = _user_id AND status = 'active'
  );
$$;

GRANT EXECUTE ON FUNCTION public.workspace_user_ids(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 4. COMPANY VENDORS
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.company_vendors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  company_id uuid REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  category text,
  contact_name text,
  email text,
  phone text,
  address text,
  city text,
  state text,
  website text,
  license_number text,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_vendors TO authenticated;
GRANT ALL ON public.company_vendors TO service_role;
ALTER TABLE public.company_vendors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members can view company vendors" ON public.company_vendors;
CREATE POLICY "Members can view company vendors"
  ON public.company_vendors FOR SELECT TO authenticated
  USING (owner_id = auth.uid() OR (company_id IS NOT NULL AND company_id IN (SELECT public.user_company_ids(auth.uid()))));

DROP POLICY IF EXISTS "Members can add company vendors" ON public.company_vendors;
CREATE POLICY "Members can add company vendors"
  ON public.company_vendors FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid() AND (company_id IS NULL OR company_id IN (SELECT public.user_company_ids(auth.uid()))));

DROP POLICY IF EXISTS "Members can update company vendors" ON public.company_vendors;
CREATE POLICY "Members can update company vendors"
  ON public.company_vendors FOR UPDATE TO authenticated
  USING (owner_id = auth.uid() OR (company_id IS NOT NULL AND company_id IN (SELECT public.user_company_ids(auth.uid()))))
  WITH CHECK (owner_id = auth.uid() OR (company_id IS NOT NULL AND company_id IN (SELECT public.user_company_ids(auth.uid()))));

DROP POLICY IF EXISTS "Members can delete company vendors" ON public.company_vendors;
CREATE POLICY "Members can delete company vendors"
  ON public.company_vendors FOR DELETE TO authenticated
  USING (owner_id = auth.uid() OR (company_id IS NOT NULL AND company_id IN (SELECT public.user_company_ids(auth.uid()))));

DROP TRIGGER IF EXISTS company_vendors_touch ON public.company_vendors;
CREATE TRIGGER company_vendors_touch
  BEFORE UPDATE ON public.company_vendors
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX IF NOT EXISTS company_vendors_company_idx ON public.company_vendors (company_id);
CREATE INDEX IF NOT EXISTS company_vendors_owner_idx ON public.company_vendors (owner_id);

ALTER TABLE public.estimate_items
  ADD COLUMN IF NOT EXISTS vendor_id uuid REFERENCES public.company_vendors(id) ON DELETE SET NULL;

ALTER TABLE public.schedule_tasks
  ADD COLUMN IF NOT EXISTS vendor_id uuid REFERENCES public.company_vendors(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------
-- 5. DEAL PIPELINE STAGES
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.deal_pipeline_stages (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  owner_id uuid NOT NULL,
  company_id uuid REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.deal_pipeline_stages TO authenticated;
GRANT ALL ON public.deal_pipeline_stages TO service_role;
ALTER TABLE public.deal_pipeline_stages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Company members manage their pipeline stages" ON public.deal_pipeline_stages;
CREATE POLICY "Company members manage their pipeline stages"
  ON public.deal_pipeline_stages FOR ALL
  TO authenticated
  USING (
    owner_id = auth.uid()
    OR (company_id IS NOT NULL AND company_id IN (SELECT public.user_company_ids(auth.uid())))
  )
  WITH CHECK (
    owner_id = auth.uid()
    OR (company_id IS NOT NULL AND company_id IN (SELECT public.user_company_ids(auth.uid())))
  );

DROP TRIGGER IF EXISTS deal_pipeline_stages_touch ON public.deal_pipeline_stages;
CREATE TRIGGER deal_pipeline_stages_touch
  BEFORE UPDATE ON public.deal_pipeline_stages
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX IF NOT EXISTS deal_pipeline_stages_company_idx ON public.deal_pipeline_stages (company_id, position);
CREATE INDEX IF NOT EXISTS deal_pipeline_stages_owner_idx ON public.deal_pipeline_stages (owner_id, position);

-- ---------------------------------------------------------------------
-- 6. FOREMAN BRIEFINGS
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.foreman_briefings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  briefing_date date NOT NULL DEFAULT (now() AT TIME ZONE 'America/New_York')::date,
  status text NOT NULL DEFAULT 'pending',
  summary text,
  greeting text,
  alerts jsonb NOT NULL DEFAULT '[]'::jsonb,
  actions jsonb NOT NULL DEFAULT '[]'::jsonb,
  stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  model text,
  error text,
  generated_by text NOT NULL DEFAULT 'cron',
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (owner_id, briefing_date)
);

CREATE INDEX IF NOT EXISTS foreman_briefings_owner_date_idx ON public.foreman_briefings (owner_id, briefing_date DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.foreman_briefings TO authenticated;
GRANT ALL ON public.foreman_briefings TO service_role;
ALTER TABLE public.foreman_briefings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners manage their own briefings" ON public.foreman_briefings;
CREATE POLICY "Owners manage their own briefings"
  ON public.foreman_briefings FOR ALL
  TO authenticated
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

CREATE TABLE IF NOT EXISTS public.foreman_briefing_runs (
  lock_key text PRIMARY KEY,
  locked_until timestamptz,
  last_run_at timestamptz,
  last_status text,
  paused_reason text,
  paused_at timestamptz,
  accounts_processed integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  cron_token text NOT NULL DEFAULT encode(gen_random_bytes(32), 'hex')
);

GRANT ALL ON public.foreman_briefing_runs TO service_role;
ALTER TABLE public.foreman_briefing_runs ENABLE ROW LEVEL SECURITY;
INSERT INTO public.foreman_briefing_runs (lock_key) VALUES ('daily') ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------
-- 7. DAILY LOGS & FILES
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.daily_logs (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  owner_id uuid NOT NULL,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  deal_id uuid REFERENCES public.deals(id) ON DELETE SET NULL,
  log_date date NOT NULL DEFAULT CURRENT_DATE,
  author_name text,
  notes text NOT NULL DEFAULT '',
  structured jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'posted',
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.daily_logs TO authenticated;
GRANT ALL ON public.daily_logs TO service_role;
ALTER TABLE public.daily_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage their own daily logs" ON public.daily_logs;
CREATE POLICY "Users manage their own daily logs"
  ON public.daily_logs FOR ALL
  TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

DROP TRIGGER IF EXISTS daily_logs_touch_updated_at ON public.daily_logs;
CREATE TRIGGER daily_logs_touch_updated_at
  BEFORE UPDATE ON public.daily_logs
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX IF NOT EXISTS daily_logs_owner_date_idx ON public.daily_logs (owner_id, log_date DESC);
CREATE INDEX IF NOT EXISTS daily_logs_project_idx ON public.daily_logs (project_id);
CREATE INDEX IF NOT EXISTS daily_logs_deal_idx ON public.daily_logs (deal_id);

CREATE TABLE IF NOT EXISTS public.daily_log_files (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  log_id uuid NOT NULL REFERENCES public.daily_logs(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL,
  storage_path text NOT NULL,
  file_name text NOT NULL,
  mime_type text,
  size_bytes bigint,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.daily_log_files TO authenticated;
GRANT ALL ON public.daily_log_files TO service_role;
ALTER TABLE public.daily_log_files ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage their own daily log files" ON public.daily_log_files;
CREATE POLICY "Users manage their own daily log files"
  ON public.daily_log_files FOR ALL
  TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

CREATE INDEX IF NOT EXISTS daily_log_files_log_idx ON public.daily_log_files (log_id);

-- ---------------------------------------------------------------------
-- 8. ESTIMATE ITEM BILLS
-- ---------------------------------------------------------------------
ALTER TABLE public.estimate_items
  ADD COLUMN IF NOT EXISTS actual_cost numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cost_to_complete numeric,
  ADD COLUMN IF NOT EXISTS is_complete boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.estimate_item_bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  estimate_id uuid NOT NULL REFERENCES public.estimates(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.estimate_items(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  vendor_id uuid REFERENCES public.company_vendors(id) ON DELETE SET NULL,
  vendor_name text,
  reference text,
  amount numeric NOT NULL DEFAULT 0,
  bill_date date NOT NULL DEFAULT current_date,
  status text NOT NULL DEFAULT 'unpaid',
  notes text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.estimate_item_bills TO authenticated;
GRANT ALL ON public.estimate_item_bills TO service_role;
ALTER TABLE public.estimate_item_bills ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners manage their estimate bills" ON public.estimate_item_bills;
CREATE POLICY "Owners manage their estimate bills"
  ON public.estimate_item_bills FOR ALL
  TO authenticated
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

CREATE INDEX IF NOT EXISTS estimate_item_bills_item_id_idx ON public.estimate_item_bills(item_id);
CREATE INDEX IF NOT EXISTS estimate_item_bills_estimate_id_idx ON public.estimate_item_bills(estimate_id);

DROP TRIGGER IF EXISTS estimate_item_bills_touch ON public.estimate_item_bills;
CREATE TRIGGER estimate_item_bills_touch
  BEFORE UPDATE ON public.estimate_item_bills
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 9. DEALS LIFECYCLE & ACQUISITIONS
-- ---------------------------------------------------------------------
ALTER TABLE public.deals
  ADD COLUMN IF NOT EXISTS lifecycle text NOT NULL DEFAULT 'pipeline';

ALTER TABLE public.deal_acquisition
  ADD COLUMN IF NOT EXISTS settlement_storage_path text,
  ADD COLUMN IF NOT EXISTS settlement_file_name text,
  ADD COLUMN IF NOT EXISTS settlement_doc_type text,
  ADD COLUMN IF NOT EXISTS settlement_extraction jsonb,
  ADD COLUMN IF NOT EXISTS settlement_allocations jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS settlement_extracted_at timestamptz;

-- ---------------------------------------------------------------------
-- 10. SCHEDULE CATEGORIES, LINKS, TEMPLATES
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.schedule_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  schedule_id uuid REFERENCES public.schedules(id) ON DELETE CASCADE,
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  name text NOT NULL,
  color text NOT NULL DEFAULT 'sky',
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.schedule_categories TO authenticated;
GRANT ALL ON public.schedule_categories TO service_role;
ALTER TABLE public.schedule_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "own schedule_categories" ON public.schedule_categories;
CREATE POLICY "own schedule_categories" ON public.schedule_categories
  FOR ALL TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE TABLE IF NOT EXISTS public.schedule_task_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  schedule_id uuid NOT NULL REFERENCES public.schedules(id) ON DELETE CASCADE,
  predecessor_id uuid NOT NULL REFERENCES public.schedule_tasks(id) ON DELETE CASCADE,
  successor_id uuid NOT NULL REFERENCES public.schedule_tasks(id) ON DELETE CASCADE,
  link_type text NOT NULL DEFAULT 'finish_to_start',
  lag_days integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (predecessor_id, successor_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.schedule_task_links TO authenticated;
GRANT ALL ON public.schedule_task_links TO service_role;
ALTER TABLE public.schedule_task_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "own schedule_task_links" ON public.schedule_task_links;
CREATE POLICY "own schedule_task_links" ON public.schedule_task_links
  FOR ALL TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE TABLE IF NOT EXISTS public.schedule_task_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  task_id uuid NOT NULL REFERENCES public.schedule_tasks(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  file_name text NOT NULL,
  mime_type text,
  size_bytes bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.schedule_task_files TO authenticated;
GRANT ALL ON public.schedule_task_files TO service_role;
ALTER TABLE public.schedule_task_files ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "own schedule_task_files" ON public.schedule_task_files;
CREATE POLICY "own schedule_task_files" ON public.schedule_task_files
  FOR ALL TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE TABLE IF NOT EXISTS public.schedule_task_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  task_id uuid NOT NULL REFERENCES public.schedule_tasks(id) ON DELETE CASCADE,
  author_id uuid NOT NULL,
  author_name text,
  body text NOT NULL,
  mentioned_email text,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.schedule_task_comments TO authenticated;
GRANT ALL ON public.schedule_task_comments TO service_role;
ALTER TABLE public.schedule_task_comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "own schedule_task_comments" ON public.schedule_task_comments;
CREATE POLICY "own schedule_task_comments" ON public.schedule_task_comments
  FOR ALL TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE TABLE IF NOT EXISTS public.schedule_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid,
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  name text NOT NULL,
  description text,
  is_builtin boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.schedule_templates TO authenticated;
GRANT ALL ON public.schedule_templates TO service_role;
ALTER TABLE public.schedule_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "read own or builtin schedule_templates" ON public.schedule_templates;
CREATE POLICY "read own or builtin schedule_templates" ON public.schedule_templates
  FOR SELECT TO authenticated USING (auth.uid() = owner_id OR is_builtin);

DROP POLICY IF EXISTS "write own schedule_templates" ON public.schedule_templates;
CREATE POLICY "write own schedule_templates" ON public.schedule_templates
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "update own schedule_templates" ON public.schedule_templates;
CREATE POLICY "update own schedule_templates" ON public.schedule_templates
  FOR UPDATE TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "delete own schedule_templates" ON public.schedule_templates;
CREATE POLICY "delete own schedule_templates" ON public.schedule_templates
  FOR DELETE TO authenticated USING (auth.uid() = owner_id);

CREATE TABLE IF NOT EXISTS public.schedule_template_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES public.schedule_templates(id) ON DELETE CASCADE,
  owner_id uuid,
  category_name text NOT NULL DEFAULT 'General',
  name text NOT NULL,
  description text,
  task_type text NOT NULL DEFAULT 'build',
  cost_code text,
  offset_days integer NOT NULL DEFAULT 0,
  duration_days integer NOT NULL DEFAULT 1,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.schedule_template_tasks TO authenticated;
GRANT ALL ON public.schedule_template_tasks TO service_role;
ALTER TABLE public.schedule_template_tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "read own or builtin schedule_template_tasks" ON public.schedule_template_tasks;
CREATE POLICY "read own or builtin schedule_template_tasks" ON public.schedule_template_tasks
  FOR SELECT TO authenticated USING (
    auth.uid() = owner_id OR EXISTS (
      SELECT 1 FROM public.schedule_templates t WHERE t.id = template_id AND t.is_builtin
    )
  );

DROP POLICY IF EXISTS "write own schedule_template_tasks" ON public.schedule_template_tasks;
CREATE POLICY "write own schedule_template_tasks" ON public.schedule_template_tasks
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "update own schedule_template_tasks" ON public.schedule_template_tasks;
CREATE POLICY "update own schedule_template_tasks" ON public.schedule_template_tasks
  FOR UPDATE TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "delete own schedule_template_tasks" ON public.schedule_template_tasks;
CREATE POLICY "delete own schedule_template_tasks" ON public.schedule_template_tasks
  FOR DELETE TO authenticated USING (auth.uid() = owner_id);

-- ---------------------------------------------------------------------
-- 11. APP SETTINGS & DEAL ACTIVITIES
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.app_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  value text,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Authenticated users can read app_settings" ON public.app_settings;
CREATE POLICY "Authenticated users can read app_settings" ON public.app_settings FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Authenticated users can manage app_settings" ON public.app_settings;
CREATE POLICY "Authenticated users can manage app_settings" ON public.app_settings FOR ALL TO authenticated USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.app_settings TO authenticated;
GRANT ALL ON public.app_settings TO service_role;

CREATE TABLE IF NOT EXISTS public.deal_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id UUID NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
  actor TEXT NOT NULL DEFAULT 'Foreman AI',
  activity_type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  file_name TEXT,
  file_url TEXT,
  storage_path TEXT,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.deal_activities TO authenticated;
GRANT ALL ON public.deal_activities TO service_role;
ALTER TABLE public.deal_activities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners manage their deal activities" ON public.deal_activities;
CREATE POLICY "Owners manage their deal activities"
  ON public.deal_activities FOR ALL
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.deals d WHERE d.id = deal_activities.deal_id AND d.owner_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.deals d WHERE d.id = deal_activities.deal_id AND d.owner_id = auth.uid()));

-- ---------------------------------------------------------------------
-- 12. SEED INITIAL VENDORS (Populates the empty Vendors tab!)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vendors (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name text NOT NULL,
  category text NOT NULL CHECK (category IN ('survey','geotech','environmental')),
  service_area text,
  city text,
  state text,
  rating numeric,
  blurb text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.vendors TO authenticated;
GRANT ALL ON public.vendors TO service_role;
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Vendors readable by authenticated" ON public.vendors;
CREATE POLICY "Vendors readable by authenticated" ON public.vendors FOR SELECT TO authenticated USING (true);

INSERT INTO public.vendors (name, category, service_area, city, state, is_active)
VALUES
  ('Coastline Environmental', 'environmental', 'LA + Orange County', 'Irvine', 'CA', true),
  ('Sentinel Environmental', 'environmental', 'LA County', 'Los Angeles', 'CA', true),
  ('Foothill Geotechnical', 'geotech', 'LA + San Gabriel Valley', 'Glendale', 'CA', true),
  ('SoCal Soils Engineering', 'geotech', 'Greater Los Angeles', 'Long Beach', 'CA', true),
  ('Arroyo Land Surveying', 'survey', 'Greater Los Angeles', 'Pasadena', 'CA', true),
  ('Pacific Coast Surveyors', 'survey', 'LA + South Bay', 'Torrance', 'CA', true),
  ('Westside Survey Co.', 'survey', 'West LA + Santa Monica', 'Santa Monica', 'CA', true)
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------
-- 13. SETTINGS MODULE TABLES
-- ---------------------------------------------------------------------
ALTER TABLE public.companies 
  ADD COLUMN IF NOT EXISTS work_days jsonb NOT NULL DEFAULT '["monday","tuesday","wednesday","thursday","friday"]'::jsonb;

CREATE TABLE IF NOT EXISTS public.account_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  plan_id text NOT NULL DEFAULT 'pro',
  billing_cycle text NOT NULL DEFAULT 'monthly',
  status text NOT NULL DEFAULT 'active',
  seats integer NOT NULL DEFAULT 1,
  started_at timestamptz NOT NULL DEFAULT now(),
  current_period_start date NOT NULL DEFAULT CURRENT_DATE,
  current_period_end date NOT NULL DEFAULT (CURRENT_DATE + 30),
  canceled_at timestamptz,
  trial_ends_at timestamptz,
  stripe_customer_id text,
  stripe_subscription_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.account_subscriptions TO authenticated;
GRANT ALL ON public.account_subscriptions TO service_role;
ALTER TABLE public.account_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their subscriptions" ON public.account_subscriptions;
CREATE POLICY "Users can view their subscriptions" ON public.account_subscriptions FOR SELECT TO authenticated USING (owner_id = auth.uid());

DROP POLICY IF EXISTS "Users can update their subscriptions" ON public.account_subscriptions;
CREATE POLICY "Users can update their subscriptions" ON public.account_subscriptions FOR UPDATE TO authenticated USING (owner_id = auth.uid());

DROP POLICY IF EXISTS "Users can insert their subscriptions" ON public.account_subscriptions;
CREATE POLICY "Users can insert their subscriptions" ON public.account_subscriptions FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid());

CREATE TABLE IF NOT EXISTS public.company_compliance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  type text NOT NULL,
  name text NOT NULL,
  license_number text,
  issuer text,
  policy_number text,
  coverage_amount numeric,
  valid_from date,
  expires_at date,
  document_url text,
  status text NOT NULL DEFAULT 'active',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_compliance TO authenticated;
GRANT ALL ON public.company_compliance TO service_role;
ALTER TABLE public.company_compliance ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Company members can view compliance" ON public.company_compliance;
CREATE POLICY "Company members can view compliance" ON public.company_compliance FOR SELECT TO authenticated
  USING (company_id IN (SELECT public.user_company_ids(auth.uid())));

DROP POLICY IF EXISTS "Company members can manage compliance" ON public.company_compliance;
CREATE POLICY "Company members can manage compliance" ON public.company_compliance FOR ALL TO authenticated
  USING (company_id IN (SELECT public.user_company_ids(auth.uid())));

CREATE TABLE IF NOT EXISTS public.company_holidays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  holiday_date date NOT NULL,
  is_recurring boolean NOT NULL DEFAULT false,
  year integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_holidays TO authenticated;
GRANT ALL ON public.company_holidays TO service_role;
ALTER TABLE public.company_holidays ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Company members can view holidays" ON public.company_holidays;
CREATE POLICY "Company members can view holidays" ON public.company_holidays FOR SELECT TO authenticated
  USING (company_id IN (SELECT public.user_company_ids(auth.uid())));

DROP POLICY IF EXISTS "Company members can manage holidays" ON public.company_holidays;
CREATE POLICY "Company members can manage holidays" ON public.company_holidays FOR ALL TO authenticated
  USING (company_id IN (SELECT public.user_company_ids(auth.uid())));

CREATE TABLE IF NOT EXISTS public.time_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  task_id uuid REFERENCES public.tasks(id) ON DELETE SET NULL,
  deal_id uuid REFERENCES public.deals(id) ON DELETE SET NULL,
  date date NOT NULL DEFAULT CURRENT_DATE,
  hours numeric NOT NULL CHECK (hours > 0 AND hours <= 24),
  description text,
  billable boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'draft',
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.time_entries TO authenticated;
GRANT ALL ON public.time_entries TO service_role;
ALTER TABLE public.time_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view time entries" ON public.time_entries;
CREATE POLICY "Users can view time entries" ON public.time_entries FOR SELECT TO authenticated
  USING (company_id IN (SELECT public.user_company_ids(auth.uid())));

DROP POLICY IF EXISTS "Users can manage own time entries" ON public.time_entries;
CREATE POLICY "Users can manage own time entries" ON public.time_entries FOR ALL TO authenticated
  USING (user_id = auth.uid());


-- ---------------------------------------------------------------------
-- FINANCE MODULE TABLES
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.project_funding (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  deal_id uuid NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
  mode text NOT NULL DEFAULT 'client',
  days_to_fund integer NOT NULL DEFAULT 10,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (deal_id)
);

CREATE TABLE IF NOT EXISTS public.funding_loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  funding_id uuid NOT NULL REFERENCES public.project_funding(id) ON DELETE CASCADE,
  lender_name text,
  label text NOT NULL DEFAULT 'Loan',
  budget_total numeric NOT NULL DEFAULT 0,
  budget_lines jsonb NOT NULL DEFAULT '[]'::jsonb,
  holdback_amount numeric NOT NULL DEFAULT 0,
  draw_cadence text,
  reimbursement_pct numeric NOT NULL DEFAULT 100,
  days_to_fund integer NOT NULL DEFAULT 10,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.funding_draws (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  funding_id uuid NOT NULL REFERENCES public.project_funding(id) ON DELETE CASCADE,
  loan_id uuid REFERENCES public.funding_loans(id) ON DELETE SET NULL,
  schedule_task_id uuid REFERENCES public.schedule_tasks(id) ON DELETE SET NULL,
  draw_number integer NOT NULL DEFAULT 1,
  description text,
  trigger_label text,
  amount_requested numeric NOT NULL DEFAULT 0,
  amount_approved numeric,
  amount_funded numeric,
  date_expected date,
  date_requested date,
  date_funded date,
  status text NOT NULL DEFAULT 'future',
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.finance_saved_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  name text NOT NULL,
  scope text NOT NULL DEFAULT 'project',
  deal_id uuid REFERENCES public.deals(id) ON DELETE SET NULL,
  template text NOT NULL,
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_funding TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.funding_loans TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.funding_draws TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.finance_saved_reports TO authenticated;
GRANT ALL ON public.project_funding TO service_role;
GRANT ALL ON public.funding_loans TO service_role;
GRANT ALL ON public.funding_draws TO service_role;
GRANT ALL ON public.finance_saved_reports TO service_role;

ALTER TABLE public.project_funding ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.funding_loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.funding_draws ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_saved_reports ENABLE ROW LEVEL SECURITY;

-- Helper function for workspace members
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
  UNION
  SELECT c.owner_id
  FROM public.companies c
  WHERE c.id IN (
    SELECT company_id FROM public.company_members WHERE user_id = _user_id AND status = 'active'
  );
$$;
GRANT EXECUTE ON FUNCTION public.workspace_user_ids(uuid) TO authenticated, service_role;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'project_funding' AND policyname = 'Workspace manages project funding') THEN
    CREATE POLICY "Workspace manages project funding" ON public.project_funding
      FOR ALL TO authenticated
      USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
      WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'funding_loans' AND policyname = 'Workspace manages funding loans') THEN
    CREATE POLICY "Workspace manages funding loans" ON public.funding_loans
      FOR ALL TO authenticated
      USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
      WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'funding_draws' AND policyname = 'Workspace manages funding draws') THEN
    CREATE POLICY "Workspace manages funding draws" ON public.funding_draws
      FOR ALL TO authenticated
      USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
      WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'finance_saved_reports' AND policyname = 'Workspace manages saved reports') THEN
    CREATE POLICY "Workspace manages saved reports" ON public.finance_saved_reports
      FOR ALL TO authenticated
      USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
      WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS project_funding_deal_idx ON public.project_funding (deal_id);
CREATE INDEX IF NOT EXISTS funding_loans_funding_idx ON public.funding_loans (funding_id);
CREATE INDEX IF NOT EXISTS funding_draws_funding_idx ON public.funding_draws (funding_id);
CREATE INDEX IF NOT EXISTS finance_saved_reports_owner_idx ON public.finance_saved_reports (owner_id);

ALTER TABLE public.funding_draws
  ADD COLUMN IF NOT EXISTS schedule_task_id uuid REFERENCES public.schedule_tasks(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS funding_draws_schedule_task_idx ON public.funding_draws (schedule_task_id);


-- ---------------------------------------------------------------------
-- COMPANY CONTACTS TABLE
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.company_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  company_id uuid REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  contact_type text NOT NULL DEFAULT 'client',
  company_name text,
  email text,
  phone text,
  city text,
  state text,
  notes text,
  deal_id uuid REFERENCES public.deals(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_contacts TO authenticated;
GRANT ALL ON public.company_contacts TO service_role;

ALTER TABLE public.company_contacts ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'company_contacts' AND policyname = 'Workspace can view contacts') THEN
    CREATE POLICY "Workspace can view contacts" ON public.company_contacts
      FOR SELECT TO authenticated
      USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'company_contacts' AND policyname = 'Workspace can add contacts') THEN
    CREATE POLICY "Workspace can add contacts" ON public.company_contacts
      FOR INSERT TO authenticated
      WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'company_contacts' AND policyname = 'Workspace can update contacts') THEN
    CREATE POLICY "Workspace can update contacts" ON public.company_contacts
      FOR UPDATE TO authenticated
      USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'company_contacts' AND policyname = 'Workspace can delete contacts') THEN
    CREATE POLICY "Workspace can delete contacts" ON public.company_contacts
      FOR DELETE TO authenticated
      USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS company_contacts_owner_idx ON public.company_contacts (owner_id);
CREATE INDEX IF NOT EXISTS company_contacts_deal_idx ON public.company_contacts (deal_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.deal_checklist_items TO authenticated;
GRANT ALL ON public.deal_checklist_items TO service_role;
ALTER TABLE public.deal_checklist_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owners manage their checklist items" ON public.deal_checklist_items;
DROP POLICY IF EXISTS "Owner manages deal checklist" ON public.deal_checklist_items;
DROP POLICY IF EXISTS "Owners manage deal checklist" ON public.deal_checklist_items;
DROP POLICY IF EXISTS "Users manage deal checklist" ON public.deal_checklist_items;
DROP POLICY IF EXISTS "Authenticated users manage deal checklist" ON public.deal_checklist_items;
DROP POLICY IF EXISTS "Company users manage deal checklist" ON public.deal_checklist_items;
DROP POLICY IF EXISTS "Workspace manages deal checklist" ON public.deal_checklist_items;
CREATE POLICY "Workspace manages deal checklist"
  ON public.deal_checklist_items
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- ---------------------------------------------------------------------
-- SHARED COMPANY WORKSPACE POLICIES (Deals, Projects, Estimates, Schedules, Tasks)
-- ---------------------------------------------------------------------
ALTER TABLE public.deals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own deals" ON public.deals;
DROP POLICY IF EXISTS "Owners manage deals" ON public.deals;
DROP POLICY IF EXISTS "Company users manage deals" ON public.deals;
DROP POLICY IF EXISTS "Workspace manages deals" ON public.deals;
CREATE POLICY "Workspace manages deals"
  ON public.deals FOR ALL TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own projects" ON public.projects;
DROP POLICY IF EXISTS "Owners manage projects" ON public.projects;
DROP POLICY IF EXISTS "Company users manage projects" ON public.projects;
DROP POLICY IF EXISTS "Workspace manages projects" ON public.projects;
CREATE POLICY "Workspace manages projects"
  ON public.projects FOR ALL TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

ALTER TABLE public.estimates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own estimates" ON public.estimates;
DROP POLICY IF EXISTS "Owners manage estimates" ON public.estimates;
DROP POLICY IF EXISTS "Company users manage estimates" ON public.estimates;
DROP POLICY IF EXISTS "Workspace manages estimates" ON public.estimates;
CREATE POLICY "Workspace manages estimates"
  ON public.estimates FOR ALL TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

ALTER TABLE public.estimate_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own estimate items" ON public.estimate_items;
DROP POLICY IF EXISTS "Company users manage estimate items" ON public.estimate_items;
DROP POLICY IF EXISTS "Workspace manages estimate items" ON public.estimate_items;
CREATE POLICY "Workspace manages estimate items"
  ON public.estimate_items FOR ALL TO authenticated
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

ALTER TABLE public.schedules ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own schedules" ON public.schedules;
DROP POLICY IF EXISTS "Owners manage schedules" ON public.schedules;
DROP POLICY IF EXISTS "Company users manage schedules" ON public.schedules;
DROP POLICY IF EXISTS "Workspace manages schedules" ON public.schedules;
CREATE POLICY "Workspace manages schedules"
  ON public.schedules FOR ALL TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

ALTER TABLE public.schedule_tasks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own schedule tasks" ON public.schedule_tasks;
DROP POLICY IF EXISTS "Company users manage schedule tasks" ON public.schedule_tasks;
DROP POLICY IF EXISTS "Workspace manages schedule tasks" ON public.schedule_tasks;
CREATE POLICY "Workspace manages schedule tasks"
  ON public.schedule_tasks FOR ALL TO authenticated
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

ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own tasks" ON public.tasks;
DROP POLICY IF EXISTS "Company users manage tasks" ON public.tasks;
DROP POLICY IF EXISTS "Workspace manages tasks" ON public.tasks;
CREATE POLICY "Workspace manages tasks"
  ON public.tasks FOR ALL TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

-- DAILY LOGS: Workspace policy
ALTER TABLE public.daily_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage their own daily logs" ON public.daily_logs;
DROP POLICY IF EXISTS "Workspace manages daily logs" ON public.daily_logs;
CREATE POLICY "Workspace manages daily logs"
  ON public.daily_logs FOR ALL TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

-- DAILY LOG ENTRIES: Workspace policy
ALTER TABLE public.daily_log_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage log entries" ON public.daily_log_entries;
DROP POLICY IF EXISTS "Workspace manages log entries" ON public.daily_log_entries;
CREATE POLICY "Workspace manages log entries"
  ON public.daily_log_entries FOR ALL TO authenticated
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

-- ORDERS: Workspace policy
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owners manage own orders" ON public.orders;
DROP POLICY IF EXISTS "Workspace manages orders" ON public.orders;
CREATE POLICY "Workspace manages orders"
  ON public.orders FOR ALL TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));


