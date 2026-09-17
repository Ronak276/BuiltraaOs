-- =====================================================================
-- BUILDBUDDY - SETTINGS MODULE DATABASE SETUP
-- Run this SQL in your Supabase Dashboard -> SQL Editor (Project: vagmlwffogmiggmzfwka)
-- =====================================================================

-- Helper: touch_updated_at trigger function
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. Ensure 'work_days' column exists on companies table
ALTER TABLE public.companies 
  ADD COLUMN IF NOT EXISTS work_days jsonb NOT NULL DEFAULT '["monday","tuesday","wednesday","thursday","friday"]'::jsonb;

-- 2. Account Subscriptions Table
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
  pending_plan_id text,
  pending_billing_cycle text,
  pending_effective_on date,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  canceled_at timestamptz,
  cancel_reason text,
  paused_until date,
  discount_pct numeric,
  discount_months integer,
  discount_started_on date,
  discount_label text,
  past_due_since date,
  suspended_at timestamptz,
  autopay_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.account_subscriptions TO authenticated;
GRANT ALL ON public.account_subscriptions TO service_role;
ALTER TABLE public.account_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners manage their subscription" ON public.account_subscriptions;
CREATE POLICY "Owners manage their subscription"
  ON public.account_subscriptions FOR ALL TO authenticated
  USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

DROP TRIGGER IF EXISTS account_subscriptions_touch ON public.account_subscriptions;
CREATE TRIGGER account_subscriptions_touch BEFORE UPDATE ON public.account_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 3. Subscription Invoices Table
CREATE TABLE IF NOT EXISTS public.subscription_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  subscription_id uuid REFERENCES public.account_subscriptions(id) ON DELETE CASCADE,
  invoice_number text NOT NULL,
  plan_name text NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  subtotal numeric NOT NULL DEFAULT 0,
  discount numeric NOT NULL DEFAULT 0,
  total numeric NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'paid',
  issued_on date NOT NULL DEFAULT CURRENT_DATE,
  paid_on date,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.subscription_invoices TO authenticated;
GRANT ALL ON public.subscription_invoices TO service_role;
ALTER TABLE public.subscription_invoices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read their invoices" ON public.subscription_invoices;
CREATE POLICY "Owners read their invoices"
  ON public.subscription_invoices FOR ALL TO authenticated
  USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

CREATE INDEX IF NOT EXISTS idx_subscription_invoices_owner ON public.subscription_invoices(owner_id, period_start DESC);

-- 4. Subscription Events Table
CREATE TABLE IF NOT EXISTS public.subscription_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  subscription_id uuid REFERENCES public.account_subscriptions(id) ON DELETE CASCADE,
  kind text NOT NULL,
  from_plan_id text,
  to_plan_id text,
  proration_amount numeric,
  note text,
  offer_accepted text,
  via_foreman boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT ON public.subscription_events TO authenticated;
GRANT ALL ON public.subscription_events TO service_role;
ALTER TABLE public.subscription_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read their subscription events" ON public.subscription_events;
CREATE POLICY "Owners read their subscription events"
  ON public.subscription_events FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS "Owners log their subscription events" ON public.subscription_events;
CREATE POLICY "Owners log their subscription events"
  ON public.subscription_events FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

CREATE INDEX IF NOT EXISTS idx_subscription_events_owner ON public.subscription_events(owner_id, created_at DESC);

-- 5. Payment Methods Table
CREATE TABLE IF NOT EXISTS public.payment_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  kind text NOT NULL DEFAULT 'card',
  brand text,
  last4 text NOT NULL,
  exp_month integer,
  exp_year integer,
  holder_name text NOT NULL,
  bank_name text,
  account_type text,
  billing_address text,
  is_default boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending_activation',
  provider_ref text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.payment_methods TO authenticated;
GRANT ALL ON public.payment_methods TO service_role;
ALTER TABLE public.payment_methods ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners manage their payment methods" ON public.payment_methods;
CREATE POLICY "Owners manage their payment methods"
  ON public.payment_methods FOR ALL TO authenticated
  USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

DROP TRIGGER IF EXISTS payment_methods_touch ON public.payment_methods;
CREATE TRIGGER payment_methods_touch BEFORE UPDATE ON public.payment_methods
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 6. Billing Disputes Table
CREATE TABLE IF NOT EXISTS public.billing_disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  invoice_id uuid REFERENCES public.subscription_invoices(id) ON DELETE SET NULL,
  order_id text,
  charge_label text NOT NULL,
  amount numeric NOT NULL DEFAULT 0,
  charged_on date,
  reason text NOT NULL,
  details text NOT NULL,
  desired_outcome text,
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'open',
  response_due_at timestamptz NOT NULL DEFAULT (now() + interval '48 hours'),
  resolution text,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.billing_disputes 
  ADD COLUMN IF NOT EXISTS order_id text;

