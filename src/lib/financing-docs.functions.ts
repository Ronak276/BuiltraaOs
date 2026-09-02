import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MODEL } from "@/lib/ai-model";
import type { FinancingActuals } from "@/lib/underwriting-model";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

const Input = z.object({
  dealId: z.string().uuid(),
  storagePath: z.string().min(1),
  fileName: z.string().min(1),
});

export const FINANCING_DOC_TYPES = [
  "loan_agreement",
  "extension_agreement",
  "default_notice",
  "lender_statement",
  "other",
] as const;
export type FinancingDocType = (typeof FINANCING_DOC_TYPES)[number];

export const FINANCING_DOC_LABELS: Record<FinancingDocType, string> = {
  loan_agreement: "Loan / mortgage agreement",
  extension_agreement: "Extension agreement",
  default_notice: "Default notice",
  lender_statement: "Lender statement / invoice",
  other: "Other lender document",
};

export type FinancingDocExtraction = {
  document_type: FinancingDocType;
  lender_name: string | null;
  loan_amount: number | null;
  ltc_pct: number | null;
  rate_pct: number | null;
  points_pct: number | null;
  term_months: number | null;
  maturity_date: string | null;
  default_rate_pct: number | null;
  extension_fee_pct: number | null;
  extension_count: number | null;
  extension_fees: number | null;
  other_lender_fees: number | null;
  funds_land: boolean | null;
  land_ltv_pct: number | null;
  note: string | null;
  warnings: string[];
};

export type FinancingActualsRecord = NonNullable<FinancingActuals> & {
  maturity_date?: string | null;
  documents: Array<
    FinancingDocExtraction & {
      id: string;
      file_name: string;
      storage_path: string;
      added_at: string;
    }
  >;
};

const FINANCING_TOOL = {
  name: "emit_loan_terms",
  description:
    "Emit the loan terms and lender charges stated in this document. Use null for anything the document does not state — never infer or guess a rate, term, or fee.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: [
      "document_type",
      "lender_name",
      "loan_amount",
      "ltc_pct",
      "rate_pct",
      "points_pct",
      "term_months",
      "maturity_date",
      "default_rate_pct",
      "extension_fee_pct",
      "extension_count",
      "extension_fees",
      "other_lender_fees",
      "funds_land",
      "land_ltv_pct",
      "note",
      "warnings",
    ],
    properties: {
      document_type: { type: "string", enum: [...FINANCING_DOC_TYPES] },
      lender_name: { type: ["string", "null"] },
      loan_amount: { type: ["number", "null"], description: "Maximum principal / loan commitment in USD." },
      ltc_pct: { type: ["number", "null"], description: "Loan-to-cost percentage, if stated." },
      rate_pct: { type: ["number", "null"], description: "Annual note interest rate as a percentage." },
      points_pct: { type: ["number", "null"], description: "Origination points / loan fee as a percentage." },
      term_months: { type: ["number", "null"], description: "Loan term in months from closing to maturity." },
      maturity_date: { type: ["string", "null"], description: "ISO date YYYY-MM-DD." },
      default_rate_pct: {
        type: ["number", "null"],
        description: "Default interest rate as an absolute annual percentage. If the document states a spread over the note rate, add it to the note rate.",
      },
      extension_fee_pct: {
        type: ["number", "null"],
        description: "Fee charged per extension as a percentage of the loan balance.",
      },
      extension_count: { type: ["number", "null"], description: "Number of extension options, or extensions taken." },
      extension_fees: { type: ["number", "null"], description: "Flat extension fee in USD, when stated as a dollar amount." },
      other_lender_fees: {
        type: ["number", "null"],
        description: "Other lender charges in USD: inspection, draw, servicing, exit or documentation fees.",
      },
      funds_land: {
        type: ["boolean", "null"],
        description: "True when loan proceeds fund the land / property acquisition, not only construction draws.",
      },
      land_ltv_pct: {
        type: ["number", "null"],
        description: "Percentage of the land purchase price funded at closing, when the loan funds the land.",
      },
      note: { type: ["string", "null"], description: "One short plain-language sentence on what this document changes." },
      warnings: { type: "array", items: { type: "string" } },
    },
  },
} as const;

const SYSTEM = `You read one financing document for a real-estate development project and pull out the terms an underwriting calculator needs.

Rules:
- Classify it: loan_agreement (mortgage, note, construction loan agreement), extension_agreement, default_notice, lender_statement (invoice, payoff, draw statement), or other.
- Report rates as annual percentages. If default interest is written as a spread ("note rate plus 5%"), add it to the note rate and report the absolute rate; say so in the note.
- funds_land is true when the proceeds pay for the land or property acquisition at closing — look at the use-of-proceeds, the initial advance, and whether the loan closed simultaneously with the purchase. Construction-only facilities that reimburse draws are false.
- Only report what the document states. Null is always better than a guess, and anything ambiguous goes in warnings.
- Always answer through the provided tool.`;

