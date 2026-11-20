CREATE TABLE public.rfi_templates (
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  trade text NOT NULL,
  subject text NOT NULL,
  instructions text NOT NULL,
  questions text NOT NULL,
  PRIMARY KEY (company_id, trade)
);

CREATE TABLE public.bid_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE,
  deal_id uuid REFERENCES public.deals(id) ON DELETE CASCADE,
  estimate_item_id uuid REFERENCES public.estimate_items(id) ON DELETE SET NULL,
  trade text NOT NULL,
  subject text NOT NULL,
  scope text NOT NULL,
  questions text NOT NULL,
  attachments jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (project_id IS NOT NULL OR deal_id IS NOT NULL)
);

CREATE TABLE public.bid_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.bid_requests(id) ON DELETE CASCADE,
  vendor_id uuid NOT NULL,
  vendor_name text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('sending','sent','opened','responded','delivery_failed')),
  sent_at timestamptz,
  opened_at timestamptz,
  responded_at timestamptz,
  response text,
  UNIQUE (request_id, vendor_id)
);

ALTER TABLE public.rfi_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bid_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bid_invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rfi_templates, public.bid_requests, public.bid_invitations FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.rfi_templates, public.bid_requests, public.bid_invitations TO service_role;
CREATE INDEX bid_requests_project_idx ON public.bid_requests(project_id);
CREATE INDEX bid_requests_deal_idx ON public.bid_requests(deal_id);
