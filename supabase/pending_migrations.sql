-- ==========================================
-- MIGRATION: 20260826212435_a2579702-0ca1-40f4-8323-183b52cf2159.sql
-- ==========================================
ALTER TABLE public.deal_checklist_items
  ADD COLUMN IF NOT EXISTS assignee text,
  ADD COLUMN IF NOT EXISTS due_date date;

-- ==========================================
-- MIGRATION: 20260826213455_a1b2507e-9a2e-45b7-80b1-0767503a4a1e.sql
-- ==========================================
CREATE TABLE public.deal_documents (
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

CREATE INDEX deal_documents_deal_parent_idx ON public.deal_documents (deal_id, parent_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.deal_documents TO authenticated;
GRANT ALL ON public.deal_documents TO service_role;

ALTER TABLE public.deal_documents ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners manage their deal documents"
ON public.deal_documents FOR ALL TO authenticated
USING (owner_id = auth.uid())
WITH CHECK (owner_id = auth.uid());

CREATE TRIGGER deal_documents_touch_updated_at
BEFORE UPDATE ON public.deal_documents
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ==========================================
-- MIGRATION: 20260826215143_a02f361b-4366-44e1-b281-59d44a602d46.sql
-- ==========================================
ALTER TABLE public.schedule_tasks ADD COLUMN IF NOT EXISTS assignee text;

-- ==========================================
-- MIGRATION: 20260826221441_173a47ed-c38a-44f4-9262-f9788fe01b42.sql
-- ==========================================
CREATE TABLE public.company_vendors (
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

CREATE POLICY "Members can view company vendors"
  ON public.company_vendors FOR SELECT TO authenticated
  USING (owner_id = auth.uid() OR (company_id IS NOT NULL AND company_id IN (SELECT public.user_company_ids(auth.uid()))));

CREATE POLICY "Members can add company vendors"
  ON public.company_vendors FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid() AND (company_id IS NULL OR company_id IN (SELECT public.user_company_ids(auth.uid()))));

CREATE POLICY "Members can update company vendors"
  ON public.company_vendors FOR UPDATE TO authenticated
  USING (owner_id = auth.uid() OR (company_id IS NOT NULL AND company_id IN (SELECT public.user_company_ids(auth.uid()))))
  WITH CHECK (owner_id = auth.uid() OR (company_id IS NOT NULL AND company_id IN (SELECT public.user_company_ids(auth.uid()))));

CREATE POLICY "Members can delete company vendors"
  ON public.company_vendors FOR DELETE TO authenticated
  USING (owner_id = auth.uid() OR (company_id IS NOT NULL AND company_id IN (SELECT public.user_company_ids(auth.uid()))));

CREATE TRIGGER company_vendors_touch
  BEFORE UPDATE ON public.company_vendors
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX company_vendors_company_idx ON public.company_vendors (company_id);
CREATE INDEX company_vendors_owner_idx ON public.company_vendors (owner_id);

ALTER TABLE public.estimate_items
  ADD COLUMN vendor_id uuid REFERENCES public.company_vendors(id) ON DELETE SET NULL;

ALTER TABLE public.schedule_tasks
  ADD COLUMN vendor_id uuid REFERENCES public.company_vendors(id) ON DELETE SET NULL;

-- ==========================================
-- MIGRATION: 20260826223425_a4cba8a7-7649-4a31-bf3f-1e5c485bbf6f.sql
-- ==========================================
CREATE TABLE public.deal_pipeline_stages (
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

CREATE TRIGGER deal_pipeline_stages_touch
  BEFORE UPDATE ON public.deal_pipeline_stages
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX deal_pipeline_stages_company_idx ON public.deal_pipeline_stages (company_id, position);
CREATE INDEX deal_pipeline_stages_owner_idx ON public.deal_pipeline_stages (owner_id, position);

-- ==========================================
-- MIGRATION: 20260826225924_24836aa7-d3a8-4cb6-ab35-d6e67c9a8c41.sql
-- ==========================================
CREATE TABLE public.foreman_briefings (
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

CREATE INDEX foreman_briefings_owner_date_idx ON public.foreman_briefings (owner_id, briefing_date DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.foreman_briefings TO authenticated;
GRANT ALL ON public.foreman_briefings TO service_role;

ALTER TABLE public.foreman_briefings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners manage their own briefings"
  ON public.foreman_briefings FOR ALL
  TO authenticated
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

CREATE TABLE public.foreman_briefing_runs (
  lock_key text PRIMARY KEY,
  locked_until timestamptz,
  last_run_at timestamptz,
  last_status text,
  paused_reason text,
  paused_at timestamptz,
  accounts_processed integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.foreman_briefing_runs TO service_role;

ALTER TABLE public.foreman_briefing_runs ENABLE ROW LEVEL SECURITY;

INSERT INTO public.foreman_briefing_runs (lock_key) VALUES ('daily') ON CONFLICT DO NOTHING;

-- ==========================================
-- MIGRATION: 20260826230640_7ed4fc5d-e678-4ab3-b014-964c2aa4e41f.sql
-- ==========================================
ALTER TABLE public.foreman_briefing_runs
  ADD COLUMN IF NOT EXISTS cron_token text NOT NULL DEFAULT encode(gen_random_bytes(32), 'hex');

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.trigger_foreman_briefing_job()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  tok text;
BEGIN
  SELECT cron_token INTO tok FROM public.foreman_briefing_runs WHERE lock_key = 'daily';
  IF tok IS NULL THEN
    RAISE NOTICE 'foreman briefing job token missing';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := 'https://code-build-buddy.lovable.app/api/public/foreman-briefing',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || tok
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_foreman_briefing_job() FROM PUBLIC;

SELECT cron.schedule(
  'foreman-daily-briefing',
  '0 9 * * *',
  $$SELECT public.trigger_foreman_briefing_job();$$
);

-- ==========================================
-- MIGRATION: 20260826230659_4d4c64d7-be6f-41e2-99f7-436447690bc8.sql
-- ==========================================
REVOKE ALL ON FUNCTION public.trigger_foreman_briefing_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trigger_foreman_briefing_job() TO postgres;

-- ==========================================
-- MIGRATION: 20260826231124_d4a79505-0607-48b7-9996-0afbac667467.sql
-- ==========================================
GRANT SELECT, INSERT, UPDATE, DELETE ON public.deal_pipeline_stages TO authenticated;
GRANT ALL ON public.deal_pipeline_stages TO service_role;

-- ==========================================
-- MIGRATION: 20260826231325_220bad56-ca57-4d13-a6c5-c66302b2147c.sql
-- ==========================================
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

-- ==========================================
-- MIGRATION: 20260827002309_51b51213-587e-49d8-931c-8a223a4af25d.sql
-- ==========================================
CREATE TABLE public.daily_logs (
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

CREATE POLICY "Users manage their own daily logs"
  ON public.daily_logs FOR ALL
  TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

CREATE TRIGGER daily_logs_touch_updated_at
  BEFORE UPDATE ON public.daily_logs
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX daily_logs_owner_date_idx ON public.daily_logs (owner_id, log_date DESC);
CREATE INDEX daily_logs_project_idx ON public.daily_logs (project_id);
CREATE INDEX daily_logs_deal_idx ON public.daily_logs (deal_id);

CREATE TABLE public.daily_log_files (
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

CREATE POLICY "Users manage their own daily log files"
  ON public.daily_log_files FOR ALL
  TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

CREATE INDEX daily_log_files_log_idx ON public.daily_log_files (log_id);

-- ==========================================
-- MIGRATION: 20260827002345_fdbea5fd-fe1b-4fc5-80df-5ba55d6cef93.sql
-- ==========================================
CREATE POLICY "Users read their own daily log files"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'daily-log-files' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "Users upload their own daily log files"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'daily-log-files' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "Users update their own daily log files"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (bucket_id = 'daily-log-files' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'daily-log-files' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "Users delete their own daily log files"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (bucket_id = 'daily-log-files' AND (storage.foldername(name))[1] = auth.uid()::text);

-- ==========================================
-- MIGRATION: 20260827003008_47cd387e-6d17-4508-b60c-90a1752c6257.sql
-- ==========================================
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

CREATE POLICY "Owners manage their estimate bills"
  ON public.estimate_item_bills FOR ALL
  TO authenticated
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

CREATE INDEX IF NOT EXISTS estimate_item_bills_item_id_idx ON public.estimate_item_bills(item_id);
CREATE INDEX IF NOT EXISTS estimate_item_bills_estimate_id_idx ON public.estimate_item_bills(estimate_id);

CREATE TRIGGER estimate_item_bills_touch
  BEFORE UPDATE ON public.estimate_item_bills
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER trg_estimate_item_bills_touch_estimate
  AFTER INSERT OR UPDATE OR DELETE ON public.estimate_item_bills
  FOR EACH ROW EXECUTE FUNCTION public.touch_estimate_on_item_change();

-- ==========================================
-- MIGRATION: 20260901125513_4fe9c92c-7237-4816-8f53-3dfc7ec478e8.sql
-- ==========================================
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['deals','projects','estimates','estimate_items','schedules','schedule_tasks','tasks','deal_checklist_items','orders','daily_logs'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
    EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', t);
  END LOOP;
END $$;

-- ==========================================
-- MIGRATION: 20260901131134_2a98e0af-6ee4-4199-8ad9-54110e66a2cb.sql
-- ==========================================

-- Design service split
UPDATE public.services
SET name = 'Design Service — Project Management',
    base_price = 2500,
    price_unit = 'flat',
    description = 'A dedicated BuildOS project manager runs your design phase end-to-end — selecting and coordinating the architect, structural engineer and MEP consultants, managing revisions and reviews, and keeping the plan set on schedule to permit-ready. Includes the Permit AI compliance check. Architectural production and third-party fees are billed separately.'
WHERE name ILIKE '%Design Service%';

INSERT INTO public.services (name, category, type, base_price, price_unit, description, fulfillment, pre_dev_stage, is_active, includes_permit_ai)
SELECT 'Architectural & Design Plan Set', 'design', 'buildos', 4, 'per_sf',
  'Florida only. A complete, permit-ready plan set produced by our licensed design team: architectural plans, structural plans, all MEP drawings, energy calculations, site plan and drainage plan. Priced from $4.00 per square foot of conditioned/buildable area; final scope confirmed before production begins.',
  'offshore_team', 4, true, false
WHERE NOT EXISTS (SELECT 1 FROM public.services WHERE name = 'Architectural & Design Plan Set');

UPDATE public.services SET base_price = 2500 WHERE name ILIKE '%Permit Runner%';
UPDATE public.services SET base_price = 1500 WHERE name ILIKE '%Bid-Out%';

UPDATE public.services
SET base_price = 10000,
    price_unit = 'flat',
    description = 'Independent owner''s representation on your build — three tiers priced as a percentage of construction cost (cost-to-complete), with a $10,000 per-project minimum. Tier 1 Oversight 1.5%, Tier 2 Owner''s Rep 2.0% (recommended), Tier 3 Full Delivery 3.0%. Billing: 25% mobilization plus a one-time $2,500 onboarding/cleanup fee at signing; the 75% balance amortized over 10 monthly installments.'
WHERE name ILIKE '%Owner%Rep%';


-- ==========================================
-- MIGRATION: 20260901132237_f07faccc-a069-482f-a016-4e7173573b40.sql
-- ==========================================
CREATE TABLE public.owners_rep_agreements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  deal_id uuid REFERENCES public.deals(id) ON DELETE SET NULL,
  service_id uuid REFERENCES public.services(id) ON DELETE SET NULL,
  tier text NOT NULL,
  tier_label text NOT NULL,
  tier_pct numeric NOT NULL,
  construction_cost numeric NOT NULL DEFAULT 0,
  fee numeric NOT NULL DEFAULT 0,
  mobilization_fee numeric NOT NULL DEFAULT 0,
  onboarding_fee numeric NOT NULL DEFAULT 0,
  balance numeric NOT NULL DEFAULT 0,
  monthly_installment numeric NOT NULL DEFAULT 0,
  installment_count integer NOT NULL DEFAULT 10,
  minimum_applied boolean NOT NULL DEFAULT false,
  property_address text,
  sections jsonb NOT NULL DEFAULT '[]'::jsonb,
  initials jsonb NOT NULL DEFAULT '[]'::jsonb,
  signed_name text,
  signed_initials text,
  signature_data_url text,
  signed_at timestamptz,
  signed_ip text,
  status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.owners_rep_agreements TO authenticated;
GRANT ALL ON public.owners_rep_agreements TO service_role;

ALTER TABLE public.owners_rep_agreements ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners manage their own owner's rep agreements"
  ON public.owners_rep_agreements FOR ALL
  TO authenticated
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

CREATE INDEX owners_rep_agreements_owner_deal_idx ON public.owners_rep_agreements (owner_id, deal_id);

CREATE TRIGGER owners_rep_agreements_touch
  BEFORE UPDATE ON public.owners_rep_agreements
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ==========================================
-- MIGRATION: 20260901133102_4202040f-65b2-4d21-b109-70c4b7710814.sql
-- ==========================================
ALTER TABLE public.deals
  ADD COLUMN IF NOT EXISTS lifecycle text NOT NULL DEFAULT 'pipeline';

ALTER TABLE public.deals
  DROP CONSTRAINT IF EXISTS deals_lifecycle_check;

ALTER TABLE public.deals
  ADD CONSTRAINT deals_lifecycle_check
  CHECK (lifecycle IN ('pipeline','preconstruction','permitting','construction','disposition','completed'));

UPDATE public.deals
SET lifecycle = 'construction'
WHERE lifecycle = 'pipeline'
  AND (converted_to_project IS TRUE OR project_id IS NOT NULL);

-- ==========================================
-- MIGRATION: 20260901140157_4ac8a2cc-d329-46b3-825a-b92afe4161ac.sql
-- ==========================================
ALTER TABLE public.deal_acquisition
  ADD COLUMN IF NOT EXISTS settlement_storage_path text,
  ADD COLUMN IF NOT EXISTS settlement_file_name text,
  ADD COLUMN IF NOT EXISTS settlement_doc_type text,
  ADD COLUMN IF NOT EXISTS settlement_extraction jsonb,
  ADD COLUMN IF NOT EXISTS settlement_allocations jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS settlement_extracted_at timestamptz;

-- ==========================================
-- MIGRATION: 20260901140802_58b4b1d3-6fff-498b-99f8-0eea39deaf57.sql
-- ==========================================
-- 1. schedule_tasks enrichment
ALTER TABLE public.schedule_tasks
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

-- 2. categories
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
CREATE POLICY "own schedule_categories" ON public.schedule_categories
  FOR ALL TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE TRIGGER schedule_categories_touch BEFORE UPDATE ON public.schedule_categories
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.schedule_tasks
  ADD CONSTRAINT schedule_tasks_category_fk FOREIGN KEY (category_id)
  REFERENCES public.schedule_categories(id) ON DELETE SET NULL;

-- 3. dependency links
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
CREATE POLICY "own schedule_task_links" ON public.schedule_task_links
  FOR ALL TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- backfill existing single-parent dependencies
INSERT INTO public.schedule_task_links (owner_id, schedule_id, predecessor_id, successor_id)
SELECT t.owner_id, t.schedule_id, t.depends_on, t.id
FROM public.schedule_tasks t
WHERE t.depends_on IS NOT NULL
ON CONFLICT DO NOTHING;

-- 4. task files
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
CREATE POLICY "own schedule_task_files" ON public.schedule_task_files
  FOR ALL TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- 5. task comments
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
CREATE POLICY "own schedule_task_comments" ON public.schedule_task_comments
  FOR ALL TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- 6. templates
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
CREATE POLICY "read own or builtin schedule_templates" ON public.schedule_templates
  FOR SELECT TO authenticated USING (auth.uid() = owner_id OR is_builtin);
CREATE POLICY "write own schedule_templates" ON public.schedule_templates
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "update own schedule_templates" ON public.schedule_templates
  FOR UPDATE TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "delete own schedule_templates" ON public.schedule_templates
  FOR DELETE TO authenticated USING (auth.uid() = owner_id);
CREATE TRIGGER schedule_templates_touch BEFORE UPDATE ON public.schedule_templates
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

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
CREATE POLICY "read own or builtin schedule_template_tasks" ON public.schedule_template_tasks
  FOR SELECT TO authenticated USING (
    auth.uid() = owner_id OR EXISTS (
      SELECT 1 FROM public.schedule_templates t WHERE t.id = template_id AND t.is_builtin
    )
  );
CREATE POLICY "write own schedule_template_tasks" ON public.schedule_template_tasks
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "update own schedule_template_tasks" ON public.schedule_template_tasks
  FOR UPDATE TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
-- 1. schedule_tasks enrichment
ALTER TABLE public.schedule_tasks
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

-- 2. categories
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
CREATE POLICY "own schedule_categories" ON public.schedule_categories
  FOR ALL TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE TRIGGER schedule_categories_touch BEFORE UPDATE ON public.schedule_categories
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.schedule_tasks
  ADD CONSTRAINT schedule_tasks_category_fk FOREIGN KEY (category_id)
  REFERENCES public.schedule_categories(id) ON DELETE SET NULL;

-- 3. dependency links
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
CREATE POLICY "own schedule_task_links" ON public.schedule_task_links
  FOR ALL TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- backfill existing single-parent dependencies
INSERT INTO public.schedule_task_links (owner_id, schedule_id, predecessor_id, successor_id)
SELECT t.owner_id, t.schedule_id, t.depends_on, t.id
FROM public.schedule_tasks t
WHERE t.depends_on IS NOT NULL
ON CONFLICT DO NOTHING;

-- 4. task files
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
CREATE POLICY "own schedule_task_files" ON public.schedule_task_files
  FOR ALL TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- 5. task comments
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
CREATE POLICY "own schedule_task_comments" ON public.schedule_task_comments
  FOR ALL TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- 6. templates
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
CREATE POLICY "read own or builtin schedule_templates" ON public.schedule_templates
  FOR SELECT TO authenticated USING (auth.uid() = owner_id OR is_builtin);
CREATE POLICY "write own schedule_templates" ON public.schedule_templates
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "update own schedule_templates" ON public.schedule_templates
  FOR UPDATE TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "delete own schedule_templates" ON public.schedule_templates
  FOR DELETE TO authenticated USING (auth.uid() = owner_id);
CREATE TRIGGER schedule_templates_touch BEFORE UPDATE ON public.schedule_templates
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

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
CREATE POLICY "read own or builtin schedule_template_tasks" ON public.schedule_template_tasks
  FOR SELECT TO authenticated USING (
    auth.uid() = owner_id OR EXISTS (
      SELECT 1 FROM public.schedule_templates t WHERE t.id = template_id AND t.is_builtin
    )
  );
CREATE POLICY "write own schedule_template_tasks" ON public.schedule_template_tasks
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "update own schedule_template_tasks" ON public.schedule_template_tasks
  FOR UPDATE TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "delete own schedule_template_tasks" ON public.schedule_template_tasks
  FOR DELETE TO authenticated USING (auth.uid() = owner_id);

CREATE INDEX IF NOT EXISTS idx_schedule_task_links_schedule ON public.schedule_task_links(schedule_id);
CREATE INDEX IF NOT EXISTS idx_schedule_task_files_task ON public.schedule_task_files(task_id);
CREATE INDEX IF NOT EXISTS idx_schedule_task_comments_task ON public.schedule_task_comments(task_id);
CREATE INDEX IF NOT EXISTS idx_schedule_categories_schedule ON public.schedule_categories(schedule_id);

-- ==========================================
-- MIGRATION: 20260907120000_create_app_settings.sql
-- ==========================================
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

CREATE POLICY "Authenticated users can read app_settings"
  ON public.app_settings
  FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Authenticated users can manage app_settings"
  ON public.app_settings
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.app_settings TO authenticated;
GRANT ALL ON public.app_settings TO service_role;

CREATE TRIGGER app_settings_touch_updated_at
  BEFORE UPDATE ON public.app_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

-- ============================================================================
-- DEAL ACTIVITIES & FOREMAN EVENT LOGGING (Sprint 4)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.deal_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id UUID NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
  actor TEXT NOT NULL DEFAULT 'Foreman AI',
  activity_type TEXT NOT NULL, -- 'document_categorized', 'bill_posted', 'stage_change', 'estimate_created'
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

CREATE POLICY "Owners manage their deal activities"
  ON public.deal_activities FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.deals d
      WHERE d.id = deal_activities.deal_id
        AND d.owner_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.deals d
      WHERE d.id = deal_activities.deal_id
        AND d.owner_id = auth.uid()
    )
  );

CREATE INDEX IF NOT EXISTS deal_activities_deal_id_idx ON public.deal_activities(deal_id, created_at DESC);

-- ==========================================
-- MIGRATION: 20260917160000_fix_services_rls_and_permissions.sql
-- ==========================================
GRANT SELECT, INSERT, UPDATE, DELETE ON public.services TO authenticated;
GRANT ALL ON public.services TO service_role;

ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Services readable by authenticated" ON public.services;
DROP POLICY IF EXISTS "Services manageable by authenticated" ON public.services;
DROP POLICY IF EXISTS "Authenticated users can manage services" ON public.services;

CREATE POLICY "Services readable by authenticated"
  ON public.services
  FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Authenticated users can manage services"
  ON public.services
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

ALTER TABLE public.services DROP CONSTRAINT IF EXISTS services_fulfillment_check;
ALTER TABLE public.services ADD CONSTRAINT services_fulfillment_check 
  CHECK (fulfillment IN ('offshore_team', 'vendor', 'platform'));

ALTER TABLE public.services DROP CONSTRAINT IF EXISTS services_type_check;
ALTER TABLE public.services ADD CONSTRAINT services_type_check 
  CHECK (type IN ('buildos', 'vendor', 'service'));

-- ==========================================
-- MIGRATION: 20260917161000_fix_vendors_rls_and_permissions.sql
-- ==========================================
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vendors TO authenticated;
GRANT ALL ON public.vendors TO service_role;

ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Vendors readable by authenticated" ON public.vendors;
DROP POLICY IF EXISTS "Vendors manageable by authenticated" ON public.vendors;
DROP POLICY IF EXISTS "Authenticated users can manage vendors" ON public.vendors;

CREATE POLICY "Vendors readable by authenticated"
  ON public.vendors
  FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Authenticated users can manage vendors"
  ON public.vendors
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

ALTER TABLE public.vendors DROP CONSTRAINT IF EXISTS vendors_category_check;
ALTER TABLE public.vendors ADD CONSTRAINT vendors_category_check 
  CHECK (category IN ('survey', 'surveyor', 'geotech', 'environmental', 'general'));

-- ==========================================
-- MIGRATION: 20260917162000_add_material_lead_days_to_platform_defaults.sql
-- ==========================================
ALTER TABLE public.platform_defaults 
  ADD COLUMN IF NOT EXISTS material_lead_days integer NOT NULL DEFAULT 5;

-- ==========================================
-- MIGRATION: 20260921122000_fix_deal_checklist_items_rls.sql
-- ==========================================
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




