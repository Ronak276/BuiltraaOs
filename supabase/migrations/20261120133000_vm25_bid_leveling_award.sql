-- Preserve the awarded line total to cents when a fixed quote is divided by quantity.
ALTER TABLE public.estimate_items ALTER COLUMN unit_cost TYPE numeric(28,12);

ALTER TABLE public.bid_invitations
  ADD COLUMN bid_amount numeric(14,2) CHECK (bid_amount > 0),
  ADD COLUMN lead_time_days integer CHECK (lead_time_days BETWEEN 0 AND 3650);

ALTER TABLE public.bid_requests
  ADD COLUMN awarded_invitation_id uuid REFERENCES public.bid_invitations(id) ON DELETE SET NULL,
  ADD COLUMN awarded_task_id uuid REFERENCES public.schedule_tasks(id) ON DELETE SET NULL,
  ADD COLUMN awarded_at timestamptz;

CREATE FUNCTION public.award_trade_bid(
  p_company_id uuid, p_request_id uuid, p_invitation_id uuid, p_task_id uuid
) RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  bid_request public.bid_requests%ROWTYPE;
  bid public.bid_invitations%ROWTYPE;
  line public.estimate_items%ROWTYPE;
  task_schedule public.schedules%ROWTYPE;
BEGIN
  SELECT * INTO bid_request FROM public.bid_requests
    WHERE id = p_request_id AND company_id = p_company_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Bid request is unavailable.'; END IF;
  IF bid_request.awarded_at IS NOT NULL THEN
    IF bid_request.awarded_invitation_id = p_invitation_id AND bid_request.awarded_task_id = p_task_id THEN RETURN; END IF;
    RAISE EXCEPTION 'This request has already been awarded.';
  END IF;

  SELECT * INTO bid FROM public.bid_invitations
    WHERE id = p_invitation_id AND request_id = p_request_id AND status = 'responded' AND bid_amount IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Select a submitted bid with a price.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.company_vendors WHERE id = bid.vendor_id AND company_id = p_company_id) THEN
    RAISE EXCEPTION 'The winning vendor is unavailable.';
  END IF;

  SELECT * INTO line FROM public.estimate_items WHERE id = bid_request.estimate_item_id FOR UPDATE;
  IF NOT FOUND OR line.quantity IS NULL OR line.quantity <= 0 THEN
    RAISE EXCEPTION 'The linked estimate line needs a positive quantity.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.estimates e WHERE e.id = line.estimate_id AND
    (e.project_id = bid_request.project_id OR
      (e.project_id IS NULL AND e.deal_id = bid_request.deal_id))) THEN
    RAISE EXCEPTION 'The estimate line is no longer linked to this project or deal.';
  END IF;

  SELECT s.* INTO task_schedule FROM public.schedules s
    JOIN public.schedule_tasks t ON t.schedule_id = s.id WHERE t.id = p_task_id FOR UPDATE OF t, s;
  IF NOT FOUND OR NOT COALESCE(
    task_schedule.project_id = bid_request.project_id OR
    (task_schedule.project_id IS NULL AND
      (task_schedule.estimate_id = line.estimate_id OR task_schedule.deal_id = bid_request.deal_id)),
    false
  ) THEN
    RAISE EXCEPTION 'Choose a task from the bid request project or deal.';
  END IF;

  UPDATE public.estimate_items SET vendor_id = bid.vendor_id, unit_cost = round(bid.bid_amount::numeric(28,12) / line.quantity, 12)
    WHERE id = line.id;
  UPDATE public.schedule_tasks SET assignee_kind = 'vendor', assignee_member_id = bid.vendor_id, amount = bid.bid_amount
    WHERE id = p_task_id;
  UPDATE public.bid_requests SET awarded_invitation_id = bid.id, awarded_task_id = p_task_id, awarded_at = now()
    WHERE id = p_request_id;
END;
$$;

REVOKE ALL ON FUNCTION public.award_trade_bid(uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.award_trade_bid(uuid, uuid, uuid, uuid) TO service_role;
