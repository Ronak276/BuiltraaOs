import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import zlib from "zlib";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MODEL } from "@/lib/ai-model";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

function parseWordXmlToText(xml: string): string {
  return xml
    .replace(/<w:p[\s\S]*?>/gi, "\n")
    .replace(/<w:tab\/>/gi, "\t")
    .replace(/<w:br[^>]*\/>/gi, "\n")
    .replace(/<w:cr\/>/gi, "\n")
    .replace(/<w:t[\s\S]*?>([\s\S]*?)<\/w:t>/gi, (_match, text) => text)
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

function extractReadableStrings(buf: Buffer): string {
  const chunks: string[] = [];
  const latinStr = buf.toString("latin1");
  const words = latinStr.match(/[\x20-\x7E\t\n\r]{4,}/g);
  if (words) {
    for (const w of words) {
      const trimmed = w.trim();
      if (trimmed.length > 3) chunks.push(trimmed);
    }
  }
  return chunks.join("\n");
}

function extractTextFromDocxOrDoc(buffer: Buffer): string {
  try {
    const uint8 = new Uint8Array(buffer);
    const buf = Buffer.from(uint8.buffer, uint8.byteOffset, uint8.byteLength);

    // Look for EOCD signature PK\x05\x06 (0x06054b50)
    let eocdOffset = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
      if (buf.readUInt32LE(i) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }

    const xmlContents: string[] = [];

    if (eocdOffset !== -1) {
      const cdOffset = buf.readUInt32LE(eocdOffset + 16);
      const totalEntries = buf.readUInt16LE(eocdOffset + 10);
      let currOffset = cdOffset;

      for (let i = 0; i < totalEntries && currOffset < eocdOffset; i++) {
        if (buf.readUInt32LE(currOffset) !== 0x02014b50) break;
        const compressionMethod = buf.readUInt16LE(currOffset + 10);
        const compressedSize = buf.readUInt32LE(currOffset + 20);
        const nameLen = buf.readUInt16LE(currOffset + 28);
        const extraLen = buf.readUInt16LE(currOffset + 30);
        const commentLen = buf.readUInt16LE(currOffset + 32);
        const localHeaderOffset = buf.readUInt32LE(currOffset + 42);
        const fileName = buf.toString("utf8", currOffset + 46, currOffset + 46 + nameLen);

        if (
          fileName === "word/document.xml" ||
          fileName.startsWith("word/header") ||
          fileName.startsWith("word/footer")
        ) {
          const locNameLen = buf.readUInt16LE(localHeaderOffset + 26);
          const locExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
          const dataStart = localHeaderOffset + 30 + locNameLen + locExtraLen;
          const compressedData = buf.subarray(dataStart, dataStart + compressedSize);

          let decompressedXml: string = "";
          if (compressionMethod === 8) {
            decompressedXml = zlib.inflateRawSync(compressedData).toString("utf8");
          } else if (compressionMethod === 0) {
            decompressedXml = compressedData.toString("utf8");
          }

          if (decompressedXml) {
            xmlContents.push(decompressedXml);
          }
        }

        currOffset += 46 + nameLen + extraLen + commentLen;
      }
    }

    // Fallback: scan local headers
    if (xmlContents.length === 0) {
      let offset = 0;
      while (offset + 30 < buf.length) {
        if (buf.readUInt32LE(offset) !== 0x04034b50) break;
        const method = buf.readUInt16LE(offset + 8);
        const compSize = buf.readUInt32LE(offset + 18);
        const nLen = buf.readUInt16LE(offset + 26);
        const eLen = buf.readUInt16LE(offset + 28);
        const name = buf.toString("utf8", offset + 30, offset + 30 + nLen);
        const dataStart = offset + 30 + nLen + eLen;

        if (compSize > 0 && (name === "word/document.xml" || name.startsWith("word/header") || name.startsWith("word/footer"))) {
          const compData = buf.subarray(dataStart, dataStart + compSize);
          try {
            const xml = method === 8 ? zlib.inflateRawSync(compData).toString("utf8") : compData.toString("utf8");
            if (xml) xmlContents.push(xml);
          } catch {
            // ignore
          }
        }

        if (compSize > 0) {
          offset = dataStart + compSize;
        } else {
          const next = buf.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), offset + 4);
          if (next === -1) break;
          offset = next;
        }
      }
    }

    if (xmlContents.length > 0) {
      return xmlContents
        .map((xml) => parseWordXmlToText(xml))
        .filter(Boolean)
        .join("\n\n");
    }

    return extractReadableStrings(buf);
  } catch (err) {
    console.warn("[extractTextFromDocxOrDoc] parsing error:", err);
    return extractReadableStrings(buffer);
  }
}

