import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { MODEL } from "@/lib/ai-model";
import { reportAiError } from "@/lib/ai-error";
import { kindLabel, normalizeComplianceItem, type PremiumReview, type ComplianceItem } from "@/lib/compliance";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

// Helper to resolve the user's company ID
async function resolveUserCompanyId(userId: string, requestedCompanyId?: string): Promise<string> {
  if (requestedCompanyId) {
    // Verify user owns or is active member of this company
    const { data: owned } = await (supabaseAdmin as any)
      .from("companies")
      .select("id")
      .eq("id", requestedCompanyId)
      .eq("owner_id", userId)
      .maybeSingle();

    if (owned?.id) return owned.id;

    const { data: member } = await (supabaseAdmin as any)
      .from("company_members")
      .select("company_id")
      .eq("company_id", requestedCompanyId)
      .eq("user_id", userId)
      .eq("status", "active")
      .maybeSingle();

    if (member?.company_id) return member.company_id;
  }

  // Fallback: look up user's primary owned company
  const { data: ownedCompanies } = await (supabaseAdmin as any)
    .from("companies")
    .select("id")
    .eq("owner_id", userId)
    .order("created_at", { ascending: false })
    .limit(1);

  if (ownedCompanies?.[0]?.id) return ownedCompanies[0].id;

  // Check company memberships
  const { data: memberRows } = await (supabaseAdmin as any)
    .from("company_members")
    .select("company_id")
    .eq("user_id", userId)
    .eq("status", "active")
    .limit(1);

  if (memberRows?.[0]?.company_id) return memberRows[0].company_id;

  // If no company exists for this user, automatically create a default company profile
  const { data: userProfile } = await (supabaseAdmin as any)
    .from("profiles")
    .select("company, full_name, display_name")
    .eq("id", userId)
    .maybeSingle();

  const defaultName = userProfile?.company?.trim() || "My Company";

  const { data: created, error: createErr } = await (supabaseAdmin as any)
    .from("companies")
    .insert({ owner_id: userId, name: defaultName, work_days: [1, 2, 3, 4, 5] })
    .select()
    .single();

  if (createErr || !created?.id) {
    console.error("[resolveUserCompanyId] Error creating company for user:", createErr);
    throw new Error("Unable to initialize company profile for this user.");
  }

  return created.id;
}

const GetItemsInput = z.object({
  companyId: z.string().uuid().optional(),
});

export const getComplianceItems = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => GetItemsInput.parse(input ?? {}))
  .handler(async ({ data, context }): Promise<{ items: ComplianceItem[]; companyId: string }> => {
    const userId = context.userId;
    const companyId = await resolveUserCompanyId(userId, data.companyId);

    const { data: rows, error } = await (supabaseAdmin as any)
      .from("company_compliance_items")
      .select("*")
      .eq("company_id", companyId)
      .order("expires_on", { ascending: true, nullsFirst: false });

    if (error) {
      console.error("[getComplianceItems] Query error:", error);
      throw new Error(error.message);
    }

    // Check fallback reviews from app_settings
    let fallbackReviews: Record<string, { review: PremiumReview; reviewed_at: string }> = {};
    try {
      const { data: setting } = await (supabaseAdmin as any)
        .from("app_settings")
        .select("value")
        .eq("key", `compliance_reviews_${companyId}`)
        .maybeSingle();
      if (setting?.value) {
        fallbackReviews = JSON.parse(setting.value);
      }
    } catch {
      // ignore
    }

    const items: ComplianceItem[] = (rows ?? []).map((row: any) => {
      const item = normalizeComplianceItem(row);
      if (!item.review && fallbackReviews[item.id]) {
        item.review = fallbackReviews[item.id].review;
        item.reviewed_at = fallbackReviews[item.id].reviewed_at;
      }
      return item;
    });

    return { items, companyId };
  });

