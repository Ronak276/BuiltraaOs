import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MODEL } from "@/lib/ai-model";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

const HoldingInput = z.object({
  dealId: z.string().uuid(),
  storagePath: z.string().min(1),
  fileName: z.string().min(1),
});

export const HOLDING_DOC_TYPES = [
  "utility_invoice",
  "property_tax_bill",
  "property_insurance",
  "builders_risk",
  "other",
] as const;
export type HoldingDocType = (typeof HOLDING_DOC_TYPES)[number];

export type HoldingDocExtraction = {
  document_type: HoldingDocType;
  provider: string | null;
  period_start: string | null;
  period_end: string | null;
  amount: number | null;
  /** Normalised monthly carry implied by this document, when it is a recurring cost. */
  monthly_amount: number | null;
  /** Normalised annual amount — used for tax bills. */
  annual_amount: number | null;
  note: string | null;
  warnings: string[];
};

export type HoldingActualsRecord = {
  taxes_annual: number | null;
  utilities_monthly: number | null;
  insurance_monthly: number | null;
  builders_risk: number | null;
  documents: Array<
    HoldingDocExtraction & {
      id: string;
      file_name: string;
      storage_path: string;
      added_at: string;
    }
  >;
};

const HOLDING_TOOL = {
  name: "emit_holding_cost",
  description:
    "Emit the carrying-cost figures read off a utility invoice, property tax bill, appraiser notice, property insurance policy, or builder's risk policy. Use null for anything the document does not clearly state — never guess.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: [
      "document_type",
      "provider",
      "period_start",
      "period_end",
      "amount",
      "monthly_amount",
      "annual_amount",
      "note",
      "warnings",
    ],
    properties: {
      document_type: { type: "string", enum: [...HOLDING_DOC_TYPES] },
      provider: { type: ["string", "null"], description: "Utility company, county tax collector, or insurer." },
      period_start: { type: ["string", "null"], description: "ISO date YYYY-MM-DD the billing period starts." },
      period_end: { type: ["string", "null"], description: "ISO date YYYY-MM-DD the billing period ends." },
      amount: { type: ["number", "null"], description: "Amount billed on this document, in USD." },
      monthly_amount: {
        type: ["number", "null"],
        description:
          "Monthly run-rate implied by this document (annual premium / 12, quarterly bill / 3, etc.). Null for one-time costs.",
      },
      annual_amount: {
        type: ["number", "null"],
        description: "Annual amount implied by this document. Use for property tax bills and annual premiums.",
      },
      note: { type: ["string", "null"], description: "One short plain-language sentence on what this covers." },
      warnings: { type: "array", items: { type: "string" } },
    },
  },
} as const;

const HOLDING_SYSTEM = `You read a single carrying-cost document for a real-estate development project and normalise it for an underwriting model.

Rules:
- Classify the document: utility_invoice, property_tax_bill (including appraiser / assessor notices), property_insurance, builders_risk, or other.
- Report the amount exactly as billed, and normalise it: a quarterly bill divided by 3 is the monthly amount; an annual premium divided by 12 is the monthly amount.
- Property tax bills should always carry an annual_amount, even when billed in instalments.
- Builder's risk is normally a one-time premium for the policy term: put it in amount and leave monthly_amount null unless the policy is billed monthly.
- Never invent a figure. Null is always better than a guess, and note anything ambiguous in warnings.
- Always answer through the provided tool.`;

/**
 * Reads an uploaded carrying-cost document and folds the real numbers into the
 * deal's holding actuals, which the underwriting calculator prefers over its
 * modelled assumptions.
 */