/** Read an uploaded loan document and fold its real terms into the deal's financing actuals. */
export const extractFinancingDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => Input.parse(input))
  .handler(async ({ data, context }) => {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error("Missing ANTHROPIC_API_KEY");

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
        system: SYSTEM,
        tools: [FINANCING_TOOL],
        tool_choice: { type: "tool", name: FINANCING_TOOL.name },
        messages: [
          {
            role: "user",
            content: [
              { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } },
              { type: "text", text: "Read this financing document and pull the loan terms for the underwriting model." },
            ],
          },
        ],
      }),
    });

    if (!res.ok) throw new Error(`Anthropic ${res.status}: ${await res.text()}`);
    const json = (await res.json()) as { content: Array<{ type: string; name?: string; input?: unknown }> };
    const toolUse = json.content.find((c) => c.type === "tool_use" && c.name === FINANCING_TOOL.name);
    if (!toolUse?.input) throw new Error("Foreman could not read that document — try a clearer PDF.");
    const extracted = toolUse.input as FinancingDocExtraction;

    const fd = (deal.feasibility_data ?? {}) as Record<string, unknown>;
    const prev = (fd.financing_actuals ?? null) as FinancingActualsRecord | null;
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
    const next = rollupFinancingActuals(documents);

    const { error: upErr } = await context.supabase
      .from("deals")
      .update({ feasibility_data: { ...fd, financing_actuals: next } as never })
      .eq("id", data.dealId);
    if (upErr) throw new Error(upErr.message);

    return { extracted, financingActuals: next };
  });

const RemoveInput = z.object({ dealId: z.string().uuid(), documentId: z.string().min(1) });

export const removeFinancingDocument = createServerFn({ method: "POST" })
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
    const prev = (fd.financing_actuals ?? null) as FinancingActualsRecord | null;
    const documents = (prev?.documents ?? []).filter((d) => d.id !== data.documentId);
    const next = documents.length ? rollupFinancingActuals(documents) : null;

    const { error: upErr } = await context.supabase
      .from("deals")
      .update({ feasibility_data: { ...fd, financing_actuals: next } as never })
      .eq("id", data.dealId);
    if (upErr) throw new Error(upErr.message);
    return { financingActuals: next };
  });

const lastSet = <K extends keyof FinancingDocExtraction>(
  docs: FinancingActualsRecord["documents"],
  key: K,
): FinancingDocExtraction[K] | null => {
  for (let i = docs.length - 1; i >= 0; i--) {
    const v = docs[i][key];
    if (v != null && v !== "") return v;
  }
  return null;
};

/**
 * Later documents win per field: the loan agreement sets the base terms, an
 * extension agreement or default notice then overrides only what it restates.
 * Extension fees accumulate across every extension agreement on file.
 */
export function rollupFinancingActuals(
  documents: FinancingActualsRecord["documents"],
): FinancingActualsRecord {
  const sorted = [...documents].sort((a, b) => a.added_at.localeCompare(b.added_at));

  const extAgreements = sorted.filter((d) => d.document_type === "extension_agreement");
  const flatExtensionFees = extAgreements.reduce((sum, d) => sum + (Number(d.extension_fees) || 0), 0);

  const feeDocs = sorted.filter((d) => d.document_type === "lender_statement");
  const otherLenderFees =
    feeDocs.reduce((sum, d) => sum + (Number(d.other_lender_fees) || 0), 0) ||
    Number(lastSet(sorted, "other_lender_fees")) ||
    null;

  return {
    lender_name: lastSet(sorted, "lender_name"),
    loan_amount: lastSet(sorted, "loan_amount"),
    ltc_pct: lastSet(sorted, "ltc_pct"),
    rate_pct: lastSet(sorted, "rate_pct"),
    points_pct: lastSet(sorted, "points_pct"),
    term_months: lastSet(sorted, "term_months"),
    maturity_date: lastSet(sorted, "maturity_date"),
    default_rate_pct: lastSet(sorted, "default_rate_pct"),
    extension_fee_pct: lastSet(sorted, "extension_fee_pct"),
    extension_count: extAgreements.length || lastSet(sorted, "extension_count"),
    extension_fees: flatExtensionFees || null,
    other_lender_fees: otherLenderFees,
    funds_land: sorted.some((d) => d.funds_land === true) ? true : lastSet(sorted, "funds_land"),
    land_ltv_pct: lastSet(sorted, "land_ltv_pct"),
    documents: sorted,
  };
}
