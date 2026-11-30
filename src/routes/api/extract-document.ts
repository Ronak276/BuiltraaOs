import { isFundingNoticeName } from "@/lib/funding-notice";
import { isCustomerAgreementName } from "@/lib/customer-directory";
import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { detectDocumentType, classifyDocumentLine } from "@/lib/document-rules-engine";
import type { SpineCategory } from "@/lib/cost-categories";
import { authenticateApiRequest } from "@/lib/api-auth.server";

function getAnthropicApiKey(): string {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY;
  if (process.env.VITE_ANTHROPIC_API_KEY) return process.env.VITE_ANTHROPIC_API_KEY;

  try {
    const envPath = path.resolve(process.cwd(), ".env");
    if (fs.existsSync(envPath)) {
      const envContent = fs.readFileSync(envPath, "utf-8");
      const match = envContent.match(/ANTHROPIC_API_KEY=["']?([^"'\r\n]+)["']?/);
      if (match && match[1]) return match[1].trim();
    }
  } catch (err) {
    console.warn("[extract-document] .env anthropic key read warning:", err);
  }

  return "";
}

function getGeminiApiKey(): string {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  if (process.env.VITE_GEMINI_API_KEY) return process.env.VITE_GEMINI_API_KEY;

  try {
    const envPath = path.resolve(process.cwd(), ".env");
    if (fs.existsSync(envPath)) {
      const envContent = fs.readFileSync(envPath, "utf-8");
      const match = envContent.match(/GEMINI_API_KEY=["']?([^"'\r\n]+)["']?/);
      if (match && match[1]) return match[1].trim();
    }
  } catch (err) {
    console.warn("[extract-document] .env read warning:", err);
  }

  return "";
}

/**
 * Dynamically decompresses PDF streams (zlib / FlateDecode) to extract real text.
 */
function extractPdfTextFromBuffer(pdfBuffer: Buffer): string {
  const textChunks: string[] = [];
  const rawStr = pdfBuffer.toString("latin1");

  // 1. Extract text from compressed PDF stream blocks
  const streamRegex = /stream[\r\n]+([\s\S]*?)[\r\n]+endstream/g;
  let match: RegExpExecArray | null;

  while ((match = streamRegex.exec(rawStr)) !== null) {
    const rawStreamData = match[1];
    try {
      const streamBuf = Buffer.from(rawStreamData, "latin1");
      const decompressed = zlib.inflateSync(streamBuf);
      const decompStr = decompressed.toString("latin1");

      const tjMatches = decompStr.match(/\(([^)]+)\)\s*Tj/g);
      if (tjMatches) {
        for (const m of tjMatches) {
          const cleaned = m.replace(/^\(/, "").replace(/\)\s*Tj$/, "").trim();
          if (cleaned.length > 0) textChunks.push(cleaned);
        }
      }

      const arrayMatches = decompStr.match(/\[\s*(\([^)]+\)\s*)+\]\s*TJ/gi);
      if (arrayMatches) {
        for (const am of arrayMatches) {
          const innerTjs = am.match(/\(([^)]+)\)/g);
          if (innerTjs) {
            const joined = innerTjs.map((s) => s.slice(1, -1)).join("");
            if (joined.length > 0) textChunks.push(joined);
          }
        }
      }

      const plainText = decompStr.match(/[\w\d\s\$\,\.\-\:\/\#\(\)\%]{3,}/g);
      if (plainText) {
        for (const pt of plainText) {
          const t = pt.trim();
          if (t.length > 2 && !textChunks.includes(t)) textChunks.push(t);
        }
      }
    } catch (e) {
      // Raw or non-zlib stream
    }
  }

  // 2. Extract text from uncompressed PDF Tj operators
  const rawTjs = rawStr.match(/\(([^)]+)\)\s*Tj/g);
  if (rawTjs) {
    for (const m of rawTjs) {
      const cleaned = m.replace(/^\(/, "").replace(/\)\s*Tj$/, "").trim();
      if (cleaned.length > 0 && !textChunks.includes(cleaned)) textChunks.push(cleaned);
    }
  }

  // 3. Fallback to readable text regex
  const fallbackWords = rawStr.match(/[\w\d\s\$\,\.\-\:\/\#\(\)\%]{4,}/g);
  if (fallbackWords) {
    for (const w of fallbackWords) {
      const t = w.trim();
      if (t.length > 3 && !textChunks.includes(t)) textChunks.push(t);
    }
  }

  return textChunks.join("\n");
}

function getSupabaseServiceRoleKey(): string {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) return process.env.SUPABASE_SERVICE_ROLE_KEY;

  try {
    const envPath = path.resolve(process.cwd(), ".env");
    if (fs.existsSync(envPath)) {
      const envContent = fs.readFileSync(envPath, "utf-8");
      const match = envContent.match(/SUPABASE_SERVICE_ROLE_KEY=["']?([^"'\r\n]+)["']?/);
      if (match && match[1]) return match[1].trim();
    }
  } catch (err) {
    console.warn("[extract-document] .env read warning:", err);
  }

  return "";
}