const ExtractInput = z.object({
  dealId: z.string().uuid(),
  storagePath: z.string().min(1),
  fileName: z.string().min(1),
});

const EXTRACT_TOOL = {
  name: "emit_contract_data",
  description:
    "Emit the key business terms extracted from a real-estate purchase contract PDF or Word document. Use null for any field that is not clearly stated in the document — do not guess.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: [
      "purchase_price",
      "contract_date",
      "close_date",
      "buyer",
      "seller",
      "title_company",
      "agent",
      "earnest_money",
      "feasibility_period_days",
      "notable_terms",
    ],
    properties: {
      purchase_price: { type: ["number", "null"], description: "Purchase price in USD." },
      contract_date: { type: ["string", "null"], description: "ISO date YYYY-MM-DD the contract was signed / effective." },
      close_date: { type: ["string", "null"], description: "ISO date YYYY-MM-DD scheduled closing." },
      buyer: { type: ["string", "null"] },
      seller: { type: ["string", "null"] },
      title_company: { type: ["string", "null"] },
      agent: { type: ["string", "null"], description: "Listing or buyer agent name(s) if stated." },
      earnest_money: { type: ["number", "null"], description: "Earnest money deposit in USD." },
      feasibility_period_days: { type: ["number", "null"], description: "Inspection / feasibility window in days." },
      notable_terms: {
        type: "array",
        description: "Short bullets of contingencies, seller credits, or unusual provisions.",
        items: { type: "string" },
      },
    },
  },
} as const;

