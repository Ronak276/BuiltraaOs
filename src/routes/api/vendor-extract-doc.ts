import { createFileRoute } from "@tanstack/react-router";
import zlib from "zlib";

function getAnthropicApiKey(): string {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY;
  if (process.env.VITE_ANTHROPIC_API_KEY) return process.env.VITE_ANTHROPIC_API_KEY;
  return "";
}

function getGeminiApiKey(): string {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  if (process.env.VITE_GEMINI_API_KEY) return process.env.VITE_GEMINI_API_KEY;
  return "";
}

export interface VendorDocExtractRequest {
  fileName: string;
  docType: "coi" | "license" | "w9" | "insurance" | "other";
  fileUrl?: string;
  base64Data?: string;
  mimeType?: string;
}

export interface VendorDocExtractResponse {
  success: boolean;
  isAcceptable?: boolean;
  documentTypeMatches?: boolean;
  rejectionReason?: string | null;
  expirationDate: string | null;
  effectiveDate?: string | null;
  policyNumber?: string | null;
  insurerName?: string | null;
  licenseNumber?: string | null;
  vendorName?: string | null;
  confidence: number;
  extractedFrom: "claude-sonnet" | "gemini-flash" | "heuristic" | "none";
}

function parseDateStrToIso(str: string): string | null {
  if (!str) return null;
  const cleaned = str.trim();
  const months: Record<string, string> = {
    jan: "01",
    january: "01",
    feb: "02",
    february: "02",
    mar: "03",
    march: "03",
    apr: "04",
    april: "04",
    may: "05",
    june: "06",
    jun: "06",
    jul: "07",
    july: "07",
    aug: "08",
    august: "08",
    sep: "09",
    sept: "09",
    september: "09",
    oct: "10",
    october: "10",
    nov: "11",
    november: "11",
    dec: "12",
    december: "12",
  };

  // 1. Month DD, YYYY or Month DD YYYY (e.g. August 31, 2028 or Dec 31, 2023)
  const monthNameMatch = cleaned.match(
    /([a-zA-Z]{3,9})[\s,.\-/]+([0-3]?[0-9])[\s,.\-/]+(?:20)?([1-3][0-9])/i,
  );
  if (monthNameMatch) {
    const m = months[monthNameMatch[1].toLowerCase()];
    if (m) {
      const d = monthNameMatch[2].padStart(2, "0");
      const y = monthNameMatch[3].length === 2 ? `20${monthNameMatch[3]}` : monthNameMatch[3];
      return `${y}-${m}-${d}`;
    }
  }

  // 2. DD Month YYYY (e.g. 31 Dec 2023 or 31 August 2028)
  const dayMonthMatch = cleaned.match(
    /([0-3]?[0-9])[\s,.\-/]+([a-zA-Z]{3,9})[\s,.\-/]+(?:20)?([1-3][0-9])/i,
  );
  if (dayMonthMatch) {
    const m = months[dayMonthMatch[2].toLowerCase()];
    if (m) {
      const d = dayMonthMatch[1].padStart(2, "0");
      const y = dayMonthMatch[3].length === 2 ? `20${dayMonthMatch[3]}` : dayMonthMatch[3];
      return `${y}-${m}-${d}`;
    }
  }

  // 3. YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = cleaned.match(/(20[1-3][0-9])[-/.](0[1-9]|1[0-2])[-/.](0[1-9]|[12][0-9]|3[01])/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  // 4. MM/DD/YYYY or MM-DD-YYYY or MM/DD/YY
  const usMatch = cleaned.match(
    /(0[1-9]|1[0-2])[-/.](0[1-9]|[12][0-9]|3[01])[-/.](?:20)?([1-3][0-9])/,
  );
  if (usMatch) {
    const y = usMatch[3].length === 2 ? `20${usMatch[3]}` : usMatch[3];
    return `${y}-${usMatch[1].padStart(2, "0")}-${usMatch[2].padStart(2, "0")}`;
  }

  return null;
}

