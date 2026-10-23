import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import * as XLSX from "xlsx";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MODEL } from "@/lib/ai-model";
import { reportAiError } from "@/lib/ai-error";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

const Input = z.object({
  storagePath: z.string().min(1),
  fileName: z.string().min(1),
});

export type LoanTermsExtraction = {
  lender_name: string | null;
  loan_label: string | null;
  loan_amount: number | null;
  holdback_amount: number | null;
  rate_pct: number | null;
  points_pct: number | null;
  term_months: number | null;
  maturity_date: string | null;
  draw_cadence: string | null;
  reimbursement_pct: number | null;
  days_to_fund: number | null;
  note: string | null;
  warnings: string[];
};

export type LenderBudgetExtraction = {
  lender_name: string | null;
  budget_total: number | null;
  holdback_amount: number | null;
  lines: { label: string; amount: number }[];
  note: string | null;
  warnings: string[];
};

const LOAN_TOOL = {
  name: "emit_loan_terms",
  description:
    "Emit the loan terms stated in this mortgage, deed of trust, promissory note or construction loan agreement. Use null for anything the document does not state — never infer or guess.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: [
      "lender_name",
      "loan_label",
      "loan_amount",
      "holdback_amount",
      "rate_pct",
      "points_pct",
      "term_months",
      "maturity_date",
      "draw_cadence",
      "reimbursement_pct",
      "days_to_fund",
      "note",
      "warnings",
    ],
    properties: {
      lender_name: { type: ["string", "null"] },
      loan_label: { type: ["string", "null"], description: "Short name for the facility, e.g. 'Construction loan' or a loan number." },
      loan_amount: { type: ["number", "null"], description: "Maximum principal / loan commitment in USD." },
      holdback_amount: { type: ["number", "null"], description: "Construction holdback or reserve withheld at closing, in USD." },
      rate_pct: { type: ["number", "null"], description: "Annual note interest rate as a percentage." },
      points_pct: { type: ["number", "null"] },
      term_months: { type: ["number", "null"] },
      maturity_date: { type: ["string", "null"], description: "ISO date YYYY-MM-DD." },
      draw_cadence: {
        type: ["string", "null"],
        description: "How draws are requested, in a few words: 'Monthly', 'By milestone', 'Max 2 per month'.",
      },
      reimbursement_pct: {
        type: ["number", "null"],
        description: "Percentage of approved costs the lender reimburses per draw (100 minus any per-draw retainage).",
      },
      days_to_fund: { type: ["number", "null"], description: "Business days from a complete draw request to funding, when stated." },
      note: { type: ["string", "null"], description: "One short plain-language sentence about this loan." },
      warnings: { type: "array", items: { type: "string" } },
    },
  },
} as const;

const BUDGET_TOOL = {
  name: "emit_lender_budget",
  description:
    "Emit the lender-approved budget exactly as the schedule of values lists it. Copy each line label and its approved amount verbatim — do not merge, rename, re-order or invent lines.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["lender_name", "budget_total", "holdback_amount", "lines", "note", "warnings"],
    properties: {
      lender_name: { type: ["string", "null"] },
      budget_total: { type: ["number", "null"], description: "Total approved budget in USD, as stated on the document." },
      holdback_amount: { type: ["number", "null"], description: "Retainage / holdback withheld, in USD, if the budget states one." },
      lines: {
        type: "array",
        description: "Every approved budget line, in document order.",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["label", "amount"],
          properties: {
            label: { type: "string", description: "The line item name as printed, including any cost code prefix." },
            amount: { type: "number", description: "Approved amount for the line in USD." },
          },
        },
      },
      note: { type: ["string", "null"] },
      warnings: { type: "array", items: { type: "string" } },
    },
  },
} as const;

const LOAN_SYSTEM = `You read one lender document — a mortgage, deed of trust, promissory note, or construction loan agreement — for a real-estate development project, and pull out the terms a funding setup screen needs.

Rules:
- Report rates as annual percentages and amounts in whole US dollars.
- Only report what the document states. Null is always better than a guess, and anything ambiguous goes in warnings.
- Always answer through the provided tool.`;

const BUDGET_SYSTEM = `You read one lender-approved construction budget (schedule of values, approved budget exhibit, or draw budget) and transcribe it.

Rules:
- Copy every approved line exactly as printed, in order, with its approved amount. Draw requests are later matched against these lines, so labels and amounts must be faithful.
- Do not total lines yourself unless the document prints a total; report the printed total.
- Anything unreadable or ambiguous goes in warnings.
- Always answer through the provided tool.`;

async function readPdf(
  supabase: { storage: { from: (b: string) => { download: (p: string) => Promise<{ data: Blob | null; error: { message: string } | null }> } } },
  storagePath: string,
) {
  const { data: file, error } = await supabase.storage.from("deal-files").download(storagePath);
  if (error || !file) throw new Error(error?.message || "Could not download that document");
  const buf = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) binary += String.fromCharCode(...buf.subarray(i, i + chunk));
  return btoa(binary);
}