GRANT SELECT, INSERT, UPDATE ON public.billing_disputes TO authenticated;
GRANT ALL ON public.billing_disputes TO service_role;
ALTER TABLE public.billing_disputes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners manage their disputes" ON public.billing_disputes;
CREATE POLICY "Owners manage their disputes"
  ON public.billing_disputes FOR ALL TO authenticated
  USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

DROP TRIGGER IF EXISTS billing_disputes_touch ON public.billing_disputes;
CREATE TRIGGER billing_disputes_touch BEFORE UPDATE ON public.billing_disputes
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX IF NOT EXISTS idx_billing_disputes_owner ON public.billing_disputes(owner_id, created_at DESC);

-- 7. Workdays & Exceptions Table
CREATE TABLE IF NOT EXISTS public.company_workday_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  exception_date date NOT NULL,
  kind text NOT NULL,
  label text NOT NULL,
  source text NOT NULL DEFAULT 'custom',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT company_workday_exceptions_kind_check CHECK (kind IN ('holiday', 'custom_off', 'working_override')),
  CONSTRAINT company_workday_exceptions_source_check CHECK (source IN ('us_federal', 'custom'))
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_workday_exceptions TO authenticated;
GRANT ALL ON public.company_workday_exceptions TO service_role;
ALTER TABLE public.company_workday_exceptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Company members manage workday exceptions" ON public.company_workday_exceptions;
CREATE POLICY "Company members manage workday exceptions"
  ON public.company_workday_exceptions FOR ALL TO authenticated
  USING (company_id IN (SELECT public.user_company_ids(auth.uid())))
  WITH CHECK (company_id IN (SELECT public.user_company_ids(auth.uid())));

DROP TRIGGER IF EXISTS company_workday_exceptions_touch ON public.company_workday_exceptions;
CREATE TRIGGER company_workday_exceptions_touch BEFORE UPDATE ON public.company_workday_exceptions
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX IF NOT EXISTS company_workday_exceptions_company_date_idx
  ON public.company_workday_exceptions (company_id, exception_date);

-- 8. Compliance Items (Licenses & Insurance) Table
CREATE TABLE IF NOT EXISTS public.company_compliance_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  kind text NOT NULL,
  title text NOT NULL,
  issuer text,
  identifier text,
  state text,
  coverage_amount text,
  annual_premium numeric,
  effective_date date,
  expires_on date,
  is_verified boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  notes text,
  storage_path text,
  file_name text,
  file_size integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_compliance_items TO authenticated;
GRANT ALL ON public.company_compliance_items TO service_role;
ALTER TABLE public.company_compliance_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Company members manage compliance items" ON public.company_compliance_items;
CREATE POLICY "Company members manage compliance items"
  ON public.company_compliance_items FOR ALL TO authenticated
  USING (company_id IN (SELECT public.user_company_ids(auth.uid())))
  WITH CHECK (company_id IN (SELECT public.user_company_ids(auth.uid())));

DROP TRIGGER IF EXISTS company_compliance_items_touch ON public.company_compliance_items;
CREATE TRIGGER company_compliance_items_touch BEFORE UPDATE ON public.company_compliance_items
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX IF NOT EXISTS company_compliance_items_company_idx
  ON public.company_compliance_items (company_id, expires_on);

-- 9. Time Activities Table
CREATE TABLE IF NOT EXISTS public.time_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL,
  name text NOT NULL,
  description text,
  cost_code text,
  cost_rate numeric NOT NULL DEFAULT 0,
  markup_pct numeric NOT NULL DEFAULT 0,
  taxable boolean NOT NULL DEFAULT false,
  billable boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.time_activities TO authenticated;
GRANT ALL ON public.time_activities TO service_role;
ALTER TABLE public.time_activities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Company members manage activities" ON public.time_activities;
CREATE POLICY "Company members manage activities" ON public.time_activities FOR ALL TO authenticated
  USING (company_id IN (SELECT public.user_company_ids(auth.uid())))
  WITH CHECK (company_id IN (SELECT public.user_company_ids(auth.uid())));

DROP TRIGGER IF EXISTS time_activities_touch ON public.time_activities;
CREATE TRIGGER time_activities_touch BEFORE UPDATE ON public.time_activities
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX IF NOT EXISTS time_activities_company_idx ON public.time_activities(company_id);

