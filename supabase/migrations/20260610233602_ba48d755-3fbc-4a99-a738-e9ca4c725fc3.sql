
ALTER TABLE public.estimates
  ADD COLUMN IF NOT EXISTS terms_and_conditions TEXT,
  ADD COLUMN IF NOT EXISTS draw_schedule JSONB,
  ADD COLUMN IF NOT EXISTS schedule_notes TEXT;

CREATE TABLE IF NOT EXISTS public.estimate_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  estimate_id UUID NOT NULL REFERENCES public.estimates(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT,
  size_bytes BIGINT,
  category TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.estimate_files TO authenticated;
GRANT ALL ON public.estimate_files TO service_role;
ALTER TABLE public.estimate_files ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners manage estimate files" ON public.estimate_files
  FOR ALL TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE TABLE IF NOT EXISTS public.estimate_signatures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  estimate_id UUID NOT NULL REFERENCES public.estimates(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_kind TEXT NOT NULL CHECK (recipient_kind IN ('client','internal')),
  recipient_name TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  message TEXT,
  token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','viewed','signed','declined','revoked')),
  signed_name TEXT,
  signed_at TIMESTAMPTZ,
  signed_ip TEXT,
  signature_data_url TEXT,
  decision TEXT CHECK (decision IN ('approved','rejected')),
  decision_notes TEXT,
  email_sent_at TIMESTAMPTZ,
  viewed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS estimate_signatures_estimate_idx ON public.estimate_signatures(estimate_id);
CREATE INDEX IF NOT EXISTS estimate_signatures_token_idx ON public.estimate_signatures(token);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.estimate_signatures TO authenticated;
GRANT ALL ON public.estimate_signatures TO service_role;
ALTER TABLE public.estimate_signatures ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners manage signatures" ON public.estimate_signatures
  FOR ALL TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

CREATE TRIGGER trg_estimate_signatures_touch_updated_at
BEFORE UPDATE ON public.estimate_signatures
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
