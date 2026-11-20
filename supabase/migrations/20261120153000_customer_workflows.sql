ALTER TABLE public.deals ADD COLUMN customer_id uuid REFERENCES public.company_contacts(id) ON DELETE SET NULL;
CREATE INDEX deals_customer_id_idx ON public.deals(customer_id);

UPDATE public.deals d SET customer_id = (
  SELECT c.id FROM public.company_contacts c WHERE c.deal_id = d.id AND c.contact_type IN ('client', 'prospect')
  ORDER BY c.created_at, c.id LIMIT 1
)
WHERE 1 = (SELECT count(*) FROM public.company_contacts c WHERE c.deal_id = d.id AND c.contact_type IN ('client', 'prospect'));

CREATE FUNCTION public.check_deal_customer() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.customer_id IS NOT DISTINCT FROM OLD.customer_id AND NEW.owner_id = OLD.owner_id THEN RETURN NEW; END IF;
  IF NEW.customer_id IS NOT NULL AND auth.uid() IS NOT NULL
    AND NOT public.cu_workspace_permission(NEW.owner_id, 'edit') THEN
    RAISE EXCEPTION 'Customer linking requires deal edit permission.';
  END IF;
  IF NEW.customer_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.company_contacts c
    WHERE c.id = NEW.customer_id AND c.contact_type IN ('client', 'prospect')
      AND c.owner_id IN (SELECT public.workspace_user_ids(NEW.owner_id))
  ) THEN RAISE EXCEPTION 'Choose a customer from this workspace.'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER check_deal_customer BEFORE INSERT OR UPDATE OF customer_id, owner_id ON public.deals
FOR EACH ROW EXECUTE FUNCTION public.check_deal_customer();

CREATE FUNCTION public.record_customer_finance_activity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  linked_deal uuid;
  customer uuid;
  event_type text;
  event_title text;
  row_data jsonb := to_jsonb(NEW);
BEGIN
  IF TG_TABLE_NAME = 'estimates' THEN
    linked_deal := NEW.deal_id;
    IF linked_deal IS NULL AND NEW.project_id IS NOT NULL THEN
      SELECT coalesce(p.deal_id, p.source_deal_id) INTO linked_deal FROM public.projects p WHERE p.id = NEW.project_id;
    END IF;
    event_type := 'estimate';
    event_title := 'Estimate created';
  ELSIF TG_TABLE_NAME = 'funding_draws' THEN
    SELECT f.deal_id INTO linked_deal FROM public.project_funding f WHERE f.id = NEW.funding_id;
    event_type := 'draw';
    IF TG_OP = 'INSERT' THEN event_title := 'Draw created';
    ELSIF NEW.status IS DISTINCT FROM OLD.status THEN event_title := 'Draw status changed';
    ELSE RETURN NEW;
    END IF;
  END IF;
  SELECT d.customer_id INTO customer FROM public.deals d WHERE d.id = linked_deal;
  IF customer IS NOT NULL THEN
    INSERT INTO public.company_contact_activity (contact_id, owner_id, activity_type, title, details)
    VALUES (customer, NEW.owner_id, event_type, event_title, coalesce(row_data->>'name', row_data->>'description'));
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER record_customer_estimate AFTER INSERT ON public.estimates
FOR EACH ROW EXECUTE FUNCTION public.record_customer_finance_activity();
CREATE TRIGGER record_customer_draw AFTER INSERT OR UPDATE OF status ON public.funding_draws
FOR EACH ROW EXECUTE FUNCTION public.record_customer_finance_activity();

CREATE TABLE public.customer_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id uuid NOT NULL REFERENCES public.deals(id) ON DELETE RESTRICT,
  owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
  reference text NOT NULL CHECK (length(trim(reference)) > 0),
  total numeric(14,2) NOT NULL CHECK (total > 0),
  amount_paid numeric(14,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0 AND amount_paid <= total),
  issued_on date NOT NULL DEFAULT current_date,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (deal_id, reference)
);
ALTER TABLE public.customer_invoices ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.customer_invoices TO authenticated;
GRANT ALL ON public.customer_invoices TO service_role;
CREATE POLICY customer_invoice_read ON public.customer_invoices
FOR SELECT TO authenticated
USING (deal_id IN (
  SELECT d.id FROM public.deals AS d
  JOIN public.company_contacts AS c ON c.id = d.customer_id
));

