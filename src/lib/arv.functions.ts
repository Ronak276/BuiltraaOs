import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  WEB_SEARCH_TOOL,
  WEB_FETCH_TOOL,
  callAnthropicWithPauseTurns,
  callAnthropicNonStreaming,
} from "@/lib/foreman-feasibility";

/**
 * Platform ARV (tier "b" in CLAUDE.md): a free, web-grounded comparable-sales
 * pass that runs AFTER the user states what they intend to build. Initial
 * feasibility never produces ARV; this is the separate step.
 *
 * Model/web-tool coupling matches foreman-feasibility.ts (sonnet-4-5 +
 * web_search_20250305 / web_fetch_20250910) — do not fold onto the shared
 * MODEL constant without re-verifying web tooling.
 */
const ARV_MODEL = "claude-sonnet-4-5";

const Input = z.object({ dealId: z.string().uuid() });

const ARV_TOOL = {
  name: "emit_arv",
  description:
    "Emit the after-repair / as-completed value (ARV) for the subject build program, derived from recent comparable sales you actually retrieved.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["arv_estimate", "confidence", "basis", "methodology", "comps"],
    properties: {
      arv_estimate: { type: "number", description: "Point-estimate ARV in USD." },
      arv_low: { type: ["number", "null"] },
      arv_high: { type: ["number", "null"] },
      price_per_sf: { type: ["number", "null"], description: "Concluded $/finished SF." },
      confidence: { type: "string", enum: ["high", "medium", "low"] },
      basis: { type: "string", description: "1-2 sentence plain-English basis for the number." },
      methodology: { type: "string", description: "How the comps were selected and adjusted." },
      market_notes: { type: ["string", "null"] },
      comps: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["address", "sale_price", "living_sf", "price_per_sf"],
          properties: {
            address: { type: "string" },
            sale_price: { type: ["number", "null"] },
            sale_date: { type: ["string", "null"] },
            living_sf: { type: ["number", "null"] },
            price_per_sf: { type: ["number", "null"] },
            beds: { type: ["number", "null"] },
            baths: { type: ["number", "null"] },
            distance_note: { type: ["string", "null"] },
            adjustment_note: { type: ["string", "null"] },
            source_url: { type: ["string", "null"] },
          },
        },
      },
      risks: { type: "array", items: { type: "string" } },
    },
  },
} as const;

const SYSTEM = `You are Foreman's appraisal broker. You estimate the as-completed value (ARV) of a NEW build on a specific parcel.

Method, in order:
1. Use web_search / web_fetch to find RECENT closed sales (ideally last 12 months, never older than 24 months) of homes comparable to the subject BUILD PROGRAM — same submarket, similar finished square footage, bed/bath count, story count, and finish level. Prefer county property appraiser / MLS-syndicated records over listing-site estimates.
2. Compute $/finished SF for each comp, adjust for size, age, finish level, pool, and waterfront/location differences, then conclude a supported $/SF for the subject and multiply by the subject's finished living SF.
3. Never invent a comp, a sale price, or a URL. Only report comps you actually retrieved. If you cannot retrieve enough comps, emit fewer comps, say so in methodology, and set confidence "low".
4. This is the free platform ARV, not the paid $750 feasibility report. Do not produce a full development pro-forma, scenario matrix, or hold/go recommendation.

Finish by calling emit_arv exactly once. Write in plain, confident, non-hyped language.`;

function fmtProgram(subject: unknown): string {
  const sp = (subject ?? {}) as Record<string, { value?: unknown } | undefined>;
  const v = (k: string) => {
    const raw = sp[k];
    const val = raw && typeof raw === "object" ? raw.value : raw;
    return val == null || val === "" ? null : val;
  };
  const parts = [
    ["Product type", v("product_type")],
    ["Finished living SF", v("finished_living_sf")],
    ["Gross construction SF", v("gross_construction_sf")],
    ["Bedrooms", v("bedrooms")],
    ["Bathrooms", v("bathrooms")],
    ["Stories", v("stories")],
    ["Pool", v("has_pool")],
    ["Finish level", v("finish_level")],
  ].filter(([, val]) => val != null);
  return parts.map(([k, val]) => `- ${k}: ${String(val)}`).join("\n");
}

