import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MODEL } from "@/lib/ai-model";
import { reportAiError } from "@/lib/ai-error";
import { kindLabel, type PremiumReview } from "@/lib/compliance";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

const ReviewInput = z.object({ companyId: z.string().uuid() });

const REVIEW_TOOL = {
  name: "emit_premium_review",
  description:
    "Emit one plain-language review per insurance policy or license, judging the annual premium and coverage limit against typical market ranges for that policy type, state, and contractor profile.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["reviews"],
    properties: {
      reviews: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id", "verdict", "headline", "detail", "market_range", "ask_your_broker"],
          properties: {
            id: { type: "string", description: "The policy id given in the input list." },
            verdict: {
              type: "string",
              enum: ["in_line", "possibly_overpaying", "under_covered", "unclear"],
            },
            headline: { type: "string", description: "One short sentence, no jargon." },
            detail: {
              type: "string",
              description: "Two or three sentences explaining the judgement in plain English.",
            },
            market_range: {
              type: ["string", "null"],
              description: "Typical annual premium range for this profile, e.g. '$4,000–$7,500'.",
            },
            ask_your_broker: {
              type: "array",
              items: { type: "string" },
              description: "Up to three concrete questions to put to a broker.",
            },
          },
        },
      },
    },
  },
} as const;

const SYSTEM = `You review construction contractors' insurance and licensing costs.

- Judge each policy's annual premium and coverage limit against typical US market ranges for that policy type, the company's state, its trade focus, and its size.
- Write for a busy builder: short, plain sentences. No insurance jargon, no markdown, no tables.
- If a policy is missing the premium, the limit, or the state, say so honestly and return the "unclear" verdict rather than guessing.
- Never invent a carrier quote or a precise saving. Ranges only.
- Always answer through the provided tool, with exactly one review per policy id given.`;

/**
 * Foreman's yearly premium check. Compares every tracked policy's cost and
 * coverage against market ranges and stores the verdict on the policy row.
 */
export const reviewCompliancePremiums = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => ReviewInput.parse(input))
  .handler(async ({ data, context }) => {
    const apiKey = process.env['ANTHROPIC_API_KEY'];
    if (!apiKey) throw new Error("Missing ANTHROPIC_API_KEY");

    const { data: company, error: cErr } = await context.supabase
      .from("companies")
      .select("id, name, state, city, trade_focus, year_founded, bid_limit")
      .eq("id", data.companyId)
      .maybeSingle();
    if (cErr) throw new Error(cErr.message);
    if (!company) throw new Error("Company not found");

    const { data: items, error: iErr } = await context.supabase
      .from("company_compliance_items")
      .select("id, kind, label, carrier, coverage_limit, annual_premium, effective_on, expires_on")
      .eq("company_id", data.companyId);
    if (iErr) throw new Error(iErr.message);

    const policies = (items ?? []).filter((i) => i.annual_premium != null || i.coverage_limit != null);
    if (policies.length === 0) {
      throw new Error("Add a policy with a premium or coverage limit first, then Foreman can review it.");
    }

    const payload = {
      company: {
        state: company.state,
        city: company.city,
        trade_focus: company.trade_focus,
        year_founded: company.year_founded,
        bid_limit: company.bid_limit,
      },
      policies: policies.map((p) => ({
        id: p.id,
        type: kindLabel(p.kind),
        name: p.label,
        carrier: p.carrier,
        coverage_limit: p.coverage_limit,
        annual_premium: p.annual_premium,
        effective_on: p.effective_on,
        expires_on: p.expires_on,
      })),
    };

    const res = await fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 4096,
        system: SYSTEM,
        tools: [REVIEW_TOOL],
        tool_choice: { type: "tool", name: REVIEW_TOOL.name },
        messages: [
          {
            role: "user",
            content: `Review these policies for the company below.\n\n${JSON.stringify(payload, null, 2)}`,
          },
        ],
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(reportAiError("compliance-review", res.status, text, "The premium review"));
    }

    const json = (await res.json()) as {
      content: Array<{ type: string; name?: string; input?: unknown }>;
    };
    const toolUse = json.content.find((c) => c.type === "tool_use" && c.name === REVIEW_TOOL.name);
    const reviews = ((toolUse?.input as { reviews?: Array<PremiumReview & { id: string }> })?.reviews ?? []);
    if (reviews.length === 0) throw new Error("Foreman could not complete the review — try again.");

    const reviewedAt = new Date().toISOString();
    for (const r of reviews) {
      const { id, ...review } = r;
      await context.supabase
        .from("company_compliance_items")
        .update({ review: review as never, reviewed_at: reviewedAt })
        .eq("id", id)
        .eq("company_id", data.companyId);
    }

    return { reviewed: reviews.length, reviewedAt };
  });
