ALTER TABLE public.company_contacts
  ADD COLUMN customer_status text NOT NULL DEFAULT 'active' CHECK (customer_status IN ('active', 'inactive')),
  ADD COLUMN related_contacts jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(related_contacts) = 'array'),
  ADD COLUMN primary_contact_id uuid,
  ADD COLUMN linked_project_ids uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN primary_location_id uuid REFERENCES public.company_contact_locations(id) ON DELETE SET NULL;

ALTER TABLE public.company_contact_locations ALTER COLUMN label SET DEFAULT 'Location';
UPDATE public.company_contact_locations SET label = 'Location' WHERE lower(btrim(label)) = 'primary';

CREATE FUNCTION public.validate_customer_profile() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.primary_location_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.company_contact_locations l WHERE l.id = NEW.primary_location_id AND l.contact_id = NEW.id
  ) THEN RAISE EXCEPTION 'The primary location must belong to this customer.'; END IF;
  IF NEW.primary_contact_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(NEW.related_contacts) p WHERE p->>'id' = NEW.primary_contact_id::text
  ) THEN RAISE EXCEPTION 'The primary contact must belong to this customer.'; END IF;
  IF TG_OP = 'INSERT' AND NEW.contact_type IN ('client','prospect') THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(coalesce(NEW.company_id, NEW.owner_id)::text, 0));
    IF EXISTS (
      SELECT 1 FROM public.company_contacts c
      WHERE (c.company_id = NEW.company_id OR (c.company_id IS NULL AND NEW.company_id IS NULL AND c.owner_id = NEW.owner_id))
        AND c.contact_type IN ('client','prospect')
        AND (
          (nullif(lower(btrim(NEW.email)), '') IS NOT NULL AND lower(btrim(c.email)) = lower(btrim(NEW.email)))
          OR (lower(btrim(c.name)) = lower(btrim(NEW.name)) AND lower(btrim(coalesce(c.company_name,''))) = lower(btrim(coalesce(NEW.company_name,''))))
        )
    ) THEN RAISE EXCEPTION 'A matching customer already exists.' USING ERRCODE = '23505'; END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER validate_customer_profile
BEFORE INSERT OR UPDATE OF primary_location_id, primary_contact_id, related_contacts ON public.company_contacts
FOR EACH ROW EXECUTE FUNCTION public.validate_customer_profile();
