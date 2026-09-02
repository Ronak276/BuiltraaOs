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