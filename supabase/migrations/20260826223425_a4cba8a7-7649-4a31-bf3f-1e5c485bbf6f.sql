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