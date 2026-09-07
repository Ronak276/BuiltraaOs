import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MODEL } from "@/lib/ai-model";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

// ---------- Draw schedule generator (Foreman) ----------

const DRAW_TOOL = {
  name: "emit_draw_schedule",
  description: "Emit a payment draw schedule for the construction estimate.",
  input_schema: {
    type: "object",
    properties: {
      draws: {
        type: "array",
        items: {
          type: "object",
          properties: {
            number: { type: "number" },
            name: { type: "string" },
            milestone: { type: "string" },
            percent: { type: "number" },
            amount: { type: "number" },
            target_week: { type: "number" },
            description: { type: "string" },
          },
          required: ["number", "name", "milestone", "percent", "amount", "description"],
        },
      },
      notes: { type: "string" },
    },
    required: ["draws"],
  },
} as const;

export const generateDrawSchedule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ estimateId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { getClaudeApiKey } = await import("@/lib/ai-config.server");
    const apiKey = await getClaudeApiKey({ userId: context.userId });
    if (!apiKey) throw new Error("Missing Claude API key. Please configure it in Settings -> Integrations -> AI.");

    const { supabase } = context;
    const { data: estimate, error: estErr } = await supabase
      .from("estimates")
      .select("*")
      .eq("id", data.estimateId)
      .single();
    if (estErr || !estimate) throw new Error(estErr?.message ?? "Estimate not found");

    const { data: items } = await supabase
      .from("estimate_items")
      .select("category_name, description, quantity, unit_cost, markup_pct")
      .eq("estimate_id", data.estimateId);

    const subtotal = (items ?? []).reduce(
      (s, i) => s + Number(i.quantity) * Number(i.unit_cost) * (1 + Number((i as { markup_pct?: number }).markup_pct ?? 0) / 100),
      0,
    );
    const tax = subtotal * (Number(estimate.tax_pct ?? 0) / 100);
    const margin = (subtotal + tax) * (Number(estimate.margin_pct ?? 0) / 100);
    const total = subtotal + tax + margin;

    const catTotals: Record<string, number> = {};
    for (const i of items ?? []) {
      const key = (i.category_name as string) ?? "Uncategorized";
      catTotals[key] = (catTotals[key] ?? 0) +
        Number(i.quantity) * Number(i.unit_cost) *
        (1 + Number((i as { markup_pct?: number }).markup_pct ?? 0) / 100);
    }

    const SYSTEM = `You are Foreman, a senior construction project manager. Produce a clean residential construction DRAW SCHEDULE (lender-friendly, milestone-based) that totals exactly the estimate total. Use 6-10 draws aligned to standard SFR construction sequence: 1) Deposit / Mobilization, 2) Foundation complete, 3) Framing complete (dry-in), 4) Rough mechanicals (plumbing/electrical/HVAC), 5) Drywall & insulation, 6) Interior finishes (cabinets/counters/paint), 7) Flooring & tile, 8) Final/punch & CO. Round nicely, ensure percentages sum to 100 and amounts sum to total. Provide target_week assuming a typical SFR build duration. You MUST call emit_draw_schedule.`;

    const userPrompt = `Estimate total: $${total.toFixed(2)}
Project: ${estimate.name}
Category totals (marked-up):
${Object.entries(catTotals).map(([k, v]) => `- ${k}: $${v.toFixed(2)}`).join("\n")}

${estimate.schedule_notes ? `Project schedule notes: ${estimate.schedule_notes}` : "No specific schedule provided — assume a standard 6-9 month SFR build."}

Call emit_draw_schedule now.`;

    const res = await fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 2000,
        system: SYSTEM,
        tools: [DRAW_TOOL],
        tool_choice: { type: "tool", name: DRAW_TOOL.name },
        messages: [{ role: "user", content: userPrompt }],
      }),
    });
    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Foreman error ${res.status}: ${errBody.slice(0, 300)}`);
    }
    const json = (await res.json()) as { content: Array<{ type: string; name?: string; input?: unknown }> };
    const emit = json.content.find((b) => b.type === "tool_use" && b.name === "emit_draw_schedule");
    if (!emit?.input) throw new Error("Foreman returned no schedule");
    type DrawItem = {
      number: number;
      name: string;
      milestone: string;
      percent: number;
      amount: number;
      target_week?: number;
      description: string;
    };
    const schedule = emit.input as { draws: DrawItem[]; notes?: string };

    await supabase
      .from("estimates")
      .update({ draw_schedule: schedule as never })
      .eq("id", data.estimateId);

    return schedule;
  });



// ---------- Signature requests ----------

function randomToken(len = 40) {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, len);
}

export const createSignatureRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({
      estimateId: z.string().uuid(),
      recipientKind: z.enum(["client", "internal"]),
      recipientName: z.string().min(1).max(200),
      recipientEmail: z.string().email().max(255),
      message: z.string().max(2000).optional(),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const token = randomToken(40);

    const { data: row, error } = await supabase
      .from("estimate_signatures")
      .insert({
        estimate_id: data.estimateId,
        owner_id: userId,
        recipient_kind: data.recipientKind,
        recipient_name: data.recipientName,
        recipient_email: data.recipientEmail,
        message: data.message ?? null,
        token,
        status: "pending",
      } as never)
      .select()
      .single();
    if (error) throw new Error(error.message);

    // Best-effort email via Resend connector
    const lovableKey = process.env.LOVABLE_API_KEY;
    const resendKey = process.env.RESEND_API_KEY;
    const origin = process.env.PUBLIC_APP_ORIGIN ?? "";
    const signUrl = `${origin}/sign/${token}`;
    let emailed = false;
    let emailError: string | null = null;
    if (lovableKey && resendKey) {
      try {
        const { data: estimate } = await supabase
          .from("estimates").select("name").eq("id", data.estimateId).single();
        const subject = data.recipientKind === "client"
          ? `Estimate ready to review${estimate?.name ? ` — ${estimate.name}` : ""}`
          : `Approval requested${estimate?.name ? ` — ${estimate.name}` : ""}`;
        const intro = data.recipientKind === "client"
          ? `You've been sent an estimate to review and sign.`
          : `An estimate is ready for your approval.`;
        const html = `
          <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px;color:#111">
            <h2 style="margin:0 0 16px">${subject}</h2>
            <p>${intro}</p>
            ${data.message ? `<p style="white-space:pre-wrap;background:#f7f7f7;padding:12px;border-radius:6px">${escapeHtml(data.message)}</p>` : ""}
            <p style="margin:24px 0">
              <a href="${signUrl}" style="background:#111;color:#fff;text-decoration:none;padding:12px 18px;border-radius:6px;display:inline-block">
                ${data.recipientKind === "client" ? "Review & sign" : "Review & approve"}
              </a>
            </p>
            <p style="font-size:12px;color:#666">Or copy this link: ${signUrl}</p>
          </div>`;
        const r = await fetch("https://connector-gateway.lovable.dev/resend/emails", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${lovableKey}`,
            "X-Connection-Api-Key": resendKey,
          },
          body: JSON.stringify({
            from: "Estimates <onboarding@resend.dev>",
            to: [data.recipientEmail],
            subject,
            html,
          }),
        });
        if (!r.ok) {
          emailError = `Resend ${r.status}: ${(await r.text()).slice(0, 200)}`;
        } else {
          emailed = true;
          await supabase
            .from("estimate_signatures")
            .update({ status: "sent", email_sent_at: new Date().toISOString() } as never)
            .eq("id", (row as { id: string }).id);
        }
      } catch (e) {
        emailError = e instanceof Error ? e.message : String(e);
      }
    }

    return { id: (row as { id: string }).id, token, signUrl, emailed, emailError };
  });

export const revokeSignatureRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await context.supabase
      .from("estimate_signatures")
      .update({ status: "revoked" } as never)
      .eq("id", data.id);
    return { ok: true };
  });

// ---------- Public sign-by-token (no auth) ----------

export const getSignatureRequestByToken = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => z.object({ token: z.string().min(20).max(80) }).parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: req, error } = await supabaseAdmin
      .from("estimate_signatures")
      .select("*")
      .eq("token", data.token)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!req) throw new Error("Signature request not found");

    const r = req as Record<string, unknown>;
    if (r.status === "pending") {
      await supabaseAdmin
        .from("estimate_signatures")
        .update({ status: "viewed", viewed_at: new Date().toISOString() } as never)
        .eq("id", r.id as string);
    } else if (r.status === "sent") {
      await supabaseAdmin
        .from("estimate_signatures")
        .update({ status: "viewed", viewed_at: new Date().toISOString() } as never)
        .eq("id", r.id as string);
    }

    const { data: estimate } = await supabaseAdmin
      .from("estimates")
      .select("id, name, tax_pct, margin_pct, terms_and_conditions, draw_schedule, created_at")
      .eq("id", r.estimate_id as string)
      .single();

    const { data: items } = await supabaseAdmin
      .from("estimate_items")
      .select("category_name, category, description, details, quantity, unit, unit_cost, markup_pct, line_type, sort_order")
      .eq("estimate_id", r.estimate_id as string)
      .order("sort_order");

    return {
      request: {
        id: String(r.id ?? ""),
        recipient_kind: String(r.recipient_kind ?? "") as "client" | "internal",
        recipient_name: String(r.recipient_name ?? ""),
        recipient_email: String(r.recipient_email ?? ""),
        message: r.message ? String(r.message) : null,
        status: String(r.status ?? ""),
        signed_at: r.signed_at ? String(r.signed_at) : null,
        signed_name: r.signed_name ? String(r.signed_name) : null,
        decision: r.decision ? String(r.decision) : null,
      },
      estimate,
      items: items ?? [],
    };
  });


export const submitSignature = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    z.object({
      token: z.string().min(20).max(80),
      signed_name: z.string().min(1).max(200),
      signature_data_url: z.string().min(20).max(500_000),
      decision: z.enum(["approved", "rejected"]).optional(),
      decision_notes: z.string().max(2000).optional(),
    }).parse(input),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: req } = await supabaseAdmin
      .from("estimate_signatures")
      .select("id, recipient_kind, status")
      .eq("token", data.token)
      .maybeSingle();
    if (!req) throw new Error("Signature request not found");
    const r = req as { id: string; recipient_kind: "client" | "internal"; status: string };
    if (r.status === "signed" || r.status === "declined" || r.status === "revoked") {
      throw new Error(`This request is already ${r.status}.`);
    }
    const isInternal = r.recipient_kind === "internal";
    const status = isInternal
      ? data.decision === "rejected" ? "declined" : "signed"
      : "signed";

    const { error } = await supabaseAdmin
      .from("estimate_signatures")
      .update({
        status,
        signed_name: data.signed_name,
        signature_data_url: data.signature_data_url,
        signed_at: new Date().toISOString(),
        decision: isInternal ? (data.decision ?? "approved") : null,
        decision_notes: data.decision_notes ?? null,
      } as never)
      .eq("id", r.id);
    if (error) throw new Error(error.message);
    return { ok: true, status };
  });

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
