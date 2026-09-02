
ALTER TABLE public.estimates ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.touch_estimates_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_estimates_touch_updated_at ON public.estimates;
CREATE TRIGGER trg_estimates_touch_updated_at
BEFORE UPDATE ON public.estimates
FOR EACH ROW EXECUTE FUNCTION public.touch_estimates_updated_at();

CREATE OR REPLACE FUNCTION public.touch_estimate_on_item_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  UPDATE public.estimates SET updated_at = now() WHERE id = COALESCE(NEW.estimate_id, OLD.estimate_id);
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_estimate_items_touch_estimate ON public.estimate_items;
CREATE TRIGGER trg_estimate_items_touch_estimate
AFTER INSERT OR UPDATE OR DELETE ON public.estimate_items
FOR EACH ROW EXECUTE FUNCTION public.touch_estimate_on_item_change();
