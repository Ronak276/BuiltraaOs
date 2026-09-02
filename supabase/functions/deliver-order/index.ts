// deliver-order — internal control: marks order Delivered and attaches a placeholder doc to the deal vault.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const { order_id } = await req.json();
    const { data: order, error } = await supabase
      .from("orders")
      .select("*, services:service_id(name)")
      .eq("id", order_id)
      .single();
    if (error || !order) throw new Error("Order not found");

    await supabase.from("orders").update({ status: "Delivered", fulfilled_at: new Date().toISOString() }).eq("id", order_id);

    if (order.deal_id) {
      const { data: deal } = await supabase
        .from("deals")
        .select("documents")
        .eq("id", order.deal_id)
        .single();
      const docs = Array.isArray(deal?.documents) ? deal!.documents : [];
      const svcName = (order.services as { name: string } | null)?.name ?? "Service";
      docs.push({
        id: crypto.randomUUID(),
        name: `${svcName} — Deliverable (placeholder).pdf`,
        service_id: order.service_id,
        order_id: order.id,
        url: "#",
        added_at: new Date().toISOString(),
      });
      await supabase.from("deals").update({ documents: docs }).eq("id", order.deal_id);
    }

    return new Response(JSON.stringify({ ok: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