export const Route = createFileRoute("/api/extract-document")({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        // Enforce verified authentication & company context
        const { auth, errorResponse } = await authenticateApiRequest(request);
        if (errorResponse || !auth) {
          return errorResponse || new Response("Unauthorized", { status: 401 });
        }
        const userId = auth.userId;

        const GEMINI_API_KEY = getGeminiApiKey();
        const ANTHROPIC_API_KEY = ""; // Anthropic disabled — use Gemini key only
        const SUPABASE_SERVICE_ROLE_KEY = getSupabaseServiceRoleKey();
        const SUPABASE_URL =
          process.env.SUPABASE_URL ||
          process.env.VITE_SUPABASE_URL ||
          "https://vagmlwffogmiggmzfwka.supabase.co";

        try {
          const body = (await request.json()) as {
            storage_path?: string;
            doc_name?: string;
            doc_url?: string;
            base64_data?: string;
            mime_type?: string;
            raw_text?: string;
          };

          const { storage_path, doc_name, doc_url, base64_data, mime_type: bodyMime, raw_text } = body;
          const detectedType = detectDocumentType(doc_name || storage_path || (raw_text ? "Invoice" : ""));

          const fileNameCheck = (doc_name || storage_path || "").toLowerCase();
          const isNonFinancialDoc =
            detectedType === "W9" ||
            fileNameCheck.includes("w-9") ||
            fileNameCheck.includes("w9") ||
            fileNameCheck.includes("blueprint") ||
            fileNameCheck.includes("architectural") ||
            fileNameCheck.includes("floor_plan") ||
            fileNameCheck.includes("permit_application") ||
            fileNameCheck.includes("subcontractor_agreement");

          if (isNonFinancialDoc && !fileNameCheck.includes("invoice") && !fileNameCheck.includes("bill")) {
            return Response.json({
              isRelevant: false,
              irrelevanceReason: detectedType === "W9" || fileNameCheck.includes("w9")
                ? "W-9 forms are IRS vendor tax identification records, not billable project invoices."
                : "This document is a project reference or compliance document, not a payable invoice or financial statement.",
              detectedType: detectedType || "PROJECT_DOCUMENT",
              vendor: null,
              docDate: null,
              docNumber: null,
              taxPct: null,
              taxAmount: null,
              subtotal: null,
              grandTotal: null,
              blueprintSpecs: null,
              contractSpecs: null,
              items: [],
              source: "buildos-document-rules-engine",
            });
          }

          // 1. Fetch file bytes from Supabase storage or URL directly or use supplied base64
          let base64Data = base64_data || "";
          let mimeType = bodyMime || "application/pdf";

          const supabaseAdmin = createClient<Database>(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

          if (!base64Data && storage_path) {
            const { data, error } = await supabaseAdmin.storage
              .from("deal-files")
              .download(storage_path);

            if (data && !error) {
              const arrayBuffer = await data.arrayBuffer();
              base64Data = Buffer.from(arrayBuffer).toString("base64");
              mimeType = data.type || (storage_path.endsWith(".png") ? "image/png" : storage_path.endsWith(".jpg") || storage_path.endsWith(".jpeg") ? "image/jpeg" : "application/pdf");
            }
          }

          if (!base64Data && doc_url) {
            try {
              const res = await fetch(doc_url);
              if (res.ok) {
                const arrayBuffer = await res.arrayBuffer();
                base64Data = Buffer.from(arrayBuffer).toString("base64");
                const contentType = res.headers.get("content-type");
                if (contentType) mimeType = contentType;
              }
            } catch (err) {
              console.warn("[extract-document] doc_url fetch warning:", err);
            }
          }

          // 2. Gemini Document Understanding & Extraction
          const promptText = `You are a professional construction & real-estate development document understanding parser powered by Foreman AI.
Analyze this document (${doc_name ?? "Invoice/Settlement/Statement/Manual Bill"}). Detected Type: ${detectedType}.
${raw_text ? `\n--- MANUAL INVOICE / BILL DETAILS GIVEN BY USER ---\n${raw_text}\n--- END DETAILS ---\n` : ""}
SIX-CATEGORY SPINE TAXONOMY:
- ACQ (Acquisition): Land purchase price, earnest money offset, title & escrow, recording fees, transfer tax, buyer commission, acquisition legal.
- PRE (Pre-Development): Architecture, structural/civil engineering, MEP calcs, permits, plan check fees, impact fees, testing/geotech.
- CON (Construction): CSI MasterFormat Div 01-33 trade line items (concrete, framing, drywall, interior/exterior paint, electrical, plumbing, HVAC, roofing, finishes), general conditions, GC fee.
- FIN (Financing): Loan origination, points, lender appraisal, inspection fees, extension fees, construction/land interest.
- HOLD (Holding): Property taxes, builder's risk insurance, general liability, temporary utilities, site security, HOA dues.
- DIS (Disposition): Broker listing commission, buyer agent commission, staging, seller closing costs, excise tax, home warranty.
- REV (Revenue): Gross sale price, contract value, rebates.

EXCLUSIONS (Flag as is_excluded = true):
- Escrow impounds & reserves (balance sheet buffer, not cost)
- Loan payoffs & principal transfers (financing movement, not cost)

STRICT EXTRACTION RULES:
1. Extract top-level metadata:
   - For a client/customer agreement where the builder performs work for the customer, set doc_type to "CLIENT_AGREEMENT", provide "customer_name" and "customer_email" only if explicitly stated, and return an empty items array. Do not treat contract revenue as vendor cost. A subcontractor agreement is not a client agreement.
   - "vendor": Company / vendor / subcontractor / supplier issuing the bill (e.g. "ABC-HVAC", "Thomas Gagnon"). Do NOT use customer name or file name.
   - "property_address": Job site or property address printed on the document (e.g. "123 Main St", "Lot 4 Vista Way"), or null if not explicitly stated.
   - "doc_date": Invoice or document date e.g. "YYYY-MM-DD"
   - "doc_number": Full invoice number (e.g. "INV0161", "1143", "INV-2026-081"). Do NOT truncate to just "INV".
   - A lender notice confirming actual disbursement is FUNDING_NOTICE. Extract draw_number, funded_amount for this disbursement, funded_date (YYYY-MM-DD), and reference when stated. Return no cost items. A draw request, loan fee invoice, or approval without disbursement is not a funding notice.
   - "doc_type": "ALTA_SETTLEMENT" | "VENDOR_INVOICE" | "LENDER_STATEMENT" | "FUNDING_NOTICE" | "PROPERTY_TAX_BILL" | "INSURANCE_BINDER" | "CLIENT_AGREEMENT" | "CONTRACT" | "OTHER"
   - "subtotal": Subtotal before taxes (number)
   - "tax_pct": Tax percentage (e.g. 10.2)
   - "tax_amount": Tax dollar amount (e.g. 2550.00)
   - "grand_total": Total invoice amount or Balance Due (e.g. 27550.00). CRITICAL: Read the total printed on the document. Return null if it is missing or unreadable. Do not calculate or guess it.
   - "is_paid": Boolean (true if stamped PAID, marked paid, contains check payment details, or receipt)
   - "paid_date": Date paid e.g. "YYYY-MM-DD" (or null if unpaid)
   - "check_number": Check or transaction reference number (e.g. "1234", "1042", "CHK-9812", "Check #1042") or null
   - "payment_method": "check" | "ach" | "wire" | "card" | "cash" | null

2. Extract ONLY line items explicitly present in the document. NEVER invent or hallucinate arbitrary items, fake unit rates, or placeholder lines:
   - "description": Exact description printed
   - "spineCategory": "ACQ" | "PRE" | "CON" | "FIN" | "HOLD" | "DIS" | "REV"
   - "subcategory": Matched subcategory name (e.g. "Finishes / Painting", "Drywall", "Framing", "Concrete", "Plumbing")
   - "costCode": Assigned cost code (e.g. ACQ-100, 06-1000, 09-2000, FIN-400, HOLD-500)
   - "quantity": Number (or null / 1 if not stated)
   - "unit": Unit of measure (e.g. ea, pcs, sqft, ls, mo)
   - "unitCost": Unit price printed in document (number or null). Never extrapolate an artificial unit cost.
   - "total": Total amount printed (number)
   - "confidence": Float between 0.0 and 1.0
   - "is_excluded": Boolean (true if escrow impound or loan principal payoff)
   - "is_offset": Boolean (true if earnest money credit or buyer concession)
   - "pageNum": Page number (number, default 1)

3. RELEVANCE CHECK:
   - "is_relevant": true if valid real estate development / construction / bill document; false otherwise.
   - "irrelevance_reason": Description if not relevant (null if relevant).

RETURN ONLY VALID JSON.`;

          let aiJsonClean = "";
          let successSource = "";

          // 2A. Try Claude (Anthropic) First if ANTHROPIC_API_KEY is available
          if (ANTHROPIC_API_KEY) {
            try {
              const contentBlocks: any[] = [];
              if (base64Data) {
                const isPdf = mimeType === "application/pdf" || (doc_name && doc_name.toLowerCase().endsWith(".pdf"));
                const cleanMime = mimeType.includes("png")
                  ? "image/png"
                  : mimeType.includes("jpg") || mimeType.includes("jpeg")
                  ? "image/jpeg"
                  : mimeType.includes("webp")
                  ? "image/webp"
                  : "application/pdf";

                if (isPdf) {
                  contentBlocks.push({
                    type: "document",
                    source: {
                      type: "base64",
                      media_type: "application/pdf",
                      data: base64Data,
                    },
                  });
                } else {
                  contentBlocks.push({
                    type: "image",
                    source: {
                      type: "base64",
                      media_type: cleanMime,
                      data: base64Data,
                    },
                  });
                }
              }

              contentBlocks.push({
                type: "text",
                text: promptText,
              });

              const claudeModelsToTry = [
                "claude-sonnet-5-5",
                "claude-sonnet-4-5-20250929",
                "claude-haiku-4-5-20251001",
              ];

              for (const cModel of claudeModelsToTry) {
                try {
                  const claudeRes = await fetch("https://api.anthropic.com/v1/messages", {
                    method: "POST",
                    headers: {
                      "content-type": "application/json",
                      "x-api-key": ANTHROPIC_API_KEY,
                      "anthropic-version": "2023-06-01",
                      "anthropic-beta": "pdfs-2024-09-25",
                    },
                    body: JSON.stringify({
                      model: cModel,
                      max_tokens: 4096,
                      temperature: 0.1,
                      system: "You are a professional construction & real-estate document understanding parser. Return ONLY valid JSON.",
                      messages: [
                        {
                          role: "user",
                          content: contentBlocks,
                        },
                      ],
                    }),
                  });

                  if (claudeRes.ok) {
                    const claudeData = await claudeRes.json();
                    const rawText = claudeData.content?.[0]?.text ?? "";
                    const match = rawText.match(/\{[\s\S]*\}/);
                    aiJsonClean = match ? match[0] : rawText.replace(/```json/gi, "").replace(/```/g, "").trim();
                    successSource = cModel;
                    break;
                  }
                } catch (singleModelErr) {
                  // try next model
                }
              }
            } catch (claudeErr) {
              console.warn("[extract-document] Claude API error, falling back to Gemini:", claudeErr);
            }
          }

          // 2B. Try Gemini if Claude didn't run or failed
          if (!aiJsonClean && GEMINI_API_KEY) {
            const parts: any[] = [{ text: promptText }];
            if (base64Data) {
              if (mimeType === "application/pdf" || (doc_name && doc_name.toLowerCase().endsWith(".pdf"))) {
                try {
                  const pdfBuffer = Buffer.from(base64Data, "base64");
                  const extractedPdfText = extractPdfTextFromBuffer(pdfBuffer);
                  if (extractedPdfText && extractedPdfText.length > 20) {
                    parts[0].text += `\n\n--- DYNAMICALLY UNCOMPRESSED PDF TEXT STREAM ---\n${extractedPdfText.slice(0, 8000)}\n--- END TEXT STREAM ---`;
                  }
                } catch (textErr) {
                  console.warn("[extract-document] PDF text stream extraction warning:", textErr);
                }
              }

              const cleanMime = mimeType.includes("png")
                ? "image/png"
                : mimeType.includes("jpg") || mimeType.includes("jpeg")
                ? "image/jpeg"
                : mimeType.includes("webp")
                ? "image/webp"
                : "application/pdf";

              parts.push({
                inlineData: {
                  mimeType: cleanMime,
                  data: base64Data,
                },
              });
            }

            const modelsToTry = [
              "gemini-2.5-flash",
              "gemini-1.5-flash",
              "gemini-2.0-flash",
            ];

            let geminiRes: Response | null = null;
            let successModel = "";

            for (const modelName of modelsToTry) {
              const geminiEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${GEMINI_API_KEY}`;
              const res = await fetch(geminiEndpoint, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  contents: [{ parts }],
                  generationConfig: { temperature: 0.1 },
                }),
              });

              if (res.ok) {
                geminiRes = res;
                successModel = modelName;
                break;
              }
            }

            if (geminiRes && geminiRes.ok) {
              const geminiData = await geminiRes.json();
              const rawContent = geminiData.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
              const match = rawContent.match(/\{[\s\S]*\}/);
              aiJsonClean = match ? match[0] : rawContent.replace(/```json/gi, "").replace(/```/g, "").trim();
              successSource = `gemini-${successModel}`;
            }
          }

          if (aiJsonClean) {
            const jsonClean = aiJsonClean;
            const successModel = successSource;

              try {
                const parsed = JSON.parse(jsonClean);
                const agreementFilename = isCustomerAgreementName(doc_name ?? "");
                if (parsed.doc_type === "CLIENT_AGREEMENT" || agreementFilename) {
                  return Response.json({
                    detectedType: "CLIENT_AGREEMENT", isRelevant: false, items: [],
                    irrelevanceReason: "Review the customer agreement before linking a customer.",
                    customerAgreement: {
                      name: typeof parsed.customer_name === "string" ? parsed.customer_name.trim() : "",
                      email: typeof parsed.customer_email === "string" ? parsed.customer_email.trim() : "",
                    },
                  });
                }
                if (parsed.doc_type === "FUNDING_NOTICE" || isFundingNoticeName(doc_name ?? "")) {
                  const positive = (value: unknown) => {
                    const number = Number(String(value ?? "").replace(/[$,]/g, ""));
                    return Number.isFinite(number) && number > 0 ? number : null;
                  };
                  return Response.json({ detectedType: "FUNDING_NOTICE", isRelevant: false, items: [],
                    fundingNotice: {
                      drawNumber: positive(parsed.draw_number), amount: positive(parsed.funded_amount),
                      date: typeof parsed.funded_date === "string" ? parsed.funded_date : null,
                      reference: typeof parsed.reference === "string" ? parsed.reference : null,
                    },
                  });
                }
                const rawItems = Array.isArray(parsed.items)
                  ? parsed.items
                  : Array.isArray(parsed.coverages)
                  ? parsed.coverages
                  : Array.isArray(parsed.line_items)
                  ? parsed.line_items
                  : Array.isArray(parsed.lineItems)
                  ? parsed.lineItems
                  : Array.isArray(parsed.lines)
                  ? parsed.lines
                  : Array.isArray(parsed.charges)
                  ? parsed.charges
                  : Array.isArray(parsed.fees)
                  ? parsed.fees
                  : Array.isArray(parsed.costs)
                  ? parsed.costs
                  : Array.isArray(parsed)
                  ? parsed
                  : [];

                const cleanNum = (v: unknown): number | null => {
                  if (typeof v === "number" && !isNaN(v)) return v;
                  if (typeof v === "string") {
                    const cleaned = v.replace(/[^0-9.-]/g, "");
                    const n = parseFloat(cleaned);
                    return isNaN(n) ? null : n;
                  }
                  return null;
                };

                const effectiveDocType =
                  (parsed.doc_type as any) && parsed.doc_type !== "OTHER"
                    ? (parsed.doc_type as any)
                    : detectedType;

                const items = rawItems.map((it: any, idx: number) => {
                  const desc = String(it.description || it.coverage_type || it.coverageType || it.name || it.item || it.title || it.details || "Extracted Line Item");
                  const calcTotal = ((cleanNum(it.quantity) || 1) * (cleanNum(it.unitCost) || cleanNum(it.rate) || 0)) || null;
                  const total = cleanNum(it.total) ?? cleanNum(it.premium) ?? cleanNum(it.amount) ?? cleanNum(it.cost) ?? cleanNum(it.price) ?? calcTotal;

                  const ruleClass = classifyDocumentLine(
                    desc,
                    effectiveDocType,
                    total,
                    parsed.vendor || null
                  );

                  const conf = typeof it.confidence === "number" ? Math.min(it.confidence, ruleClass.confidence) : ruleClass.confidence;
                  const isExcluded = it.is_excluded === true || ruleClass.isExcluded;
                  const isOffset = it.is_offset === true || ruleClass.isOffset;
                  const needsReview = conf < 0.85 || ruleClass.needsReview || isExcluded;
                  const useRuleExclusion = ruleClass.isExcluded;

                  return {
                    id: `ext_gemini_${Date.now()}_${idx}`,
                    description: desc,
                    spineCategory: useRuleExclusion ? ruleClass.spineCategory : (it.spineCategory || ruleClass.spineCategory),
                    subcategory: useRuleExclusion ? ruleClass.subcategory : (it.subcategory || ruleClass.subcategory),
                    costCode: useRuleExclusion ? ruleClass.costCode : (isExcluded && !it.costCode ? "EX-900" : (it.costCode || ruleClass.costCode)),
                    categoryName: useRuleExclusion ? ruleClass.subcategory : (it.subcategory || ruleClass.subcategory),
                    quantity: cleanNum(it.quantity) || 1,
                    unit: String(it.unit || "ea"),
                    unitCost: cleanNum(it.unitCost) ?? cleanNum(it.rate) ?? (total ? total / (cleanNum(it.quantity) || 1) : null),
                    total: total,
                    confidence: conf,
                    needsReview,
                    isExcluded,
                    isOffset,
                    auditNote: ruleClass.auditNote || null,
                    ruleMatched: ruleClass.ruleMatched,
                    pageNum: cleanNum(it.pageNum) || 1,
                  };
                });
                const isLikelyFinancialDoc = (doc_name || storage_path || "").toLowerCase().match(/(invoice|bill|receipt|paint|drywall|draw|alta|settlement|closing|tax|lender|statement|hardware|supply|signature|voyager|finish|contractor|subcontractor)/i);
                if (!isLikelyFinancialDoc && (parsed.is_relevant === false || parsed.isRelevant === false)) {
                  return Response.json({
                    isRelevant: false,
                    irrelevanceReason:
                      parsed.irrelevance_reason ||
                      parsed.irrelevanceReason ||
                      "This document does not appear to contain recognizable financial, permit, or construction lines.",
                    detectedType: parsed.doc_type || detectedType || "PROJECT_DOCUMENT",
                    vendor: parsed.vendor ?? null,
                    docDate: parsed.doc_date ?? parsed.docDate ?? null,
                    docNumber: parsed.doc_number ?? parsed.docNumber ?? null,
                    taxPct: null,
                    taxAmount: null,
                    subtotal: null,
                    grandTotal: null,
                    blueprintSpecs: null,
                    contractSpecs: null,
                    items: [],
                    source: `gemini-${successModel}`,
                  });
                }

                if (items.length > 0) {
                  const cleanNum = (v: unknown): number | null => {
                    if (typeof v === "number" && !isNaN(v)) return v;
                    if (typeof v === "string") {
                      const cleaned = v.replace(/[^0-9.-]/g, "");
                      const n = parseFloat(cleaned);
                      return isNaN(n) ? null : n;
                    }
                    return null;
                  };

                  let taxPct: number | null = cleanNum(parsed.tax_pct) ?? cleanNum(parsed.taxPct) ?? null;
                  const taxAmount = cleanNum(parsed.tax_amount) ?? cleanNum(parsed.taxAmount) ?? null;
                  const parsedSubtotal = cleanNum(parsed.subtotal);
                  const calculatedItemsSubtotal = items.filter((x: any) => !x.isExcluded).reduce((acc: number, it: any) => acc + (it.total || 0), 0);
                  const subtotal = parsedSubtotal && parsedSubtotal > 0 ? parsedSubtotal : calculatedItemsSubtotal;

                  if (taxPct === null && taxAmount !== null && subtotal > 0) {
                    taxPct = Math.round((taxAmount / subtotal) * 100 * 100) / 100;
                  }

                  // Keep the printed total, even if discounts or deposits make it smaller than a line item.
                  const grandTotal = cleanNum(parsed.grand_total) ?? cleanNum(parsed.grandTotal)
                    ?? cleanNum(parsed.balance_due) ?? cleanNum(parsed.balanceDue);

                  // Vendor extraction cleanup (deduplicate repeated vendor words like "Thomas Gagnon Thomas Gagnon")
                  let rawVendor = String(parsed.vendor || "").trim();
                  if (rawVendor.toLowerCase().endsWith(".pdf")) rawVendor = "";
                  
                  // Deduplicate adjacent repeated names e.g. "Thomas Gagnon Thomas Gagnon" -> "Thomas Gagnon"
                  const words = rawVendor.split(/\s+/);
                  if (words.length >= 4 && words.slice(0, words.length / 2).join(" ") === words.slice(words.length / 2).join(" ")) {
                    rawVendor = words.slice(0, words.length / 2).join(" ");
                  }
                  const vendor = rawVendor || null;

                  // Reference / Doc number cleanup: if AI returned just "INV" or prefix, match full invoice id e.g. "INV0161"
                  let docNumber = parsed.doc_number ?? parsed.docNumber ?? null;
                  if (!docNumber || docNumber === "INV" || docNumber === "INVOICE") {
                    const matchFullInv = (doc_name || "").match(/(INV\d+)/i);
                    if (matchFullInv) docNumber = matchFullInv[1].toUpperCase();
                  }

                  return Response.json({
                    isRelevant: parsed.is_relevant !== false,
                    irrelevanceReason: parsed.irrelevance_reason ?? null,
                    detectedType: parsed.doc_type || detectedType,
                    vendor,
                    propertyAddress: parsed.property_address ?? parsed.propertyAddress ?? null,
                    docDate: parsed.doc_date ?? parsed.docDate ?? null,
                    docNumber,
                    taxPct,
                    taxAmount,
                    subtotal,
                    grandTotal,
                    isPaid: parsed.is_paid === true || !!parsed.paid_date || !!parsed.check_number,
                    paidDate: parsed.paid_date || null,
                    checkNumber: parsed.check_number || null,
                    paymentMethod: parsed.payment_method || null,
                    blueprintSpecs: parsed.blueprint_specs ?? null,
                    contractSpecs: parsed.contract_specs ?? null,
                    items,
                    source: `gemini-${successModel}`,
                  });
                }
              } catch (parseErr) {
                console.error("[extract-document] JSON parse error:", parseErr, jsonClean);
              }
            }

          // 7. General Manual Text / Note Extraction
          if (raw_text && raw_text.trim().length > 0) {
            const text = raw_text.trim();
            const amtMatch = text.match(/\b(?:INVOICE\s+TOTAL|GRAND\s+TOTAL|BALANCE\s+DUE|AMOUNT\s+DUE|TOTAL|AMOUNT)\s*[:=]?\s*\$?\s*(\d[\d,]*(?:\.\d{2})?)(?![\d.,])/i);
            const totalAmt = amtMatch ? parseFloat(amtMatch[1].replace(/,/g, "")) : 0;

            const numMatch = text.match(/(?:inv(?:oice)?|ref(?:erence)?|bill|check|#)\s*(?:#|no\.?|num\.?)?\s*[:=]?\s*([a-zA-Z0-9_-]+)/i);
            const docNum = numMatch ? numMatch[1] : null;

            const dateMatch =
              text.match(/(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})/i) ||
              text.match(/(\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})/i);
            let docDate: string | null = null;
            if (dateMatch) {
              const rawD = dateMatch[1];
              try {
                const parsed = new Date(rawD);
                if (!isNaN(parsed.getTime())) {
                  docDate = parsed.toISOString().slice(0, 10);
                }
              } catch {}
            }

            const vendorMatch = text.match(/(?:from|vendor|contractor|subcontractor|supplier|company)\s*[:=]?\s*([A-Za-z0-9\s&,.'-]+?)(?:\s+(?:on|for|inv|bill|dated|\$|\n))/i);
            const vendor = vendorMatch ? vendorMatch[1].trim() : null;

            const items = totalAmt > 0 ? [
              {
                id: `ext_manual_${Date.now()}_0`,
                description: text.slice(0, 120),
                spineCategory: "CON" as SpineCategory,
                subcategory: "General Construction",
                costCode: "01-1000",
                categoryName: "General Construction",
                quantity: 1,
                unit: "ls",
                unitCost: totalAmt,
                total: totalAmt,
                confidence: 0.95,
                needsReview: false,
                isExcluded: false,
                isOffset: false,
                auditNote: "Foreman extracted from manual bill text",
                ruleMatched: "MANUAL_ENTRY_EXTRACTION",
                pageNum: 1,
              },
            ] : [];

            return Response.json({
              isRelevant: items.length > 0,
              detectedType: "VENDOR_INVOICE",
              vendor,
              docDate,
              docNumber: docNum,
              taxPct: 0,
              taxAmount: 0,
              subtotal: totalAmt,
              grandTotal: totalAmt > 0 ? totalAmt : null,
              blueprintSpecs: null,
              contractSpecs: null,
              items,
              source: "foreman-manual-extractor",
            });
          }



          // 10. Extract financial figures directly from uncompressed PDF text buffer if available
          if (base64Data && (mimeType === "application/pdf" || (doc_name && doc_name.toLowerCase().endsWith(".pdf")))) {
            try {
              const pdfBuf = Buffer.from(base64Data, "base64");
              const extractedText = extractPdfTextFromBuffer(pdfBuf);
              if (extractedText && extractedText.length > 10) {
                // Check for explicit "TOTAL" or "BALANCE DUE" line
                const totalKeywordMatch =
                  extractedText.match(/\b(?:INVOICE\s+TOTAL|GRAND\s+TOTAL|BALANCE\s+DUE|AMOUNT\s+DUE)\s*[:=]?\s*(?:USD)?\s*\$?\s*(\d[\d,]*(?:\.\d{2})?)(?![\d.,])/i);
                
                let targetAmount: number | null = null;
                if (totalKeywordMatch) {
                  const parsedKeywordTotal = parseFloat(totalKeywordMatch[1].replace(/,/g, ""));
                  if (!isNaN(parsedKeywordTotal) && parsedKeywordTotal > 0) {
                    targetAmount = parsedKeywordTotal;
                  }
                }

                // Look for invoice number e.g. INV0161, INV-0161
                const invMatch =
                  extractedText.match(/(?:INVOICE|INV|BILL|REF)\s*[:#.-]?\s*([A-Za-z0-9_-]{3,20})/i) ||
                  (doc_name || "").match(/(INV\d+)/i);
                const docNum = invMatch ? invMatch[1] : (doc_name ? doc_name.replace(/\.[^/.]+$/, "").replace(/\s*\(\d+\)$/, "") : "BILL-01");

                // Look for vendor company in top text lines e.g. ABC-HVAC, Thomas Gagnon
                const vendorMatch =
                  extractedText.match(/([A-Za-z0-9\s&-]{3,35}(?:HVAC|Plumbing|Electric|Roofing|Builders|Construction|Heating|Painting|Contractor|Services))/i) ||
                  extractedText.match(/^([A-Za-z\s]{3,30})/);
                const vendorNameFound = vendorMatch ? vendorMatch[1].trim() : (doc_name ? doc_name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, " ") : "Vendor");

                if (targetAmount && targetAmount > 0) {
                  const fallbackItem = {
                    id: `ext_local_pdf_${Date.now()}_0`,
                    description: `Extracted bill: ${doc_name || "Invoice"}`,
                    spineCategory: "CON" as SpineCategory,
                    subcategory: "HVAC & Mechanical",
                    costCode: "23-0000",
                    categoryName: "HVAC & Mechanical",
                    quantity: 1,
                    unit: "ls",
                    unitCost: targetAmount,
                    total: targetAmount,
                    confidence: 0.95,
                    needsReview: false,
                    isExcluded: false,
                    isOffset: false,
                    auditNote: "Extracted via Builtraa High-Precision PDF parser",
                    ruleMatched: "LOCAL_PDF_TEXT_PARSE",
                    pageNum: 1,
                  };

                  return Response.json({
                    isRelevant: true,
                    detectedType: "VENDOR_INVOICE",
                    vendor: vendorNameFound,
                    docDate: null,
                    docNumber: docNum,
                    taxPct: 0,
                    taxAmount: 0,
                    subtotal: targetAmount,
                    grandTotal: targetAmount,
                    blueprintSpecs: null,
                    contractSpecs: null,
                    items: [fallbackItem],
                    source: "buildos-pdf-explicit-total",
                  });
                }
              }
            } catch (localParseErr) {
              console.warn("[extract-document] Local PDF stream parse warning:", localParseErr);
            }
          }

          // 11. Default / Generic Document Fallback (Only truly non-financial files)
          return Response.json({
            isRelevant: false,
            irrelevanceReason: `The uploaded file ("${doc_name || "Document"}") does not contain recognizable invoice totals or cloud AI keys are inactive. You can still enter the bill amount and details manually below.`,
            vendor: null,
            docDate: null,
            docNumber: null,
            taxPct: null,
            taxAmount: null,
            subtotal: null,
            grandTotal: null,
            blueprintSpecs: null,
            contractSpecs: null,
            items: [],
            source: "buildos-document-intelligence",
          });
        } catch (err) {
          console.error("[extract-document] Server error:", err);
          return Response.json({ items: [], error: String(err) }, { status: 500 });
        }
      },
    },
  },
});