-- 10. Time Activity Members Table
CREATE TABLE IF NOT EXISTS public.time_activity_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_id uuid NOT NULL REFERENCES public.time_activities(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  member_id uuid REFERENCES public.company_members(id) ON DELETE CASCADE,
  user_id uuid,
  display_name text NOT NULL,
  cost_rate numeric,
  markup_pct numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.time_activity_members TO authenticated;
GRANT ALL ON public.time_activity_members TO service_role;
ALTER TABLE public.time_activity_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Company members manage activity rates" ON public.time_activity_members;
CREATE POLICY "Company members manage activity rates" ON public.time_activity_members FOR ALL TO authenticated
  USING (company_id IN (SELECT public.user_company_ids(auth.uid())))
  WITH CHECK (company_id IN (SELECT public.user_company_ids(auth.uid())));

DROP TRIGGER IF EXISTS time_activity_members_touch ON public.time_activity_members;
CREATE TRIGGER time_activity_members_touch BEFORE UPDATE ON public.time_activity_members
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 11. Time Entries Table
CREATE TABLE IF NOT EXISTS public.time_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL,
  activity_id uuid REFERENCES public.time_activities(id) ON DELETE SET NULL,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  deal_id uuid REFERENCES public.deals(id) ON DELETE SET NULL,
  member_id uuid REFERENCES public.company_members(id) ON DELETE SET NULL,
  person_name text NOT NULL,
  entry_date date NOT NULL DEFAULT CURRENT_DATE,
  hours numeric NOT NULL DEFAULT 0,
  notes text,
  cost_rate numeric NOT NULL DEFAULT 0,
  markup_pct numeric NOT NULL DEFAULT 0,
  cost_amount numeric NOT NULL DEFAULT 0,
  billable_amount numeric NOT NULL DEFAULT 0,
  billable boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.time_entries TO authenticated;
GRANT ALL ON public.time_entries TO service_role;
ALTER TABLE public.time_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Company members manage time entries" ON public.time_entries;
CREATE POLICY "Company members manage time entries" ON public.time_entries FOR ALL TO authenticated
  USING (owner_id = auth.uid() OR company_id IN (SELECT public.user_company_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR company_id IN (SELECT public.user_company_ids(auth.uid())));

DROP TRIGGER IF EXISTS time_entries_touch ON public.time_entries;
CREATE TRIGGER time_entries_touch BEFORE UPDATE ON public.time_entries
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX IF NOT EXISTS time_entries_company_date_idx ON public.time_entries(company_id, entry_date DESC);

-- 12. User Sessions Table
CREATE TABLE IF NOT EXISTS public.user_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  display_name text,
  started_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  page_views integer NOT NULL DEFAULT 1,
  last_path text,
  user_agent text
);

GRANT SELECT, INSERT, UPDATE ON public.user_sessions TO authenticated;
GRANT ALL ON public.user_sessions TO service_role;
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Own sessions write" ON public.user_sessions;
CREATE POLICY "Own sessions write" ON public.user_sessions FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Own sessions update" ON public.user_sessions;
CREATE POLICY "Own sessions update" ON public.user_sessions FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Company members read sessions" ON public.user_sessions;
CREATE POLICY "Company members read sessions" ON public.user_sessions FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR company_id IN (SELECT public.user_company_ids(auth.uid())));

-- 13. Team Activity Reports Table
CREATE TABLE IF NOT EXISTS public.team_activity_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  summary text NOT NULL,
  highlights jsonb NOT NULL DEFAULT '[]'::jsonb,
  stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  model text,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, DELETE ON public.team_activity_reports TO authenticated;
GRANT ALL ON public.team_activity_reports TO service_role;
ALTER TABLE public.team_activity_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Company members manage activity reports" ON public.team_activity_reports;
CREATE POLICY "Company members manage activity reports" ON public.team_activity_reports FOR ALL TO authenticated
  USING (company_id IN (SELECT public.user_company_ids(auth.uid())))
  WITH CHECK (company_id IN (SELECT public.user_company_ids(auth.uid())));

-- 14. Storage Bucket for Company Assets
INSERT INTO storage.buckets (id, name, public)
VALUES ('company-assets', 'company-assets', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Authenticated users upload company-assets" ON storage.objects;
CREATE POLICY "Authenticated users upload company-assets"
  ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'company-assets')
  WITH CHECK (bucket_id = 'company-assets');

-- 15. Storage Bucket for Billing Files & Disputes
INSERT INTO storage.buckets (id, name, public)
VALUES ('billing-files', 'billing-files', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Authenticated users upload billing-files" ON storage.objects;
CREATE POLICY "Authenticated users upload billing-files"
  ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'billing-files')
  WITH CHECK (bucket_id = 'billing-files');
