
CREATE TABLE public.services (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name text NOT NULL,
  category text NOT NULL,
  type text NOT NULL CHECK (type IN ('buildos','vendor')),
  base_price numeric NOT NULL DEFAULT 0,
  price_unit text NOT NULL DEFAULT 'flat' CHECK (price_unit IN ('flat','per_sf')),
  description text,
  fulfillment text NOT NULL CHECK (fulfillment IN ('offshore_team','vendor')),
  pre_dev_stage int NOT NULL,
  is_conditional boolean NOT NULL DEFAULT false,
  includes_permit_ai boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.services TO authenticated;
GRANT ALL ON public.services TO service_role;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Services readable by authenticated" ON public.services FOR SELECT TO authenticated USING (true);
CREATE TRIGGER trg_services_updated_at BEFORE UPDATE ON public.services FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.plan_models (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name text NOT NULL,
  beds int NOT NULL,
  baths numeric NOT NULL,
  sqft int NOT NULL,
  flat_price numeric NOT NULL,
  description text,
  image_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.plan_models TO authenticated;
GRANT ALL ON public.plan_models TO service_role;
ALTER TABLE public.plan_models ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Plan models readable by authenticated" ON public.plan_models FOR SELECT TO authenticated USING (true);
CREATE TRIGGER trg_plan_models_updated_at BEFORE UPDATE ON public.plan_models FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.vendors (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name text NOT NULL,
  category text NOT NULL CHECK (category IN ('survey','geotech','environmental')),
  service_area text,
  city text,
  state text,
  rating numeric,
  blurb text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.vendors TO authenticated;
GRANT ALL ON public.vendors TO service_role;
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Vendors readable by authenticated" ON public.vendors FOR SELECT TO authenticated USING (true);
CREATE TRIGGER trg_vendors_updated_at BEFORE UPDATE ON public.vendors FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