function extractPdfStreamsText(pdfBuffer: Buffer): string {
  let combined = pdfBuffer.toString("latin1");
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(combined)) !== null) {
    try {
      const streamBuf = Buffer.from(match[1], "latin1");
      const decompressed = zlib.inflateSync(streamBuf).toString("latin1");
      combined += "\n" + decompressed;
    } catch {
      // Stream is not zlib compressed or raw
    }
  }
  return combined;
}

export const Route = createFileRoute("/api/vendor-extract-doc")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body = (await request.json()) as VendorDocExtractRequest;
          const { fileName, docType, base64Data, mimeType, fileUrl } = body;

          let base64 = base64Data;
          let detectedMime =
            mimeType ||
            (fileName.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/jpeg");

          // If fileUrl provided without base64Data, try fetching it
          if (!base64 && fileUrl && fileUrl.startsWith("http")) {
            try {
              const res = await fetch(fileUrl);
              if (res.ok) {
                const arrayBuffer = await res.arrayBuffer();
                base64 = Buffer.from(arrayBuffer).toString("base64");
                const ct = res.headers.get("content-type");
                if (ct) detectedMime = ct.split(";")[0].trim();
              }
            } catch (fetchErr) {
              console.warn("[vendor-extract-doc] Could not fetch fileUrl:", fetchErr);
            }
          }

          const claudeApiKey = getAnthropicApiKey();
          const cleanMime = detectedMime.includes("pdf")
            ? "application/pdf"
            : detectedMime.includes("png")
              ? "image/png"
              : detectedMime.includes("webp")
                ? "image/webp"
                : "image/jpeg";

          const systemPrompt = `You are a construction vendor compliance document reviewer. Review the supplied file as the requested document type: ${docType.toUpperCase()}.
Decide whether it is actually the requested document, readable enough to review, and acceptable for vendor compliance. Do not trust the filename. Do not infer missing details.

CRITICAL INSTRUCTIONS:
1. For Certificate of Insurance (COI / ACORD 25):
   - Accept only a readable certificate of liability insurance (ACORD 25 or equivalent) that identifies coverage and an insurer.
   - Reject invoices, quotes, insurance cards, unrelated documents, unreadable files, or certificates whose liability coverage has expired.
   - Find the policy expiration date and format it strictly as "YYYY-MM-DD". If no expiration date can be verified, reject it.
   - Extract policy number and insurer name if visible.
2. For Contractor License:
   - Accept only a readable official state/local contractor or trade license, or an official licensing authority verification.
   - Reject applications, estimates, invoices, unrelated documents, unreadable files, and licenses explicitly shown as expired or inactive.
   - Extract expiration date (YYYY-MM-DD) and license number when visible. A missing printed expiration date is not by itself grounds for rejection if the authority clearly shows active status.
3. For W-9:
   - Accept only a readable IRS Form W-9 (Request for Taxpayer Identification Number and Certification), not a W-4, 1099, invoice, or unrelated tax document.
   - Reject a blank template with no taxpayer name or entity classification entered, an unreadable file, or a document that is clearly a different form.
   - Do not reproduce or return any Social Security Number, EIN, or other tax identifier.
4. If the requested document type does not match, set documentTypeMatches=false and isAcceptable=false. Give a short, specific, vendor-facing rejectionReason.
5. Return ONLY a valid JSON object without markdown formatting:
{
  "documentTypeMatches": true or false,
  "isAcceptable": true or false,
  "rejectionReason": "short reason or null",
  "expirationDate": "YYYY-MM-DD" or null,
  "effectiveDate": "YYYY-MM-DD" or null,
  "policyNumber": "string or null",
  "licenseNumber": "string or null",
  "insurerName": "string or null",
  "vendorName": "string or null",
  "confidence": 0.0 to 1.0
}`;

          // -------------------------------------------------------------
          // Model 1: Anthropic Claude 3.5 Sonnet (Primary OCR & Vision)
          // -------------------------------------------------------------
          if (claudeApiKey && base64) {
            try {
              const contentBlock =
                cleanMime === "application/pdf"
                  ? {
                      type: "document" as const,
                      source: {
                        type: "base64" as const,
                        media_type: "application/pdf" as const,
                        data: base64,
                      },
                    }
                  : {
                      type: "image" as const,
                      source: {
                        type: "base64" as const,
                        media_type: cleanMime as "image/jpeg" | "image/png" | "image/webp",
                        data: base64,
                      },
                    };

              const anthropicRes = await fetch("https://api.anthropic.com/v1/messages", {
                method: "POST",
                headers: {
                  "content-type": "application/json",
                  "x-api-key": claudeApiKey,
                  "anthropic-version": "2023-06-01",
                  "anthropic-beta": "pdfs-2024-09-25",
                },
                body: JSON.stringify({
                  model: "claude-3-5-sonnet-20241022",
                  max_tokens: 1200,
                  temperature: 0.1,
                  system: systemPrompt,
                  messages: [
                    {
                      role: "user",
                      content: [
                        contentBlock,
                        {
                          type: "text",
                          text: `Review this uploaded file named ${fileName} as a ${docType.toUpperCase()} credential. Return the compliance decision and extracted fields as JSON only.`,
                        },
                      ],
                    },
                  ],
                }),
              });

              if (anthropicRes.ok) {
                const claudeData = await anthropicRes.json();
                const rawText = claudeData.content?.[0]?.text ?? "";
                const cleanedJson = rawText
                  .replace(/```json\s*/gi, "")
                  .replace(/```/g, "")
                  .trim();
                const parsed = JSON.parse(cleanedJson);
                const confidence = Number.isFinite(Number(parsed.confidence))
                  ? Math.min(1, Math.max(0, Number(parsed.confidence)))
                  : 0;
                const documentTypeMatches = parsed.documentTypeMatches === true;
                const isAcceptable =
                  parsed.isAcceptable === true && documentTypeMatches && confidence >= 0.75;
                const rejectionReason = isAcceptable
                  ? null
                  : parsed.rejectionReason ||
                    (confidence < 0.75
                      ? "Claude could not verify this document with enough confidence. Upload a clearer copy."
                      : "This document does not meet the requirements for this document type.");

                return Response.json({
                  success: true,
                  documentTypeMatches,
                  isAcceptable,
                  rejectionReason,
                  expirationDate: parsed.expirationDate || null,
                  effectiveDate: parsed.effectiveDate || null,
                  policyNumber: parsed.policyNumber || null,
                  licenseNumber: parsed.licenseNumber || null,
                  insurerName: parsed.insurerName || null,
                  vendorName: parsed.vendorName || null,
                  confidence,
                  extractedFrom: "claude-sonnet",
                } satisfies VendorDocExtractResponse);
              } else {
                const errText = await anthropicRes.text();
                console.warn(
                  "[vendor-extract-doc] Claude returned error:",
                  anthropicRes.status,
                  errText,
                );
              }
            } catch (claudeErr) {
              console.warn(
                "[vendor-extract-doc] Claude processing failed. Falling back...",
                claudeErr,
              );
            }
          }

          // -------------------------------------------------------------
          // Model 2: Gemini Flash Fallback
          // -------------------------------------------------------------
          const geminiApiKey = getGeminiApiKey();
          if (geminiApiKey && base64) {
            try {
              const parts = [
                { text: systemPrompt },
                {
                  inlineData: {
                    mimeType: cleanMime,
                    data: base64,
                  },
                },
              ];

              const models = ["gemini-2.5-flash", "gemini-1.5-flash"];
              for (const model of models) {
                const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiApiKey}`;
                const resp = await fetch(endpoint, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    contents: [{ parts }],
                    generationConfig: {
                      responseMimeType: "application/json",
                      temperature: 0.1,
                    },
                  }),
                });

                if (resp.ok) {
                  const data = await resp.json();
                  const rawJson = data.candidates?.[0]?.content?.parts?.[0]?.text;
                  if (rawJson) {
                    const parsed = JSON.parse(rawJson);
                    return Response.json({
                      success: true,
                      expirationDate: parsed.expirationDate || null,
                      effectiveDate: parsed.effectiveDate || null,
                      policyNumber: parsed.policyNumber || null,
                      licenseNumber: parsed.licenseNumber || null,
                      insurerName: parsed.insurerName || null,
                      vendorName: parsed.vendorName || null,
                      confidence: parsed.confidence || 0.9,
                      extractedFrom: "gemini-flash",
                    } satisfies VendorDocExtractResponse);
                  }
                }
              }
            } catch (geminiErr) {
              console.warn("[vendor-extract-doc] Gemini fallback warning:", geminiErr);
            }
          }

          // -------------------------------------------------------------
          // Model 3: Direct Native PDF & Stream Parser (Works 100% offline & without AI key)
          // -------------------------------------------------------------
          if (
            base64 &&
            (cleanMime === "application/pdf" || fileName.toLowerCase().endsWith(".pdf"))
          ) {
            try {
              const pdfBuffer = Buffer.from(base64, "base64");
              const fullText = extractPdfStreamsText(pdfBuffer);

              // 1. Look for explicit expiration date prefixes first
              const explicitExpPatterns = [
                /(?:policy\s*exp(?:iration)?(?:\s*date)?|expir(?:es|ation|y)(?:\s*date)?|valid\s*until|end\s*date|exp\s*date|exp[\s.:]+)[\s:=-]+([^\r\n,;]+)/i,
              ];

              let detectedIsoDate: string | null = null;

              for (const pattern of explicitExpPatterns) {
                const match = fullText.match(pattern);
                if (match && match[1]) {
                  const parsedIso = parseDateStrToIso(match[1]);
                  if (parsedIso) {
                    detectedIsoDate = parsedIso;
                    break;
                  }
                }
              }

              // 2. Generic date regex fallback if no explicit prefix matched
              if (!detectedIsoDate) {
                const genericPatterns = [
                  /(?:20[2-3][0-9])[-/.](?:0[1-9]|1[0-2])[-/.](?:0[1-9]|[12][0-9]|3[01])/,
                  /(?:0[1-9]|1[0-2])[-/.](?:0[1-9]|[12][0-9]|3[01])[-/.](?:20)?[2-3][0-9]/,
                  /(?:[a-zA-Z]{3,9})[\s,.\-/]+(?:[0-3]?[0-9])[\s,.\-/]+(?:20)?[2-3][0-9]/i,
                ];

                for (const p of genericPatterns) {
                  const m = fullText.match(p);
                  if (m) {
                    const parsedIso = parseDateStrToIso(m[0]);
                    if (parsedIso) {
                      detectedIsoDate = parsedIso;
                      break;
                    }
                  }
                }
              }

              // Extract license / policy number if present
              const licenseMatch = fullText.match(
                /(?:license|licence|registration|cert(?:ificate)?)\s*(?:(?:registration)?\s*(?:no|number|#|id))[\s:=-]+([A-Z0-9\-_ /]{4,25})/i,
              );
              const policyMatch = fullText.match(
                /(?:policy\s*(?:no|number|#)?[\s:=-]+)([A-Z0-9\-_]{4,25})/i,
              );

              if (detectedIsoDate) {
                return Response.json({
                  success: true,
                  expirationDate: detectedIsoDate,
                  policyNumber: policyMatch ? policyMatch[1].trim() : null,
                  licenseNumber: licenseMatch ? licenseMatch[1].trim() : null,
                  confidence: 0.9,
                  extractedFrom: "heuristic",
                } satisfies VendorDocExtractResponse);
              }
            } catch (pdfErr) {
              console.warn("[vendor-extract-doc] Direct PDF parse notice:", pdfErr);
            }
          }

          // Heuristic regex fallback for filenames containing dates
          const dateMatch = fileName.match(
            /(202[3-9]|203[0-5])[-_.](0[1-9]|1[0-2])[-_.](0[1-9]|[12][0-9]|3[01])/,
          );
          if (dateMatch) {
            return Response.json({
              success: true,
              expirationDate: `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`,
              confidence: 0.6,
              extractedFrom: "heuristic",
            } satisfies VendorDocExtractResponse);
          }

          return Response.json({
            success: false,
            expirationDate: null,
            confidence: 0,
            extractedFrom: "none",
          } satisfies VendorDocExtractResponse);
        } catch (err) {
          console.error("[vendor-extract-doc] Error:", err);
          return Response.json(
            { error: err instanceof Error ? err.message : "Failed to extract document date" },
            { status: 500 },
          );
        }
      },
    },
  },
});
