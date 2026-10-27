import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MODEL } from "@/lib/ai-model";
import {
  planDraws,
  planDrawsWithCustomPercentages,
  PLANNER_DEFAULTS,
  addDays,
  type PlannerItem,
  type PlannerTask,
  type VendorTerms,
  type PlannerDefaults,
  type CustomPercentageDrawTarget,
} from "@/lib/draw-planner";
import { sendEmail } from "@/lib/email.service";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

// ---------- Draw schedule generator (computed, Foreman narrates) ----------

/**
 * Foreman may only NAME and EXPLAIN the draws. Amounts, dates and terms
 * sources are computed from the estimate, the build schedule and vendor
 * payment terms — the model cannot change them.
 */
const DRAW_TOOL = {
  name: "emit_draw_labels",
  description:
    "Name and explain each pre-computed draw. Do not change any amount or date.",
  input_schema: {
    type: "object",
    properties: {
      draws: {
        type: "array",
        items: {
          type: "object",
          properties: {
            number: { type: "number" },
            name: { type: "string", description: "Short draw name, e.g. 'Foundation & long-lead windows'" },
            milestone: { type: "string", description: "The construction milestone this draw covers" },
            description: { type: "string", description: "One line explaining why this money is needed by this date" },
          },
          required: ["number", "name", "milestone", "description"],
        },
      },
      notes: { type: "string" },
    },
    required: ["draws"],
  },
} as const;