const SavePolicyInput = z.object({
  id: z.string().uuid().optional(),
  companyId: z.string().uuid().optional(),
  kind: z.string().min(1, "Policy type is required"),
  title: z.string().optional().nullable(),
  issuer: z.string().optional().nullable(),
  identifier: z.string().optional().nullable(),
  state: z.string().optional().nullable(),
  coverage_amount: z.string().optional().nullable(),
  annual_premium: z.number().nullable().optional(),
  effective_date: z.string().optional().nullable(),
  expires_on: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export const saveComplianceItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => SavePolicyInput.parse(input))
  .handler(async ({ data, context }): Promise<{ item: ComplianceItem }> => {
    const userId = context.userId;
    const companyId = await resolveUserCompanyId(userId, data.companyId);

    // Date validation
    if (data.effective_date && data.expires_on) {
      if (new Date(data.expires_on) < new Date(data.effective_date)) {
        throw new Error("Expiry date cannot be earlier than the effective date");
      }
    }

    const title = data.title?.trim() || kindLabel(data.kind);
    const issuer = data.issuer?.trim() || null;
    const identifier = data.identifier?.trim() || null;
    const state = data.state?.trim() || null;
    const coverage_amount = data.coverage_amount?.trim() || null;
    const annual_premium = data.annual_premium != null && Number.isFinite(data.annual_premium)
      ? Number(data.annual_premium)
      : null;
    const effective_date = data.effective_date?.trim() || null;
    const expires_on = data.expires_on?.trim() || null;
    const notes = data.notes?.trim() || null;

    const payload = {
      company_id: companyId,
      kind: data.kind,
      title,
      issuer,
      identifier,
      state,
      coverage_amount,
      annual_premium,
      effective_date,
      expires_on,
      notes,
    };

    let resultRow: any;

    if (data.id) {
      const { data: updated, error } = await (supabaseAdmin as any)
        .from("company_compliance_items")
        .update(payload)
        .eq("id", data.id)
        .eq("company_id", companyId)
        .select()
        .single();

      if (error) {
        console.error("[saveComplianceItem] Update error:", error);
        throw new Error(error.message);
      }
      resultRow = updated;
    } else {
      const { data: inserted, error } = await (supabaseAdmin as any)
        .from("company_compliance_items")
        .insert(payload)
        .select()
        .single();

      if (error) {
        console.error("[saveComplianceItem] Insert error:", error);
        throw new Error(error.message);
      }
      resultRow = inserted;
    }

    return { item: normalizeComplianceItem(resultRow) };
  });

const DeleteItemInput = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid().optional(),
});

export const deleteComplianceItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => DeleteItemInput.parse(input))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const companyId = await resolveUserCompanyId(userId, data.companyId);

    // Get item to check for storage file
    const { data: item } = await (supabaseAdmin as any)
      .from("company_compliance_items")
      .select("storage_path")
      .eq("id", data.id)
      .eq("company_id", companyId)
      .maybeSingle();

    if (item?.storage_path) {
      try {
        await supabaseAdmin.storage.from("company-assets").remove([item.storage_path]);
      } catch (err) {
        console.warn("[deleteComplianceItem] Could not remove storage file:", err);
      }
    }

    const { error } = await (supabaseAdmin as any)
      .from("company_compliance_items")
      .delete()
      .eq("id", data.id)
      .eq("company_id", companyId);

    if (error) throw new Error(error.message);

    return { success: true };
  });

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

export const reviewCompliancePremiums = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => ReviewInput.parse(input))
  .handler(async ({ data, context }) => {
    const apiKey = process.env['ANTHROPIC_API_KEY'];
    if (!apiKey) throw new Error("Missing ANTHROPIC_API_KEY");

    const { data: company, error: cErr } = await (supabaseAdmin as any)
      .from("companies")
      .select("id, name, state, city, trade_focus, year_founded, bid_limit")
      .eq("id", data.companyId)
      .maybeSingle();
    if (cErr) throw new Error(cErr.message);
    if (!company) throw new Error("Company not found");

    const { data: items, error: iErr } = await (supabaseAdmin as any)
      .from("company_compliance_items")
      .select("id, kind, title, issuer, identifier, state, coverage_amount, annual_premium, effective_date, expires_on")
      .eq("company_id", data.companyId);
    if (iErr) throw new Error(iErr.message);

    const policies = (items ?? [])
      .map((p: any) => ({
        id: p.id,
        type: kindLabel(p.kind),
        name: p.title || kindLabel(p.kind),
        carrier: p.issuer || "",
        coverage_limit: p.coverage_amount || "",
        annual_premium: p.annual_premium,
        effective_on: p.effective_date,
        expires_on: p.expires_on,
      }))
      .filter((p: any) => p.annual_premium != null || p.coverage_limit);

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
      policies,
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
    const reviewsMap: Record<string, { review: PremiumReview; reviewed_at: string }> = {};

    for (const r of reviews) {
      const { id, ...review } = r;
      reviewsMap[id] = { review, reviewed_at: reviewedAt };

      // Try updating column if it exists in Postgres
      try {
        await (supabaseAdmin as any)
          .from("company_compliance_items")
          .update({ review: review as never, reviewed_at: reviewedAt })
          .eq("id", id)
          .eq("company_id", data.companyId);
      } catch {
        // Fallback below
      }
    }

    // Persist reviews map to app_settings as resilient backup
    try {
      const key = `compliance_reviews_${data.companyId}`;
      await (supabaseAdmin as any).from("app_settings").upsert({
        key,
        value: JSON.stringify(reviewsMap),
        updated_at: reviewedAt,
      });
    } catch (err) {
      console.warn("[reviewCompliancePremiums] Could not save reviews to app_settings:", err);
    }

    return { reviewed: reviews.length, reviewedAt };
  });
