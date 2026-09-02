// Server functions for creating orders + Stripe embedded checkout sessions.
// Replaces the old `create-order` Deno edge function.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  type StripeEnv,
  createStripeClient,
  getStripeErrorMessage,
} from "@/lib/stripe.server";

type CheckoutResult = { orderId: string; clientSecret: string } | { error: string };

// Shared: open a Stripe embedded checkout session for a given order row and
// return the client_secret + order id.
async function openEmbeddedCheckout(params: {
  env: StripeEnv;
  orderId: string;
  serviceName: string;
  amountUsd: number;
  returnUrl: string;
  userEmail?: string;
  userId: string;
}): Promise<{ clientSecret: string }> {
  const stripe = createStripeClient(params.env);
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    ui_mode: "embedded_page",
    return_url: params.returnUrl,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          product_data: { name: params.serviceName },
          unit_amount: Math.round(params.amountUsd * 100),
        },
      },
    ],
    payment_intent_data: { description: params.serviceName },
    metadata: { order_id: params.orderId, user_id: params.userId },
    ...(params.userEmail && { customer_email: params.userEmail }),
  });
  return { clientSecret: session.client_secret ?? "" };
}

// (A) Create a brand-new order row AND its checkout session.
// Mirrors the old create-order edge function's "no draft_order_id" branch.
export const createOrderAndCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      deal_id: string;
      service_id: string;
      vendor_id?: string | null;
      plan_model_id?: string | null;
      amount: number;
      design_choice?: string | null;
      order_details?: Record<string, unknown>;
      line_items?: Array<{ label: string; amount: number }>;
      return_url: string;
      environment: StripeEnv;
    }) => {
      if (!data.deal_id || !data.service_id || typeof data.amount !== "number") {
        throw new Error("Missing required fields");
      }
      if (data.amount <= 0) throw new Error("Amount must be > 0");
      return data;
    },
  )
  .handler(async ({ data, context }): Promise<CheckoutResult> => {
    const { supabase, userId, claims } = context;
    try {
      const { data: service, error: sErr } = await supabase
        .from("services")
        .select("id, name, fulfillment")
        .eq("id", data.service_id)
        .single();
      if (sErr || !service) throw new Error("Service not found");

      const { data: inserted, error: oErr } = await supabase
        .from("orders")
        .insert({
          owner_id: userId,
          deal_id: data.deal_id,
          service_id: data.service_id,
          vendor_id: data.vendor_id ?? null,
          plan_model_id: data.plan_model_id ?? null,
          design_choice: data.design_choice ?? null,
          amount: data.amount,
          total: data.amount,
          line_items: (data.line_items ?? []) as any,
          order_details: (data.order_details ?? {}) as any,
          status: "Pending Payment",
          fulfillment: service.fulfillment,
        })
        .select("id")
        .single();
      if (oErr || !inserted) throw new Error(oErr?.message ?? "Could not create order");

      const { clientSecret } = await openEmbeddedCheckout({
        env: data.environment,
        orderId: inserted.id,
        serviceName: service.name,
        amountUsd: data.amount,
        returnUrl: data.return_url,
        userEmail: (claims as { email?: string } | null)?.email,
        userId,
      });

      return { orderId: inserted.id, clientSecret };
    } catch (error) {
      return { error: getStripeErrorMessage(error) };
    }
  });

// (B) Promote an existing DRAFT order row (created by Foreman) and open checkout.
// Mirrors the old create-order edge function's "draft_order_id" branch.
export const promoteDraftAndCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: { draft_order_id: string; return_url: string; environment: StripeEnv }) => {
      if (!data.draft_order_id) throw new Error("draft_order_id required");
      return data;
    },
  )
  .handler(async ({ data, context }): Promise<CheckoutResult> => {
    const { supabase, userId, claims } = context;
    try {
      const { data: draft, error: dErr } = await supabase
        .from("orders")
        .select("id, deal_id, owner_id, total, services:service_id(name, fulfillment)")
        .eq("id", data.draft_order_id)
        .single();
      if (dErr || !draft) throw new Error("Draft order not found");
      if (draft.owner_id !== userId) throw new Error("Not authorized for this order");

      const svc = draft.services as { name: string; fulfillment: string } | null;
      const serviceName = svc?.name ?? "Service";
      const amount = Number(draft.total) || 0;
      if (amount <= 0) throw new Error("Order has no payable amount");

      const { error: uErr } = await supabase
        .from("orders")
        .update({
          status: "Pending Payment",
          amount,
          fulfillment: svc?.fulfillment ?? null,
        })
        .eq("id", draft.id);
      if (uErr) throw uErr;

      const { clientSecret } = await openEmbeddedCheckout({
        env: data.environment,
        orderId: draft.id,
        serviceName,
        amountUsd: amount,
        returnUrl: data.return_url,
        userEmail: (claims as { email?: string } | null)?.email,
        userId,
      });

      return { orderId: draft.id, clientSecret };
    } catch (error) {
      return { error: getStripeErrorMessage(error) };
    }
  });