export const extractHoldingDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => HoldingInput.parse(input))
  .handler(async ({ data, context }) => {
    const { getClaudeApiKey } = await import("@/lib/ai-config.server");
    const apiKey = await getClaudeApiKey({ userId: context.userId });
    if (!apiKey) throw new Error("Missing Claude API key. Please configure it in Settings -> Integrations -> AI.");

    const { data: deal, error: dealErr } = await context.supabase
      .from("deals")
      .select("id, feasibility_data")
      .eq("id", data.dealId)
      .maybeSingle();
    if (dealErr) throw new Error(dealErr.message);
    if (!deal) throw new Error("Deal not found");

    const { data: file, error: dlErr } = await context.supabase
      .storage.from("deal-files")
      .download(data.storagePath);
    if (dlErr || !file) throw new Error(dlErr?.message || "Could not download that document");

    const buf = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < buf.length; i += chunk) {
      binary += String.fromCharCode(...buf.subarray(i, i + chunk));
    }
    const b64 = btoa(binary);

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
        system: HOLDING_SYSTEM,
        tools: [HOLDING_TOOL],
        tool_choice: { type: "tool", name: HOLDING_TOOL.name },
        messages: [
          {
            role: "user",
            content: [
              { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } },
              { type: "text", text: "Read this carrying-cost document and normalise it for the underwriting model." },
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Anthropic ${res.status}: ${text}`);
    }
    const json = (await res.json()) as { content: Array<{ type: string; name?: string; input?: unknown }> };
    const toolUse = json.content.find((c) => c.type === "tool_use" && c.name === HOLDING_TOOL.name);
    if (!toolUse?.input) throw new Error("Foreman could not read that document — try a clearer PDF.");
    const extracted = toolUse.input as HoldingDocExtraction;

    const fd = (deal.feasibility_data ?? {}) as Record<string, unknown>;
    const prev = (fd.holding_actuals ?? null) as HoldingActualsRecord | null;
    const documents = [
      ...(prev?.documents ?? []),
      {
        ...extracted,
        id: crypto.randomUUID(),
        file_name: data.fileName,
        storage_path: data.storagePath,
        added_at: new Date().toISOString(),
      },
    ];

    const next = rollupHoldingActuals(documents);

    // Clear stale manual overrides for this document category so verified actuals take effect immediately
    const existingOverrides = { ...((fd.underwriting_overrides ?? {}) as Record<string, unknown>) };
    delete existingOverrides.holding_cost; // Clear fixed total holding override so it recalculates
    if (extracted.document_type === "builders_risk") {
      delete existingOverrides.builders_risk;
    } else if (extracted.document_type === "property_tax_bill") {
      delete existingOverrides.property_tax_annual;
    } else if (extracted.document_type === "utility_invoice") {
      delete existingOverrides.utilities_monthly;
    } else if (extracted.document_type === "property_insurance") {
      delete existingOverrides.insurance_monthly;
    }

    const { error: upErr } = await context.supabase
      .from("deals")
      .update({
        feasibility_data: {
          ...fd,
          holding_actuals: next,
          underwriting_overrides: existingOverrides,
        } as never,
      })
      .eq("id", data.dealId);
    if (upErr) throw new Error(upErr.message);

    return { extracted, holdingActuals: next };
  });

const RemoveInput = z.object({ dealId: z.string().uuid(), documentId: z.string().min(1) });

export const removeHoldingDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => RemoveInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: deal, error } = await context.supabase
      .from("deals")
      .select("id, feasibility_data")
      .eq("id", data.dealId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!deal) throw new Error("Deal not found");

    const fd = (deal.feasibility_data ?? {}) as Record<string, unknown>;
    const prev = (fd.holding_actuals ?? null) as HoldingActualsRecord | null;
    const documents = (prev?.documents ?? []).filter((d) => d.id !== data.documentId);
    const next = rollupHoldingActuals(documents);

    const existingOverrides = { ...((fd.underwriting_overrides ?? {}) as Record<string, unknown>) };
    delete existingOverrides.holding_cost;

    const { error: upErr } = await context.supabase
      .from("deals")
      .update({
        feasibility_data: {
          ...fd,
          holding_actuals: next,
          underwriting_overrides: existingOverrides,
        } as never,
      })
      .eq("id", data.dealId);
    if (upErr) throw new Error(upErr.message);
    return { holdingActuals: next };
  });

/**
 * Roll every uploaded document into the four drivers the calculator consumes.
 * Utilities average across all utility invoices (several meters, several months);
 * taxes and insurance take the most recent document of that kind.
 * Builder's risk sums all active policies/receipts.
 */
export function rollupHoldingActuals(
  documents: HoldingActualsRecord["documents"],
): HoldingActualsRecord {
  const byType = (t: HoldingDocType) =>
    documents.filter((d) => d.document_type === t).sort((a, b) => a.added_at.localeCompare(b.added_at));

  const utilities = byType("utility_invoice")
    .map((d) => Number(d.monthly_amount ?? d.amount ?? 0))
    .filter((n) => Number.isFinite(n) && n > 0);
  const utilities_monthly = utilities.length
    ? Math.round(utilities.reduce((a, b) => a + b, 0) / utilities.length)
    : null;

  const taxDocs = byType("property_tax_bill");
  const lastTax = taxDocs[taxDocs.length - 1];
  const taxes_annual = lastTax
    ? Math.round(Number(lastTax.annual_amount ?? lastTax.amount ?? 0)) || null
    : null;

  const insDocs = byType("property_insurance");
  const lastIns = insDocs[insDocs.length - 1];
  const insurance_monthly = lastIns
    ? Math.round(
        Number(lastIns.monthly_amount ?? (lastIns.annual_amount ? lastIns.annual_amount / 12 : 0)),
      ) || null
    : null;

  const brDocs = byType("builders_risk");
  const brAmounts = brDocs
    .map((d) => Number(d.amount ?? d.annual_amount ?? 0))
    .filter((n) => Number.isFinite(n) && n > 0);
  const builders_risk = brAmounts.length
    ? Math.round(brAmounts.reduce((a, b) => a + b, 0))
    : null;

  return { taxes_annual, utilities_monthly, insurance_monthly, builders_risk, documents };
}
