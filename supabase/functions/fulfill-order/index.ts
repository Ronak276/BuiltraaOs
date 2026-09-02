// fulfill-order — verifies Stripe Checkout payment, marks order In Progress, syncs to Pipedrive.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY")!;
    const pipedriveToken = Deno.env.get("PIPEDRIVE_API_TOKEN");

    const authHeader = req.headers.get("Authorization") ?? "";
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const { order_id } = await req.json();
    if (!order_id) throw new Error("order_id required");

    const { data: order, error: oerr } = await supabase
      .from("orders")
      .select("*, services:service_id(name, fulfillment, category, type), vendors:vendor_id(name), deals:deal_id(address, city, state)")
      .eq("id", order_id)
      .single();
    if (oerr || !order) throw new Error("Order not found");

    if (order.status === "In Progress" || order.status === "Delivered") {
      return new Response(JSON.stringify({ ok: true, already: true, order }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Verify Stripe session paid
    if (order.stripe_session_id) {
      const sres = await fetch(`https://api.stripe.com/v1/checkout/sessions/${order.stripe_session_id}`, {
        headers: { Authorization: `Bearer ${stripeKey}` },
      });
      const session = await sres.json();
      if (!sres.ok) throw new Error(session?.error?.message ?? "Stripe lookup failed");
      if (session.payment_status !== "paid") {
        return new Response(JSON.stringify({ ok: false, payment_status: session.payment_status }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    // Sync to Pipedrive
    let pipedrive_synced = false;
    if (pipedriveToken) {
      try {
        const svc = order.services as { name: string; fulfillment: string; category: string; type: string } | null;
        const vnd = order.vendors as { name: string } | null;
        const deal = order.deals as { address: string; city: string | null; state: string | null } | null;

        const title = `${svc?.name ?? "Service"} — ${deal?.address ?? "Deal"}`;
        const value = Number(order.amount) || 0;
        const fullAddr = [deal?.address, deal?.city, deal?.state].filter(Boolean).join(", ");
        const tags = svc?.fulfillment === "offshore_team"
          ? "Routing: OFFSHORE FULFILLMENT TEAM"
          : vnd
            ? `Vendor: ${vnd.name}`
            : "Routing: Vendor TBD";

        const noteBody = [
          `Service: ${svc?.name}`,
          `Property: ${fullAddr}`,
          `Amount: $${value.toLocaleString()}`,
          order.design_choice ? `Design choice: ${order.design_choice}` : null,
          tags,
          `Order details: ${JSON.stringify(order.order_details ?? {}, null, 2)}`,
        ].filter(Boolean).join("\n");

        const dealRes = await fetch(`https://api.pipedrive.com/v1/deals?api_token=${pipedriveToken}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, value, currency: "USD" }),
        });
        const dealJson = await dealRes.json();
        const pdDealId = dealJson?.data?.id;

        if (pdDealId) {
          await fetch(`https://api.pipedrive.com/v1/notes?api_token=${pipedriveToken}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ deal_id: pdDealId, content: noteBody }),
          });
          await fetch(`https://api.pipedrive.com/v1/activities?api_token=${pipedriveToken}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              deal_id: pdDealId,
              subject: `Fulfill: ${svc?.name}`,
              type: "task",
              note: tags,
            }),
          });
          pipedrive_synced = true;
        } else {
          console.error("Pipedrive deal create failed", dealJson);
        }
      } catch (e) {
        console.error("Pipedrive sync error", e);
      }
    }

    const { data: updated } = await supabase
      .from("orders")
      .update({ status: "In Progress", pipedrive_synced })
      .eq("id", order_id)
      .select()
      .single();

    return new Response(JSON.stringify({ ok: true, order: updated }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
