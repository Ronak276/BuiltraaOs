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