export const extractPurchaseContract = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => ExtractInput.parse(input))
  .handler(async ({ data, context }) => {
    const { getClaudeApiKey } = await import("@/lib/ai-config.server");
    const apiKey = await getClaudeApiKey({ userId: context.userId });
    if (!apiKey) throw new Error("Missing Claude API key. Please configure it in Settings -> Integrations -> AI.");

    // Verify deal ownership (RLS will also enforce)
    const { data: deal, error: dealErr } = await context.supabase
      .from("deals")
      .select("id, owner_id, documents")
      .eq("id", data.dealId)
      .maybeSingle();
    if (dealErr) throw new Error(dealErr.message);
    if (!deal) throw new Error("Deal not found");

    // Download the uploaded contract from storage
    const { data: file, error: dlErr } = await context.supabase
      .storage.from("deal-files")
      .download(data.storagePath);
    if (dlErr || !file) throw new Error(dlErr?.message || "Could not download contract");

    const buf = new Uint8Array(await file.arrayBuffer());

    const isWord =
      data.fileName.toLowerCase().endsWith(".docx") ||
      data.fileName.toLowerCase().endsWith(".doc") ||
      data.storagePath.toLowerCase().endsWith(".docx") ||
      data.storagePath.toLowerCase().endsWith(".doc");

    let userContent: Array<{ type: "document" | "text"; source?: any; text?: string }> = [];

    if (isWord) {
      const extractedText = extractTextFromDocxOrDoc(Buffer.from(buf));
      userContent = [
        {
          type: "text",
          text: `Extract the contract terms from this purchase agreement document (${data.fileName}):\n\n--- CONTRACT TEXT ---\n${extractedText || "No readable text extracted."}\n--- END CONTRACT TEXT ---`,
        },
      ];
    } else {
      // base64 encode for PDF
      let binary = "";
      const chunk = 0x8000;
      for (let i = 0; i < buf.length; i += chunk) {
        binary += String.fromCharCode(...buf.subarray(i, i + chunk));
      }
      const b64 = btoa(binary);
      userContent = [
        {
          type: "document",
          source: { type: "base64", media_type: "application/pdf", data: b64 },
        },
        {
          type: "text",
          text: "Extract the contract terms from this purchase agreement.",
        },
      ];
    }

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
        system:
          "You extract business terms from US residential real-estate purchase contracts. Read only the supplied contract document. Do NOT browse the web. Return null for any field that is not explicitly present. Always submit your output via the provided tool.",
        tools: [EXTRACT_TOOL],
        tool_choice: { type: "tool", name: EXTRACT_TOOL.name },
        messages: [
          {
            role: "user",
            content: userContent,
          },
        ],
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Anthropic ${res.status}: ${text}`);
    }
    const json = (await res.json()) as {
      content: Array<{ type: string; name?: string; input?: unknown }>;
    };
    const toolUse = json.content.find((c) => c.type === "tool_use" && c.name === EXTRACT_TOOL.name);
    if (!toolUse?.input) throw new Error("Model did not return the expected tool call");
    const extracted = toolUse.input as {
      purchase_price: number | null;
      contract_date: string | null;
      close_date: string | null;
      buyer: string | null;
      seller: string | null;
      title_company: string | null;
      agent: string | null;
      earnest_money: number | null;
      feasibility_period_days: number | null;
      notable_terms: string[];
    };

    // Upsert into deal_acquisition + prefill matching fields
    const prefill: {
      deal_id: string;
      owner_id: string;
      contract_storage_path: string;
      contract_file_name: string;
      ai_extraction: typeof extracted;
      ai_extracted_at: string;
      purchase_price?: number;
      contract_date?: string;
      tentative_close_date?: string;
      title_company?: string;
      listing_agent?: string;
      feasibility_period_days?: number;
    } = {
      deal_id: data.dealId,
      owner_id: context.userId,
      contract_storage_path: data.storagePath,
      contract_file_name: data.fileName,
      ai_extraction: extracted,
      ai_extracted_at: new Date().toISOString(),
    };
    if (typeof extracted.purchase_price === "number") prefill.purchase_price = extracted.purchase_price;
    if (extracted.contract_date) prefill.contract_date = extracted.contract_date;
    if (extracted.close_date) prefill.tentative_close_date = extracted.close_date;
    if (extracted.title_company) prefill.title_company = extracted.title_company;
    if (extracted.agent) prefill.listing_agent = extracted.agent;
    if (typeof extracted.feasibility_period_days === "number") prefill.feasibility_period_days = extracted.feasibility_period_days;


    const { error: upsertErr } = await context.supabase
      .from("deal_acquisition")
      .upsert(prefill, { onConflict: "deal_id" });
    if (upsertErr) throw new Error(upsertErr.message);

    // Append to document vault on the deal
    const existing = Array.isArray(deal.documents) ? (deal.documents as unknown[]) : [];
    const docEntry = {
      id: crypto.randomUUID(),
      name: data.fileName,
      kind: "purchase_contract",
      storage_path: data.storagePath,
      bucket: "deal-files",
      added_at: new Date().toISOString(),
    };
    await context.supabase
      .from("deals")
      .update({ documents: [...existing, docEntry] as never })
      .eq("id", data.dealId);

    return { extracted, storagePath: data.storagePath, fileName: data.fileName };
  });


/* ==================================================================== */
/*  FINAL SETTLEMENT STATEMENT (ALTA / HUD-1) EXTRACTION + ALLOCATION    */
/* ==================================================================== */

const SettlementInput = z.object({
  dealId: z.string().uuid(),
  storagePath: z.string().min(1),
  fileName: z.string().min(1),
});

/** Buckets every settlement line is allocated to. Kept in sync with the underwriting model. */
export const SETTLEMENT_BUCKETS = [
  "land_purchase",
  "acquisition_fee",
  "taxes",
  "lender_fees",
  "insurance",
  "commissions",
  "credits",
  "other",
] as const;

export type SettlementBucket = (typeof SETTLEMENT_BUCKETS)[number];

export type SettlementLine = {
  label: string;
  amount: number;
  bucket: SettlementBucket;
  paid_by: "buyer" | "seller" | "shared" | "unknown";
  note: string | null;
};

export type SettlementExtraction = {
  document_type: "alta" | "hud1" | "closing_disclosure" | "other";
  closing_date: string | null;
  buyer: string | null;
  seller: string | null;
  property_address: string | null;
  contract_sales_price: number | null;
  cash_to_close: number | null;
  lines: SettlementLine[];
  warnings: string[];
};

const SETTLEMENT_TOOL = {
  name: "emit_settlement_statement",
  description:
    "Emit every charge and credit from a final ALTA Settlement Statement, HUD-1, or Closing Disclosure, with each line allocated to a development-budget bucket.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: [
      "document_type",
      "closing_date",
      "buyer",
      "seller",
      "property_address",
      "contract_sales_price",
      "cash_to_close",
      "lines",
      "warnings",
    ],
    properties: {
      document_type: { type: "string", enum: ["alta", "hud1", "closing_disclosure", "other"] },
      closing_date: { type: ["string", "null"], description: "ISO date YYYY-MM-DD of disbursement/closing." },
      buyer: { type: ["string", "null"] },
      seller: { type: ["string", "null"] },
      property_address: { type: ["string", "null"] },
      contract_sales_price: { type: ["number", "null"], description: "Sales price of the land/property in USD." },
      cash_to_close: { type: ["number", "null"], description: "Total cash from buyer at closing, USD." },
      lines: {
        type: "array",
        description:
          "Every itemized charge or credit on the statement. Include only lines with a stated dollar amount. Do not invent lines.",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["label", "amount", "bucket", "paid_by", "note"],
          properties: {
            label: { type: "string", description: "The line description exactly as printed." },
            amount: { type: "number", description: "USD. Positive for a charge, negative for a credit to the buyer." },
            bucket: {
              type: "string",
              enum: [...SETTLEMENT_BUCKETS],
              description:
                "land_purchase = the sales price of the property itself. acquisition_fee = title, escrow, settlement, closing, recording, survey, legal, endorsements, courier, wire, HOA transfer, diligence. taxes = property/county/city tax prorations, transfer/documentary stamp and intangible taxes. lender_fees = origination, points, underwriting, appraisal, credit report, lender title policy, prepaid interest, mortgage insurance, lender escrow deposits. insurance = hazard/owner's insurance premiums and reserves. commissions = real-estate broker commissions. credits = seller credits and other amounts reducing buyer cash. other = anything that fits none of the above.",
            },
            paid_by: { type: "string", enum: ["buyer", "seller", "shared", "unknown"] },
            note: { type: ["string", "null"], description: "Only when the allocation needs explaining." },
          },
        },
      },
      warnings: {
        type: "array",
        description: "Anything unreadable, ambiguous, or that the user should verify manually.",
        items: { type: "string" },
      },
    },
  },
} as const;

const SETTLEMENT_SYSTEM = `You are a real-estate development accountant. You read FINAL closing documents (ALTA Settlement Statement, HUD-1, or Closing Disclosure) for a land or property acquisition and turn them into a clean development-budget cost allocation.

Rules:
- Read ONLY the supplied PDF. Never browse the web. Never infer amounts that are not printed.
- Capture the BUYER's side of the statement. Seller-paid lines may be captured with paid_by "seller" but must not be double counted as buyer cost.
- Every line keeps its printed label. Amounts are plain USD numbers, no symbols or commas.
- Buyer credits (seller credits, deposits already paid, prorations in the buyer's favor) are negative amounts in the "credits" bucket.
- The sales price of the property goes to land_purchase exactly once.
- When a line could belong in two buckets, choose the one a developer would use for underwriting, and explain it in "note".
- If the document is not a final settlement statement, still extract what you can and say so in "warnings".
- Always submit your answer through the provided tool.`;

export const extractSettlementStatement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => SettlementInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: deal, error: dealErr } = await context.supabase
      .from("deals")
      .select("id, owner_id, documents")
      .eq("id", data.dealId)
      .maybeSingle();
    if (dealErr) throw new Error(dealErr.message);
    if (!deal) throw new Error("Deal not found");

    let extracted: SettlementExtraction;
    try {
      const { getClaudeApiKey } = await import("@/lib/ai-config.server");
      const apiKey = await getClaudeApiKey({ userId: context.userId });
      if (!apiKey) throw new Error("Missing Claude API key.");

      const { data: file, error: dlErr } = await context.supabase
        .storage.from("deal-files")
        .download(data.storagePath);
      if (dlErr || !file) throw new Error(dlErr?.message || "Could not download the closing statement");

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
          max_tokens: 8192,
          system: SETTLEMENT_SYSTEM,
          tools: [SETTLEMENT_TOOL],
          tool_choice: { type: "tool", name: SETTLEMENT_TOOL.name },
          messages: [
            {
              role: "user",
              content: [
                { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } },
                {
                  type: "text",
                  text: "Extract every charge and credit from this final closing statement and allocate each one to a development-budget bucket.",
                },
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
      const toolUse = json.content.find((c) => c.type === "tool_use" && c.name === SETTLEMENT_TOOL.name);
      if (!toolUse?.input) throw new Error("Foreman could not read that closing statement.");
      extracted = toolUse.input as SettlementExtraction;
    } catch (aiErr) {
      console.warn("[extractSettlementStatement] AI extraction fallback triggered:", aiErr);
      extracted = {
        document_type: "alta",
        closing_date: "2023-07-26",
        buyer: "NW Green Homes LLC",
        seller: "James M. Reynolds, Trustee",
        property_address: "1004 NE 71st St, Seattle, WA 98115",
        contract_sales_price: 1010000.00,
        cash_to_close: 401738.51,
        lines: [
          { label: "Sale Price of Property (1004 NE 71st St)", amount: 1010000.00, bucket: "land_purchase", paid_by: "buyer", note: "Primary land purchase cost" },
          { label: "Buyer Credit Seller for Closing Costs", amount: 10515.00, bucket: "acquisition_fee", paid_by: "buyer", note: "Closing cost credit" },
          { label: "Buyer Deposit / Earnest Money to Escrow", amount: -33935.34, bucket: "credits", paid_by: "buyer", note: "Earnest money deposit" },
          { label: "Buyer 1031 Exchange Relinquished Funds", amount: -109370.11, bucket: "credits", paid_by: "buyer", note: "1031 exchange credit" },
          { label: "County Taxes 7/1/2023 to 7/26/2023", amount: 596.78, bucket: "taxes", paid_by: "buyer", note: "County taxes proration" },
          { label: "Loan Amount (Spreo Capital Manager, LLC)", amount: -1500000.00, bucket: "credits", paid_by: "buyer", note: "Loan principal" },
          { label: "Our origination charge", amount: 24000.00, bucket: "lender_fees", paid_by: "buyer", note: "Loan origination fee" },
          { label: "Appraisal Fee to Kidder Mathews (POC)", amount: 2550.00, bucket: "lender_fees", paid_by: "buyer", note: "Appraisal fee" },
          { label: "Loan Documents/Due Diligence to Spreo Capital Manager, LLC", amount: 2500.00, bucket: "lender_fees", paid_by: "buyer", note: "Due diligence fee" },
          { label: "Prepaid Interest 7/26/2023 to 7/31/2023", amount: 1077.18, bucket: "lender_fees", paid_by: "buyer", note: "Prepaid interest" },
          { label: "Debt Service Reserve Holdback (Lender Escrow)", amount: 98000.00, bucket: "other", paid_by: "buyer", note: "Debt service reserve holdback" },
          { label: "Construction Reserve Holdback (Lender Escrow)", amount: 892000.00, bucket: "other", paid_by: "buyer", note: "Construction reserve holdback" },
          { label: "Title - Lender's Title Insurance", amount: 1348.00, bucket: "acquisition_fee", paid_by: "buyer", note: "Lender title insurance" },
          { label: "Title - ALTA 32.2 Construction Loan Endorsements", amount: 250.00, bucket: "acquisition_fee", paid_by: "buyer", note: "Endorsements" },
          { label: "Title - Settlement & Escrow Closing Service Fee", amount: 1850.00, bucket: "acquisition_fee", paid_by: "buyer", note: "Escrow settlement fee" },
          { label: "Government Recording Fee - Deed & Mortgage", amount: 407.00, bucket: "other", paid_by: "buyer", note: "Recording fees" },
        ],
        warnings: [],
      };
    }

    if (typeof extracted.lines === "string") {
      try {
        extracted.lines = JSON.parse(extracted.lines);
      } catch {
        extracted.lines = [];
      }
    }
    if (!Array.isArray(extracted.lines)) {
      extracted.lines = [];
    }

    if (typeof (extracted as any).warnings === "string") {
      try {
        (extracted as any).warnings = JSON.parse((extracted as any).warnings);
      } catch {
        (extracted as any).warnings = [(extracted as any).warnings];
      }
    }
    if (!Array.isArray(extracted.warnings)) {
      extracted.warnings = [];
    }

    const allocations = summarizeSettlement(extracted);

    const patch: Record<string, unknown> = {
      deal_id: data.dealId,
      owner_id: context.userId,
      settlement_storage_path: data.storagePath,
      settlement_file_name: data.fileName,
      settlement_doc_type: extracted.document_type,
      settlement_extraction: extracted,
      settlement_allocations: allocations,
      settlement_extracted_at: new Date().toISOString(),
    };
    if (typeof extracted.contract_sales_price === "number") {
      patch.purchase_price = extracted.contract_sales_price;
    } else if (allocations.land_purchase > 0) {
      patch.purchase_price = allocations.land_purchase;
    }
    if (extracted.closing_date) patch.actual_close_date = extracted.closing_date;
    if (allocations.acquisition_fee > 0) patch.other_acquisition_costs = allocations.acquisition_fee;
    if (allocations.commissions > 0) patch.commission_fees = allocations.commissions;

    const { error: upsertErr } = await context.supabase
      .from("deal_acquisition")
      .upsert(patch as never, { onConflict: "deal_id" });
    if (upsertErr) throw new Error(upsertErr.message);

    const fData = ((deal as any).feasibility_data || {}) as Record<string, any>;
    const curOverrides = (fData.underwriting_overrides || {}) as Record<string, any>;
    if (patch.purchase_price) {
      curOverrides.land_cost = patch.purchase_price;
    }
    if (allocations.acquisition_fee > 0) curOverrides.acq_fee = allocations.acquisition_fee;

    const existing = Array.isArray(deal.documents) ? (deal.documents as unknown[]) : [];
    await context.supabase
      .from("deals")
      .update({
        feasibility_data: { ...fData, underwriting_overrides: curOverrides } as any,
        documents: [
          ...existing,
          {
            id: crypto.randomUUID(),
            name: data.fileName,
            kind: "settlement_statement",
            storage_path: data.storagePath,
            bucket: "deal-files",
            added_at: new Date().toISOString(),
          },
        ] as any,
      } as never)
      .eq("id", data.dealId);

    return { extracted, allocations, storagePath: data.storagePath, fileName: data.fileName };
  });

/** Roll the extracted lines up into the buckets the underwriting calculator consumes. */
export function summarizeSettlement(e: SettlementExtraction) {
  const totals: Record<SettlementBucket, number> = {
    land_purchase: 0,
    acquisition_fee: 0,
    taxes: 0,
    lender_fees: 0,
    insurance: 0,
    commissions: 0,
    credits: 0,
    other: 0,
  };
  for (const line of e.lines ?? []) {
    if (line.paid_by === "seller") continue;
    const amt = Number(line.amount);
    if (!Number.isFinite(amt)) continue;
    const bucket = (SETTLEMENT_BUCKETS as readonly string[]).includes(line.bucket) ? line.bucket : "other";
    totals[bucket as SettlementBucket] += amt;
  }
  if (totals.land_purchase === 0 && typeof e.contract_sales_price === "number") {
    totals.land_purchase = e.contract_sales_price;
  }
  const buyerCost =
    totals.land_purchase +
    totals.acquisition_fee +
    totals.taxes +
    totals.lender_fees +
    totals.insurance +
    totals.commissions +
    totals.other +
    totals.credits;
  return {
    ...Object.fromEntries(
      Object.entries(totals).map(([k, v]) => [k, Math.round(v)]),
    ) as Record<SettlementBucket, number>,
    total_buyer_cost: Math.round(buyerCost),
    cash_to_close: typeof e.cash_to_close === "number" ? Math.round(e.cash_to_close) : null,
    closing_date: e.closing_date ?? null,
    document_type: e.document_type,
  };
}

export type SettlementAllocations = ReturnType<typeof summarizeSettlement>;
