CREATE TABLE public.project_funding (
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

CREATE TABLE public.funding_loans (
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

CREATE TABLE public.funding_draws (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  funding_id uuid NOT NULL REFERENCES public.project_funding(id) ON DELETE CASCADE,
  loan_id uuid REFERENCES public.funding_loans(id) ON DELETE SET NULL,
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

CREATE TABLE public.finance_saved_reports (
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

CREATE POLICY "Workspace manages project funding" ON public.project_funding
  FOR ALL TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

CREATE POLICY "Workspace manages funding loans" ON public.funding_loans
  FOR ALL TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

CREATE POLICY "Workspace manages funding draws" ON public.funding_draws
  FOR ALL TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

CREATE POLICY "Workspace manages saved reports" ON public.finance_saved_reports
  FOR ALL TO authenticated
  USING (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())))
  WITH CHECK (owner_id = auth.uid() OR owner_id IN (SELECT public.workspace_user_ids(auth.uid())));

CREATE TRIGGER project_funding_touch BEFORE UPDATE ON public.project_funding
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER funding_loans_touch BEFORE UPDATE ON public.funding_loans
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER funding_draws_touch BEFORE UPDATE ON public.funding_draws
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER finance_saved_reports_touch BEFORE UPDATE ON public.finance_saved_reports
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX project_funding_deal_idx ON public.project_funding (deal_id);
CREATE INDEX funding_loans_funding_idx ON public.funding_loans (funding_id);
CREATE INDEX funding_draws_funding_idx ON public.funding_draws (funding_id);
CREATE INDEX finance_saved_reports_owner_idx ON public.finance_saved_reports (owner_id);