export const runPlatformArv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => Input.parse(data))
  .handler(async ({ data, context }) => {
    const { getClaudeApiKey } = await import("@/lib/ai-config.server");
    const apiKey = await getClaudeApiKey({ userId: context.userId });
    if (!apiKey) throw new Error("ARV engine is not configured (missing Claude API key). Please configure it in Settings -> Integrations -> AI.");

    const { supabase } = context;
    const { data: deal, error } = await supabase
      .from("deals")
      .select(
        "id, address, city, state, apn, zoning_code, lot_size_sf, max_buildable_sf, subject_program, strategy",
      )
      .eq("id", data.dealId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!deal) throw new Error("Deal not found");

    const program = fmtProgram((deal as { subject_program?: unknown }).subject_program);
    if (!program) throw new Error("Add the build details first — ARV needs to know what you're building.");

    const userText = [
      `Subject parcel: ${[deal.address, deal.city, deal.state].filter(Boolean).join(", ")}`,
      deal.apn ? `Parcel ID: ${deal.apn}` : null,
      deal.zoning_code ? `Zoning: ${deal.zoning_code}` : null,
      deal.lot_size_sf ? `Lot size: ${deal.lot_size_sf} SF` : null,
      "",
      "Planned build program:",
      program,
      "",
      "Research recent comparable sales and emit the ARV.",
    ]
      .filter((l) => l !== null)
      .join("\n");

    const body = {
      model: ARV_MODEL,
      max_tokens: 8192,
      system: SYSTEM,
      tools: [WEB_SEARCH_TOOL, WEB_FETCH_TOOL, ARV_TOOL],
      messages: [{ role: "user", content: userText }],
    } as Record<string, unknown>;

    const response = (await callAnthropicWithPauseTurns(apiKey, body)) as {
      content?: Array<{ type: string; name?: string; input?: unknown; text?: string }>;
      stop_reason?: string;
    };

    const findToolUse = (content: unknown) =>
      Array.isArray(content)
        ? (content as Array<{ type: string; name?: string; input?: unknown }>).find(
            (b) => b.type === "tool_use" && b.name === ARV_TOOL.name,
          )
        : undefined;

    let toolUse = findToolUse(response.content);

    // Forced-emit fallback: the model researched but ran out of room before
    // calling the tool. Re-ask using only its own textual findings.
    if (!toolUse) {
      const textBlocks = (response.content ?? []).filter(
        (b) => b.type === "text" && typeof b.text === "string",
      );
      const forced = (await callAnthropicNonStreaming(apiKey, {
        model: ARV_MODEL,
        max_tokens: 4096,
        system: SYSTEM,
        tools: [ARV_TOOL],
        tool_choice: { type: "tool", name: ARV_TOOL.name },
        messages: [
          { role: "user", content: userText },
          {
            role: "assistant",
            content: textBlocks.length > 0 ? textBlocks : "(No comps were retrieved.)",
          },
          {
            role: "user",
            content:
              "Call emit_arv now using ONLY the comps and findings you stated above. Do not invent comps or URLs. If you retrieved nothing usable, set confidence to \"low\" and say so in methodology.",
          },
        ],
      })) as { content?: Array<{ type: string; name?: string; input?: unknown }> };
      toolUse = findToolUse(forced.content);
    }

    if (!toolUse?.input) throw new Error("Foreman could not complete the ARV research. Try again.");

    const payload = toolUse.input as Record<string, unknown>;
    const arv = Math.round(Number(payload.arv_estimate) || 0);
    if (!arv || arv <= 0) throw new Error("Foreman could not land on a supportable value for this program.");

    const assumptions = {
      ...payload,
      arv_estimate: arv,
      generated_at: new Date().toISOString(),
      generated_by: "foreman_platform_arv",
      model: ARV_MODEL,
    };

    const { error: upErr } = await supabase
      .from("deals")
      .update({
        arv_estimate: arv,
        arv_basis: String(payload.basis ?? "Platform ARV from recent comparable sales."),
        arv_status: "verified",
        arv_assumptions: assumptions,
      } as never)
      .eq("id", data.dealId);
    if (upErr) throw new Error(upErr.message);

    return {
      arv_estimate: arv,
      basis: String(payload.basis ?? ""),
      methodology: String(payload.methodology ?? ""),
      confidence: String(payload.confidence ?? "medium"),
      price_per_sf: payload.price_per_sf == null ? null : Number(payload.price_per_sf),
      arv_low: payload.arv_low == null ? null : Number(payload.arv_low),
      arv_high: payload.arv_high == null ? null : Number(payload.arv_high),
      market_notes: (payload.market_notes as string | null) ?? null,
      risks: (Array.isArray(payload.risks) ? payload.risks : []).map((r) => String(r)),
      comps: (Array.isArray(payload.comps) ? payload.comps : []).map((c) => {
        const r = (c ?? {}) as Record<string, unknown>;
        const n = (k: string) => (r[k] == null ? null : Number(r[k]));
        const s = (k: string) => (r[k] == null ? null : String(r[k]));
        return {
          address: String(r.address ?? ""),
          sale_price: n("sale_price"),
          sale_date: s("sale_date"),
          living_sf: n("living_sf"),
          price_per_sf: n("price_per_sf"),
          beds: n("beds"),
          baths: n("baths"),
          distance_note: s("distance_note"),
          adjustment_note: s("adjustment_note"),
          source_url: s("source_url"),
        };
      }),
    };
  });
