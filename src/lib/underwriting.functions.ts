import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MODEL } from "@/lib/ai-model";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

const DealIdInput = z.object({ dealId: z.string().uuid() });

type DealRow = {
  id: string;
  owner_id: string;
  address: string | null;
  city: string | null;
  state: string | null;
  apn: string | null;
  zoning_code: string | null;
  zoning_summary: string | null;
  lot_size_sf: number | null;
  max_buildable_sf: number | null;
  arv_estimate: number | null;
  arv_basis: string | null;
  strategy: string | null;
  status: string | null;
  decision: string | null;
  risk_flags: unknown;
  feasibility_data: unknown;
  proforma_confirmed: boolean;
};

async function loadDealAndEstimate(supabase: any, dealId: string) {
  const { data: deal, error } = await supabase
    .from("deals")
    .select(
      "id, owner_id, address, city, state, apn, zoning_code, zoning_summary, lot_size_sf, max_buildable_sf, arv_estimate, arv_basis, strategy, status, decision, risk_flags, feasibility_data, proforma_confirmed",
    )
    .eq("id", dealId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!deal) throw new Error("Deal not found");

  const { data: estimate } = await supabase
    .from("estimates")
    .select("id, name, status, estimate_type, params, tax_pct, margin_pct, notes")
    .eq("deal_id", dealId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let total: number | null = null;
  if (estimate?.id) {
    const { data: items } = await supabase
      .from("estimate_items")
      .select("quantity, unit_cost, markup_pct")
      .eq("estimate_id", estimate.id);
    if (items && items.length > 0) {
      const markedUp = items.reduce((sum: number, it: { quantity: number | null; unit_cost: number | null; markup_pct: number | null }) => {
        const q = Number(it.quantity ?? 0);
        const u = Number(it.unit_cost ?? 0);
        const m = 1 + Number(it.markup_pct ?? 0) / 100;
        return sum + q * u * m;
      }, 0);
      const tax = markedUp * (Number((estimate as any).tax_pct || 0) / 100);
      const margin = (markedUp + tax) * (Number((estimate as any).margin_pct || 0) / 100);
      total = Math.round(markedUp + tax + margin);
    } else if ((estimate as any).params) {
      const p = (estimate as any).params as Record<string, unknown>;
      total = Number(p.total_cost || p.totalCost || p.grand_total || p.grandTotal || p.build_cost || 0) || null;
    }
  }

  return { deal: deal as DealRow, estimate, estimateTotal: total };
}

function buildContextPayload(deal: DealRow, estimate: unknown, estimateTotal: number | null) {
  return JSON.stringify(
    {
      property: {
        address: deal.address,
        city: deal.city,
        state: deal.state,
        apn: deal.apn,
        zoning_code: deal.zoning_code,
        zoning_summary: deal.zoning_summary,
        lot_size_sf: deal.lot_size_sf,
        max_buildable_sf: deal.max_buildable_sf,
      },
      underwriting: {
        arv_estimate: deal.arv_estimate,
        arv_basis: deal.arv_basis,
        strategy: deal.strategy,
        stage: deal.status,
        decision: deal.decision,
        risk_flags: deal.risk_flags,
      },
      proforma: estimate
        ? {
            name: (estimate as { name?: string }).name,
            status: (estimate as { status?: string }).status,
            type: (estimate as { estimate_type?: string }).estimate_type,
            params: (estimate as { params?: unknown }).params,
            tax_pct: (estimate as { tax_pct?: number }).tax_pct,
            margin_pct: (estimate as { margin_pct?: number }).margin_pct,
            notes: (estimate as { notes?: string }).notes,
            total_cost: estimateTotal,
            confirmed: deal.proforma_confirmed,
          }
        : null,
      feasibility: deal.feasibility_data,
    },
    null,
    2,
  );
}

async function callAnthropicForcedTool(opts: {
  apiKey: string;
  system: string;
  userText: string;
  tool: { name: string; description: string; input_schema: Record<string, unknown> };
}) {
  const res = await fetch(ANTHROPIC_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": opts.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 4096,
      system: opts.system,
      tools: [opts.tool],
      tool_choice: { type: "tool", name: opts.tool.name },
      messages: [{ role: "user", content: opts.userText }],
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Anthropic ${res.status}: ${text}`);
  }
  const json = (await res.json()) as {
    content: Array<{ type: string; name?: string; input?: unknown }>;
  };
  const toolUse = json.content.find((c) => c.type === "tool_use" && c.name === opts.tool.name);
  if (!toolUse || !toolUse.input) throw new Error("Model did not return the expected tool call");
  return toolUse.input as Record<string, unknown>;
}

/* =============================== DEVELOPMENT MEMO =============================== */

const MEMO_TOOL = {
  name: "submit_development_memo",
  description: "Submit a structured investment / development memo for this real-estate development deal.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: [
      "headline",
      "deal_summary",
      "strategy",
      "sources_and_uses",
      "returns",
      "risks",
      "recommendation",
    ],
    properties: {
      headline: { type: "string", description: "One-line headline for the deal." },
      deal_summary: { type: "string", description: "2–4 sentence plain-English summary of the property and opportunity." },
      strategy: { type: "string", description: "Recommended build strategy and why." },
      sources_and_uses: {
        type: "object",
        additionalProperties: false,
        required: ["sources", "uses"],
        properties: {
          sources: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["label", "amount"],
              properties: {
                label: { type: "string" },
                amount: { type: "number" },
                note: { type: "string" },
              },
            },
          },
          uses: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["label", "amount"],
              properties: {
                label: { type: "string" },
                amount: { type: "number" },
                note: { type: "string" },
              },
            },
          },
        },
      },
      returns: {
        type: "object",
        additionalProperties: false,
        required: ["metrics", "narrative"],
        properties: {
          metrics: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["label", "value"],
              properties: {
                label: { type: "string" },
                value: { type: "string", description: "Formatted value (e.g. '18.5%', '$245,000')." },
              },
            },
          },
          narrative: { type: "string" },
        },
      },
      risks: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["title", "description", "mitigation"],
          properties: {
            title: { type: "string" },
            description: { type: "string" },
            mitigation: { type: "string" },
            severity: { type: "string", enum: ["low", "medium", "high"] },
          },
        },
      },
      recommendation: {
        type: "object",
        additionalProperties: false,
        required: ["call", "rationale"],
        properties: {
          call: { type: "string", enum: ["GO", "NO-GO", "HOLD"] },
          rationale: { type: "string" },
        },
      },
    },
  },
} as const;

export const generateDevelopmentMemo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => DealIdInput.parse(input))
  .handler(async ({ data, context }) => {
    const { getClaudeApiKey } = await import("@/lib/ai-config.server");
    const apiKey = await getClaudeApiKey({ userId: context.userId });
    if (!apiKey) throw new Error("Missing Claude API key. Please configure it in Settings -> Integrations -> AI.");

    const { deal, estimate, estimateTotal } = await loadDealAndEstimate(context.supabase, data.dealId);

    const memo = await callAnthropicForcedTool({
      apiKey,
      system:
        "You are an experienced real-estate development underwriter writing investment memos for first-time landowners and capital partners. Be concise, concrete, and grounded only in the supplied data. Do NOT browse the web. If a field is missing, say 'Not provided' rather than inventing it. Always submit your output via the provided tool.",
      userText:
        "Write a Development Memo for the following deal. Use only the data below.\n\n" +
        buildContextPayload(deal, estimate, estimateTotal),
      tool: MEMO_TOOL as unknown as { name: string; description: string; input_schema: Record<string, unknown> },
    });

    const payload = {
      ...memo,
      generated_at: new Date().toISOString(),
      model: MODEL,
    };

    const { error: updateErr } = await context.supabase
      .from("deals")
      .update({ dev_memo: payload })
      .eq("id", data.dealId);
    if (updateErr) throw new Error(updateErr.message);

    return payload;
  });

/* =============================== PITCH DECK OUTLINE =============================== */

const DECK_TOOL = {
  name: "submit_pitch_deck_outline",
  description: "Submit a capital-partner pitch deck OUTLINE as an ordered array of slides for a real-estate development opportunity.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["slides"],
    properties: {
      slides: {
        type: "array",
        minItems: 8,
        maxItems: 14,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["title", "bullets"],
          properties: {
            title: { type: "string" },
            bullets: {
              type: "array",
              minItems: 2,
              maxItems: 6,
              items: { type: "string" },
            },
          },
        },
      },
    },
  },
} as const;

export const generatePitchDeckOutline = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => DealIdInput.parse(input))
  .handler(async ({ data, context }) => {
    const { getClaudeApiKey } = await import("@/lib/ai-config.server");
    const apiKey = await getClaudeApiKey({ userId: context.userId });
    if (!apiKey) throw new Error("Missing Claude API key. Please configure it in Settings -> Integrations -> AI.");

    const { deal, estimate, estimateTotal } = await loadDealAndEstimate(context.supabase, data.dealId);
    if (!deal.proforma_confirmed) {
      throw new Error("Pro-forma must be confirmed before generating a pitch deck.");
    }
    if (!estimate) {
      throw new Error("This deal does not have a linked Developer Estimate (pro-forma) yet.");
    }

    const out = await callAnthropicForcedTool({
      apiKey,
      system:
        "You are a real-estate developer preparing a CAPITAL PARTNER pitch deck OUTLINE — content only, not designed slides. Use only the data provided. Do NOT browse the web. Cover: cover slide, opportunity, market & location, the property & zoning, the plan / strategy, sources & uses, returns & projections, risks & mitigants, team & execution, timeline, ask, and a clear next-step / call-to-action. Keep each slide to 2–6 short bullets. Always submit your output via the provided tool.",
      userText:
        "Generate a slide-by-slide pitch deck outline from the confirmed pro-forma below.\n\n" +
        buildContextPayload(deal, estimate, estimateTotal),
      tool: DECK_TOOL as unknown as { name: string; description: string; input_schema: Record<string, unknown> },
    });

    const payload = {
      ...out,
      generated_at: new Date().toISOString(),
      model: MODEL,
    };

    const { error: updateErr } = await context.supabase
      .from("deals")
      .update({ pitch_deck: payload })
      .eq("id", data.dealId);
    if (updateErr) throw new Error(updateErr.message);

    return payload;
  });
