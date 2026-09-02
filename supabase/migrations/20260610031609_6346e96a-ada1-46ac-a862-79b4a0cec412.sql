
-- orders: align with new spec
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS design_choice text,
  ADD COLUMN IF NOT EXISTS order_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS pipedrive_synced boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS eta text NOT NULL DEFAULT '~48 hours',
  ADD COLUMN IF NOT EXISTS stripe_session_id text,
  ADD COLUMN IF NOT EXISTS fulfillment text,
  ADD COLUMN IF NOT EXISTS fulfilled_at timestamptz;

ALTER TABLE public.orders ADD CONSTRAINT orders_status_check
  CHECK (status = ANY (ARRAY['draft','pending_payment','paid','cancelled','Ordered','In Progress','Delivered']));

-- deals: document vault
ALTER TABLE public.deals
  ADD COLUMN IF NOT EXISTS documents jsonb NOT NULL DEFAULT '[]'::jsonb;
