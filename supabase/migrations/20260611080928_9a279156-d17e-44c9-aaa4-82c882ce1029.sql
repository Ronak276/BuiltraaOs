
-- Add active toggle to services
ALTER TABLE public.services ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

-- Platform defaults (per user)
CREATE TABLE IF NOT EXISTS public.platform_defaults (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  hard_cost_per_sf numeric NOT NULL DEFAULT 90,
  soft_cost_pct numeric NOT NULL DEFAULT 12,
  contingency_pct numeric NOT NULL DEFAULT 10,
  developer_fee_pct numeric NOT NULL DEFAULT 5,
  default_deposit_pct numeric NOT NULL DEFAULT 30,
  material_split_first numeric NOT NULL DEFAULT 50,
  material_split_second numeric NOT NULL DEFAULT 50,
  vendor_net_terms_days integer NOT NULL DEFAULT 15,
  draw_funding_lag_days integer NOT NULL DEFAULT 7,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.platform_defaults TO authenticated;
GRANT ALL ON public.platform_defaults TO service_role;
ALTER TABLE public.platform_defaults ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage own defaults" ON public.platform_defaults
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TRIGGER platform_defaults_touch BEFORE UPDATE ON public.platform_defaults
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