CREATE POLICY customer_invoice_create ON public.customer_invoices
FOR INSERT TO authenticated
WITH CHECK (owner_id = auth.uid() AND deal_id IN (
  SELECT d.id FROM public.deals AS d
  JOIN public.company_contacts AS c ON c.id = d.customer_id
  WHERE public.cu_workspace_permission(d.owner_id, 'edit')
));

CREATE POLICY customer_invoice_edit ON public.customer_invoices
FOR UPDATE TO authenticated
USING (deal_id IN (
  SELECT d.id FROM public.deals AS d
  JOIN public.company_contacts AS c ON c.id = d.customer_id
  WHERE public.cu_workspace_permission(d.owner_id, 'edit')
))
WITH CHECK (deal_id IN (
  SELECT d.id FROM public.deals AS d
  JOIN public.company_contacts AS c ON c.id = d.customer_id
  WHERE public.cu_workspace_permission(d.owner_id, 'edit')
));

CREATE FUNCTION public.record_customer_invoice_activity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  customer uuid;
  action text;
BEGIN
  IF TG_OP = 'INSERT' THEN action := 'Invoice issued';
  ELSIF OLD.amount_paid IS DISTINCT FROM NEW.amount_paid THEN action := 'Invoice payment updated';
  ELSE RETURN NEW;
  END IF;
  SELECT customer_id INTO customer FROM public.deals WHERE id = NEW.deal_id;
  IF customer IS NOT NULL THEN
    INSERT INTO public.company_contact_activity (contact_id, owner_id, activity_type, title, details)
    VALUES (customer, coalesce(auth.uid(), NEW.owner_id), 'invoice', action, NEW.reference);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER record_customer_invoice AFTER INSERT OR UPDATE OF amount_paid ON public.customer_invoices
FOR EACH ROW EXECUTE FUNCTION public.record_customer_invoice_activity();

CREATE FUNCTION public.create_customer_from_agreement(target_deal uuid, customer_name text, customer_email text)
RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  deal public.deals%ROWTYPE;
  workspace uuid;
  created_customer uuid;
BEGIN
  SELECT * INTO deal FROM public.deals WHERE id = target_deal FOR UPDATE;
  IF NOT FOUND OR NOT public.cu_workspace_permission(deal.owner_id, 'edit') THEN
    RAISE EXCEPTION 'Deal is unavailable.';
  END IF;
  IF deal.customer_id IS NOT NULL THEN RAISE EXCEPTION 'This deal already has a customer.'; END IF;
  IF nullif(trim(customer_name), '') IS NULL THEN RAISE EXCEPTION 'Customer name is required.'; END IF;
  IF nullif(trim(customer_email), '') IS NOT NULL AND trim(customer_email) !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Enter a valid customer email.';
  END IF;
  SELECT c.id INTO workspace FROM public.companies c WHERE c.owner_id = deal.owner_id OR EXISTS (
    SELECT 1 FROM public.company_members m WHERE m.company_id = c.id AND m.user_id = deal.owner_id AND m.status = 'active'
  ) ORDER BY (c.owner_id = deal.owner_id) DESC, c.id LIMIT 1;
  IF nullif(trim(customer_email), '') IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.company_contacts c WHERE c.company_id IS NOT DISTINCT FROM workspace AND lower(c.email) = lower(trim(customer_email))
  ) THEN RAISE EXCEPTION 'A customer with this email already exists.'; END IF;
  INSERT INTO public.company_contacts (name, email, company_id, owner_id, contact_type)
  VALUES (trim(customer_name), nullif(trim(customer_email), ''), workspace, auth.uid(), 'client')
  RETURNING id INTO created_customer;
  UPDATE public.deals SET customer_id = created_customer WHERE id = target_deal;
  RETURN created_customer;
END;
$$;
REVOKE ALL ON FUNCTION public.create_customer_from_agreement(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_customer_from_agreement(uuid, text, text) TO authenticated;