export const generateDrawSchedule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        estimateId: z.string().uuid(),
        customDraws: z
          .array(
            z.object({
              name: z.string(),
              milestone: z.string(),
              percent: z.number(),
            }),
          )
          .optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: estimate, error: estErr } = await supabaseAdmin
      .from("estimates")
      .select("*")
      .eq("id", data.estimateId)
      .single();
    if (estErr || !estimate) throw new Error(estErr?.message ?? "Estimate not found");

    const { data: rawItems, error: itemsErr } = await (supabaseAdmin as any)
      .from("estimate_items")
      .select("id, category_name, description, line_type, quantity, unit_cost, markup_pct, vendor_id")
      .eq("estimate_id", data.estimateId);
    if (itemsErr) {
      console.error("[generateDrawSchedule] items query error:", itemsErr);
    }
    const items: PlannerItem[] = (rawItems ?? []).map((it: any) => ({
      id: it.id,
      category_name: it.category_name,
      description: it.description,
      line_type: it.line_type,
      quantity: Number(it.quantity) || 0,
      unit_cost: Number(it.unit_cost) || 0,
      markup_pct: Number(it.markup_pct) || 0,
      vendor_id: it.vendor_id ?? null,
    }));

    if (!items.length) throw new Error("Add estimate lines before generating a draw schedule.");

    // Build schedule linked to this estimate (or to the same deal).
    let scheduleQuery = supabaseAdmin.from("schedules").select("id, start_date").limit(1);
    scheduleQuery = estimate.deal_id
      ? scheduleQuery.or(`estimate_id.eq.${data.estimateId},deal_id.eq.${estimate.deal_id}`)
      : scheduleQuery.eq("estimate_id", data.estimateId);
    const { data: schedules } = await scheduleQuery;
    const schedule = schedules?.[0] ?? null;

    let tasks: PlannerTask[] = [];
    if (schedule) {
      const { data: t } = await supabaseAdmin
        .from("schedule_tasks")
        .select("id, phase, name, task_type, start_date, end_date")
        .eq("schedule_id", schedule.id)
        .order("sort_order");
      tasks = (t ?? []) as PlannerTask[];
    }

    // Fallback: If no build schedule or no tasks exist yet, synthesize standard residential phases
    if (!tasks.length) {
      const baseDate = schedule?.start_date || new Date().toISOString().slice(0, 10);
      const phaseTemplates = [
        { phase: "SITE PREP", name: "Site Prep & Mobilization", offsetDays: 0, duration: 14 },
        { phase: "FOUNDATION", name: "Foundation & Slab Pour", offsetDays: 14, duration: 28 },
        { phase: "FRAMING", name: "Framing & Roof Structure", offsetDays: 42, duration: 35 },
        { phase: "DRY-IN", name: "Dry-In, Windows & Exterior Doors", offsetDays: 77, duration: 21 },
        { phase: "MEP ROUGH-IN", name: "Rough Mechanicals, Electrical & Plumbing", offsetDays: 98, duration: 28 },
        { phase: "INSULATION/DRYWALL", name: "Insulation & Drywall Hanging", offsetDays: 126, duration: 21 },
        { phase: "INTERIOR FINISHES", name: "Cabinets, Trim, Paint & Finishes", offsetDays: 147, duration: 35 },
        { phase: "EXTERIOR/FINAL", name: "Flooring, Exterior & Final Inspections", offsetDays: 182, duration: 21 },
      ];
      tasks = phaseTemplates.map((pt, i) => ({
        id: `synth-task-${i}`,
        phase: pt.phase,
        name: pt.name,
        task_type: "build",
        start_date: addDays(baseDate, pt.offsetDays),
        end_date: addDays(baseDate, pt.offsetDays + pt.duration),
      }));
    }

    const { data: legacyVendorRows } = await supabaseAdmin
      .from("vendors")
      .select("id, name");
    const vendorMap = new Map<string, VendorTerms>();
    for (const vendor of legacyVendorRows ?? []) {
      vendorMap.set(vendor.id, {
        id: vendor.id,
        name: vendor.name,
        deposit_pct: null,
        net_days: null,
      });
    }

    // Vendor directory rows may exist only in company_vendors, while their
    // payment policy is also mirrored in vendor_compliance app_settings.
    const { data: companyVendorRows } = await (supabaseAdmin as any)
      .from("company_vendors")
      .select("*");
    for (const vendor of companyVendorRows ?? []) {
      const existing = vendorMap.get(vendor.id);
      vendorMap.set(vendor.id, {
        id: vendor.id,
        name: vendor.name || existing?.name || "Vendor",
        deposit_pct: vendor.deposit_pct ?? existing?.deposit_pct ?? null,
        net_days: vendor.net_days ?? existing?.net_days ?? null,
      });
    }

    const { data: complianceRows } = await (supabaseAdmin as any)
      .from("app_settings")
      .select("key, value")
      .like("key", "vendor_compliance:%");
    for (const row of complianceRows ?? []) {
      try {
        const compliance = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
        const vendorId = compliance?.vendor_id || row.key.replace("vendor_compliance:", "");
        if (!vendorId) continue;
        const existing = vendorMap.get(vendorId);
        vendorMap.set(vendorId, {
          id: vendorId,
          name: compliance.name || compliance.vendor_name || existing?.name || "Vendor",
          deposit_pct: compliance.deposit_pct ?? existing?.deposit_pct ?? null,
          net_days: compliance.net_days ?? existing?.net_days ?? null,
        });
      } catch {
        // Ignore malformed legacy compliance records; other vendor sources remain usable.
      }
    }
    const vendors = [...vendorMap.values()];

    const { data: defRow } = await supabaseAdmin
      .from("platform_defaults")
      .select("material_lead_days, vendor_net_terms_days, material_split_first, draw_funding_lag_days")
      .eq("user_id", userId)
      .maybeSingle();
    const defaults: PlannerDefaults = {
      materialLeadDays: Number(defRow?.material_lead_days ?? PLANNER_DEFAULTS.materialLeadDays),
      vendorNetDays: Number(defRow?.vendor_net_terms_days ?? PLANNER_DEFAULTS.vendorNetDays),
      materialDepositPct: Number(defRow?.material_split_first ?? PLANNER_DEFAULTS.materialDepositPct),
      drawFundingLagDays: Number(defRow?.draw_funding_lag_days ?? PLANNER_DEFAULTS.drawFundingLagDays),
    };

    const plan = data.customDraws?.length
      ? planDrawsWithCustomPercentages(items as PlannerItem[], tasks, vendors, data.customDraws, defaults)
      : planDraws(items as PlannerItem[], tasks, vendors, defaults);
    if (!plan.draws.length) throw new Error("No fundable cost lines found on this estimate.");

    // Foreman names the draws — amounts and dates stay exactly as computed.
    let labels: Record<number, { name: string; milestone: string; description: string }> = {};
    let notes: string | undefined;
    const apiKey = process.env['ANTHROPIC_API_KEY'];
    if (apiKey) {
      const SYSTEM = `You are Foreman, a senior construction project manager. You are given a draw schedule that has ALREADY been computed from the estimate lines, the build schedule dates and vendor payment terms. Your only job is to name each draw and write one plain-language line explaining what it covers and why the money is needed by that date. Never restate or alter amounts, percentages or dates. Call out long-lead material money that sits in an earlier draw than the work it belongs to. No markdown tables, no dividers. You MUST call emit_draw_labels.`;

      const userPrompt = `Project: ${estimate.name}
Total: $${plan.total.toFixed(2)}
${estimate.schedule_notes ? `Schedule notes: ${estimate.schedule_notes}\n` : ""}
Computed draws:
${plan.draws
  .map(
    (d) =>
      `#${d.number} request ${d.requestDate}, money needed by ${d.neededByDate}, $${d.amount.toFixed(0)} (${d.percent.toFixed(1)}%), phases: ${d.milestone}\n  lines: ${d.lines
        .slice(0, 12)
        .map((l) => `${l.label} [${l.kind}, ${l.termsNote}]`)
        .join("; ")}`,
  )
  .join("\n")}

Call emit_draw_labels now.`;

      try {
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
        if (res.ok) {
          const json = (await res.json()) as {
            content: Array<{ type: string; name?: string; input?: unknown }>;
          };
          const emit = json.content.find(
            (b) => b.type === "tool_use" && b.name === DRAW_TOOL.name,
          );
          const out = emit?.input as
            | { draws?: Array<{ number: number; name: string; milestone: string; description: string }>; notes?: string }
            | undefined;
          for (const d of out?.draws ?? []) {
            labels[d.number] = { name: d.name, milestone: d.milestone, description: d.description };
          }
          notes = out?.notes;
        }
      } catch {
        labels = {};
      }
    }

    const draws = plan.draws.map((d) => {
      const l = labels[d.number];
      return {
        number: d.number,
        name: l?.name || d.name,
        milestone: l?.milestone || d.milestone,
        description: [l?.description, d.description].filter(Boolean).join(" "),
        percent: Number(d.percent.toFixed(2)),
        amount: Number(d.amount.toFixed(2)),
        request_date: d.requestDate,
        needed_by_date: d.neededByDate,
        terms_source: d.termsSource,
        vendor_terms_count: d.vendorTermsCount,
        assumed_terms_count: d.assumedTermsCount,
        lines: d.lines.map((r) => ({
          item_id: r.itemId,
          label: r.label,
          phase: r.phase,
          kind: r.kind,
          amount: Number(r.amount.toFixed(2)),
          due_date: r.dueDate,
          vendor_name: r.vendorName,
          terms_source: r.termsSource,
          terms_note: r.termsNote,
        })),
      };
    });

    const stored = {
      draws,
      notes,
      total: Number(plan.total.toFixed(2)),
      max_self_funded: Number(plan.maxSelfFunded.toFixed(2)),
      max_self_funded_date: plan.maxSelfFundedDate,
      exposure_draw_number: plan.exposureDrawNumber,
      missing_terms_vendors: plan.missingTermsVendors,
      generated_at: new Date().toISOString(),
    };

    await supabaseAdmin
      .from("estimates")
      .update({ draw_schedule: stored as never })
      .eq("id", data.estimateId);

    return stored;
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
      clientOrigin: z.string().optional(),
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

    // Resolve Origin
    let origin = data.clientOrigin || process.env.PUBLIC_APP_ORIGIN || process.env.VITE_APP_URL || "";
    if (!origin) origin = "http://localhost:8081";
    origin = origin.replace(/\/+$/, "");
    const signUrl = `${origin}/sign/${token}`;

    let emailed = false;
    let emailError: string | null = null;
    let previewUrl: string | undefined = undefined;

    try {
      const { data: estimate } = await supabase
        .from("estimates")
        .select("name")
        .eq("id", data.estimateId)
        .maybeSingle();

      const estTitle = (estimate as any)?.project_name || estimate?.name || "Construction Estimate";
      const isInternal = data.recipientKind === "internal";
      const subject = isInternal
        ? `[Action Required] Internal Approval Requested: ${estTitle}`
        : `Estimate Ready for Signature — ${estTitle}`;
      const intro = isInternal
        ? `You have been requested as an internal decision maker to review and approve this construction estimate.`
        : `You've been sent an estimate to review and electronically sign.`;
      const actionLabel = isInternal ? "Review & Approve Estimate" : "Review & Sign Estimate";

      const html = `
        <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:580px;margin:auto;padding:28px;color:#18181b;background:#ffffff;border:1px solid #e4e4e7;border-radius:10px">
          <div style="margin-bottom:18px">
            <span style="display:inline-block;padding:3px 8px;font-size:10px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;border-radius:4px;background:#f4f4f5;color:#52525b">
              ${isInternal ? "Internal Approver Request" : "Client Signature Request"}
            </span>
          </div>
          <h2 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#09090b">${escapeHtml(subject)}</h2>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#3f3f46">${intro}</p>
          ${
            data.message
              ? `<div style="margin:16px 0;padding:12px 16px;background:#f8fafc;border-left:4px solid #f59e0b;border-radius:4px;font-size:13px;line-height:1.5;color:#334155;white-space:pre-wrap">${escapeHtml(data.message)}</div>`
              : ""
          }
          <div style="margin:24px 0">
            <a href="${signUrl}" style="background:#0f172a;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 22px;border-radius:6px;display:inline-block">
              ${actionLabel} →
            </a>
          </div>
          <p style="margin:0;font-size:12px;color:#71717a">
            Or copy this direct link into your browser:<br/>
            <a href="${signUrl}" style="color:#2563eb;word-break:break-all">${signUrl}</a>
          </p>
        </div>`;

      const mailRes = await sendEmail({
        to: data.recipientEmail,
        subject,
        html,
      });

      if (mailRes.success) {
        emailed = true;
        previewUrl = mailRes.previewUrl;
        await supabase
          .from("estimate_signatures")
          .update({ status: "sent", email_sent_at: new Date().toISOString() } as never)
          .eq("id", (row as { id: string }).id);
      } else {
        emailError = mailRes.error || "Email delivery failed";
      }
    } catch (e: any) {
      emailError = e instanceof Error ? e.message : String(e);
      console.warn("[createSignatureRequest] Exception during email dispatch:", emailError);
    }

    return { id: (row as { id: string }).id, token, signUrl, emailed, emailError, previewUrl };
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
      .select("id, estimate_id, recipient_kind, status")
      .eq("token", data.token)
      .maybeSingle();
    if (!req) throw new Error("Signature request not found");
    const r = req as { id: string; estimate_id: string; recipient_kind: "client" | "internal"; status: string };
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

    // S15: If approved/signed, convert estimate to approved budget and lock baseline
    if (status === "signed" && r.estimate_id) {
      try {
        await supabaseAdmin
          .from("estimates")
          .update({ status: "approved" })
          .eq("id", r.estimate_id);

        const lockState = {
          is_locked: true,
          is_budget: true,
          locked_at: new Date().toISOString(),
          locked_by_name: data.signed_name,
          approval_source: isInternal ? "internal" : "client",
        };

        await (supabaseAdmin as any).from("app_settings").upsert(
          {
            key: `estimate_lock:${r.estimate_id}`,
            value: JSON.stringify(lockState),
            updated_at: new Date().toISOString(),
          },
          { onConflict: "key" }
        );
      } catch (err) {
        console.error("Failed to convert estimate to locked budget on signature:", err);
      }
    }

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
