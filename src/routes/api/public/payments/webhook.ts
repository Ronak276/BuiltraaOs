// Stripe webhook receiver. Public route — verifies signature per request.
// On checkout.session.completed, marks the order paid + records session id.
// The existing `fulfill-order` edge function still runs (from the return page)
// to preserve Pipedrive sync + deliver-order fan-out.
import { createFileRoute } from "@tanstack/react-router";
import { type StripeEnv, verifyWebhook } from "@/lib/stripe.server";

let _supabase: any = null;
async function getSupabase() {
  if (_supabase) return _supabase;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  _supabase = supabaseAdmin;
  return _supabase;
}

async function handleCheckoutCompleted(session: any) {
  const orderId = session?.metadata?.order_id;
  if (!orderId) {
    console.warn("[stripe webhook] checkout.session.completed missing order_id metadata");
    return;
  }
  const supabase = await getSupabase();
  const { error } = await supabase
    .from("orders")
    .update({
      status: "Ordered",
      stripe_session_id: session.id,
    })
    .eq("id", orderId);
  if (error) console.error("[stripe webhook] order update failed", error);
}

async function handleCheckoutExpired(session: any) {
  const orderId = session?.metadata?.order_id;
  if (!orderId) return;
  const supabase = await getSupabase();
  await supabase
    .from("orders")
    .update({ status: "cancelled" })
    .eq("id", orderId)
    .in("status", ["pending_payment", "Pending Payment"]);
}

async function handle(req: Request, env: StripeEnv) {
  const event = await verifyWebhook(req, env);
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      await handleCheckoutCompleted(event.data.object);
      break;
    case "checkout.session.expired":
    case "checkout.session.async_payment_failed":
      await handleCheckoutExpired(event.data.object);
      break;
    default:
      console.log("[stripe webhook] unhandled", event.type);
  }
}

export const Route = createFileRoute("/api/public/payments/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rawEnv = new URL(request.url).searchParams.get("env");
        if (rawEnv !== "sandbox" && rawEnv !== "live") {
          console.error("[stripe webhook] invalid env:", rawEnv);
          return Response.json({ received: true, ignored: "invalid env" });
        }
        try {
          await handle(request, rawEnv);
          return Response.json({ received: true });
        } catch (e) {
          console.error("[stripe webhook] error", e);
          return new Response("Webhook error", { status: 400 });
        }
      },
    },
  },
});