async function callClaude(b64: string, system: string, tool: unknown, toolName: string, ask: string) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("Missing ANTHROPIC_API_KEY");
  const res = await fetch(ANTHROPIC_URL, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 8192,
      system,
      tools: [tool],
      tool_choice: { type: "tool", name: toolName },
      messages: [
        {
          role: "user",
          content: [
            { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } },
            { type: "text", text: ask },
          ],
        },
      ],
    }),
  });
  if (!res.ok) throw new Error(reportAiError("anthropic", res.status, await res.text(), "Loan documents"));
  const json = (await res.json()) as { content: Array<{ type: string; name?: string; input?: unknown }> };
  const toolUse = json.content.find((c) => c.type === "tool_use" && c.name === toolName);
  if (!toolUse?.input) throw new Error("Foreman could not read that document — try a clearer PDF or spreadsheet.");
  return toolUse.input;
}

async function callClaudeWithText(system: string, tool: unknown, toolName: string, ask: string) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("Missing ANTHROPIC_API_KEY");
  const res = await fetch(ANTHROPIC_URL, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 8192,
      system,
      tools: [tool],
      tool_choice: { type: "tool", name: toolName },
      messages: [
        {
          role: "user",
          content: [{ type: "text", text: ask }],
        },
      ],
    }),
  });
  if (!res.ok) throw new Error(reportAiError("anthropic", res.status, await res.text(), "Loan documents"));
  const json = (await res.json()) as { content: Array<{ type: string; name?: string; input?: unknown }> };
  const toolUse = json.content.find((c) => c.type === "tool_use" && c.name === toolName);
  if (!toolUse?.input) throw new Error("Foreman could not read that spreadsheet — check the format.");
  return toolUse.input;
}

/** Read a mortgage / promissory note and return loan terms for the funding form. */
export const extractLoanTerms = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => Input.parse(input))
  .handler(async ({ data, context }) => {
    const isExcel =
      data.fileName.toLowerCase().endsWith(".xlsx") ||
      data.fileName.toLowerCase().endsWith(".xls") ||
      data.fileName.toLowerCase().endsWith(".csv");

    let extracted: LoanTermsExtraction;

    if (isExcel) {
      const { data: file, error } = await (context.supabase as any).storage
        .from("deal-files")
        .download(data.storagePath);
      if (error || !file) throw new Error(error?.message || "Could not download that spreadsheet");
      const buf = Buffer.from(await file.arrayBuffer());
      const wb = XLSX.read(buf, { type: "buffer" });
      let spreadsheetCsv = "";
      for (const name of wb.SheetNames) {
        const ws = wb.Sheets[name];
        if (!ws) continue;
        const csv = XLSX.utils.sheet_to_csv(ws);
        if (csv.trim()) {
          spreadsheetCsv += `\n--- Sheet: ${name} ---\n${csv}\n`;
        }
      }
      extracted = (await callClaudeWithText(
        LOAN_SYSTEM,
        LOAN_TOOL,
        LOAN_TOOL.name,
        `Read this lender spreadsheet (${data.fileName}) and pull the loan terms for the project funding setup:\n\n${spreadsheetCsv}`,
      )) as LoanTermsExtraction;
    } else {
      const b64 = await readPdf(context.supabase as never, data.storagePath);
      extracted = (await callClaude(
        b64,
        LOAN_SYSTEM,
        LOAN_TOOL,
        LOAN_TOOL.name,
        "Read this lender document and pull the loan terms for the project funding setup.",
      )) as LoanTermsExtraction;
    }

    return { extracted, fileName: data.fileName };
  });

/** Read a lender-approved budget and return its approved line items. */
export const extractLenderBudget = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => Input.parse(input))
  .handler(async ({ data, context }) => {
    const isExcel =
      data.fileName.toLowerCase().endsWith(".xlsx") ||
      data.fileName.toLowerCase().endsWith(".xls") ||
      data.fileName.toLowerCase().endsWith(".csv");

    let extracted: LenderBudgetExtraction;

    if (isExcel) {
      const { data: file, error } = await (context.supabase as any).storage
        .from("deal-files")
        .download(data.storagePath);
      if (error || !file) throw new Error(error?.message || "Could not download that spreadsheet");
      const buf = Buffer.from(await file.arrayBuffer());
      const wb = XLSX.read(buf, { type: "buffer" });
      let spreadsheetCsv = "";
      for (const name of wb.SheetNames) {
        const ws = wb.Sheets[name];
        if (!ws) continue;
        const csv = XLSX.utils.sheet_to_csv(ws);
        if (csv.trim()) {
          spreadsheetCsv += `\n--- Sheet: ${name} ---\n${csv}\n`;
        }
      }
      extracted = (await callClaudeWithText(
        BUDGET_SYSTEM,
        BUDGET_TOOL,
        BUDGET_TOOL.name,
        `Transcribe this lender-approved budget line by line from this spreadsheet data (${data.fileName}):\n\n${spreadsheetCsv}`,
      )) as LenderBudgetExtraction;
    } else {
      const b64 = await readPdf(context.supabase as never, data.storagePath);
      extracted = (await callClaude(
        b64,
        BUDGET_SYSTEM,
        BUDGET_TOOL,
        BUDGET_TOOL.name,
        "Transcribe this lender-approved budget line by line.",
      )) as LenderBudgetExtraction;
    }

    const lines = (extracted.lines ?? []).filter((l) => l && l.label).map((l) => ({ label: String(l.label), amount: Number(l.amount) || 0 }));
    const total = extracted.budget_total ?? lines.reduce((s, l) => s + l.amount, 0);
    return { extracted: { ...extracted, lines, budget_total: total }, fileName: data.fileName };
  });
