CREATE TABLE public.deal_deletions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  deleted_by uuid NOT NULL,
  reason_category text NOT NULL,
  reason_note text,
  address text,
  city text,
  state text,
  zoning_code text,
  status text,
  decision text,
  strategy text,
  arv_estimate numeric,
  deal_created_at timestamptz,
  deleted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reason_category_allowed CHECK (reason_category IN (
    'not_feasible','lost_to_competitor','seller_withdrew','duplicate',
    'wrong_data','pricing','zoning_constraints','financing','test_data','other'
  ))
);

GRANT SELECT, INSERT ON public.deal_deletions TO authenticated;
GRANT ALL ON public.deal_deletions TO service_role;

ALTER TABLE public.deal_deletions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners can view their deletion logs"
  ON public.deal_deletions FOR SELECT
  TO authenticated
  USING (auth.uid() = owner_id);

CREATE POLICY "Owners can insert their own deletion logs"
  ON public.deal_deletions FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = owner_id AND auth.uid() = deleted_by);

CREATE INDEX deal_deletions_owner_deleted_at_idx
  ON public.deal_deletions (owner_id, deleted_at DESC);