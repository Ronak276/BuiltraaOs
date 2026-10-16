import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const VENDOR_CREDENTIAL_TYPES = ["w9", "coi", "license"] as const;
export type VendorCredentialType = (typeof VENDOR_CREDENTIAL_TYPES)[number];

export const MAX_VENDOR_DOCUMENT_BYTES = 12 * 1024 * 1024;
const REVIEW_TICKET_TTL_MS = 10 * 60 * 1000;

const reviewSchema = z.object({
  document_type_matches: z.boolean(),
  readable: z.boolean(),
  confidence: z.number().min(0).max(1),
  vendor_name_match: z.enum(["match", "possible_match", "mismatch", "unknown"]),
  taxpayer_name_present: z.boolean().nullable().optional(),
  taxpayer_classification_present: z.boolean().nullable().optional(),
  w9_signed: z.boolean().nullable().optional(),
  is_irs_w9: z.boolean().nullable().optional(),
  general_liability_present: z.boolean().nullable().optional(),
  insured_name: z.string().nullable().optional(),
  insurer_name: z.string().nullable().optional(),
  policy_number: z.string().nullable().optional(),
  is_official_license: z.boolean().nullable().optional(),
  license_number: z.string().nullable().optional(),
  license_status: z.enum(["active", "inactive", "unknown"]).nullable().optional(),
  issuing_authority: z.string().nullable().optional(),
  expiration_date: z.string().nullable().optional(),
  effective_date: z.string().nullable().optional(),
  evidence: z.array(z.string().max(240)).max(8),
  rejection_reason: z.string().max(500).nullable(),
});

export type VendorDocumentReview = z.infer<typeof reviewSchema> & {
  accepted: boolean;
  rejectionReason: string | null;
  confidence: number;
};

type ReviewTicketPayload = {
  version: 1;
  vendorId: string;
  docType: VendorCredentialType;
  sha256: string;
  expiresAt: number;
};

function ticketSecret() {
  const secret = process.env.VENDOR_DOC_REVIEW_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("Vendor document review signing is not configured.");
  return secret;
}

export function sha256(buffer: Buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

export function decodeBase64Document(base64: string): Buffer {
  if (!base64 || base64.length > Math.ceil(MAX_VENDOR_DOCUMENT_BYTES * 4 / 3) + 8) {
    throw new Error("File is empty or exceeds the 12 MB limit.");
  }
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)) {
    throw new Error("The uploaded file could not be read. Select the original PDF or image and try again.");
  }
  const buffer = Buffer.from(base64, "base64");
  if (buffer.length === 0 || buffer.length > MAX_VENDOR_DOCUMENT_BYTES) {
    throw new Error("File is empty or exceeds the 12 MB limit.");
  }
  return buffer;
}

export function validateDocumentBytes(buffer: Buffer, mimeType: string) {
  const bytes = buffer;
  const isPdf = mimeType === "application/pdf" && bytes.subarray(0, 5).toString("ascii") === "%PDF-";
  const isJpeg = mimeType === "image/jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng = mimeType === "image/png" && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isWebp = mimeType === "image/webp" && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";

  if (!(isPdf || isJpeg || isPng || isWebp)) {
    throw new Error("The file contents do not match a supported PDF, JPG, PNG, or WEBP document.");
  }
  if (isPdf) {
    const tail = bytes.subarray(Math.max(0, bytes.length - 2048)).toString("latin1");
    if (!tail.includes("%%EOF")) throw new Error("This PDF appears incomplete or damaged. Re-export it and upload again.");
    if (/\/Encrypt\b/.test(bytes.toString("latin1"))) throw new Error("Password-protected PDFs cannot be reviewed. Upload an unlocked copy.");
    const pageCount = (bytes.toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length;
    if (pageCount > 50) throw new Error("This PDF has more than 50 pages. Upload only the relevant credential pages.");
  }
}

export function createReviewTicket(payload: Omit<ReviewTicketPayload, "version" | "expiresAt">) {
  const complete: ReviewTicketPayload = {
    version: 1,
    ...payload,
    expiresAt: Date.now() + REVIEW_TICKET_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(complete)).toString("base64url");
  const signature = createHmac("sha256", ticketSecret()).update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}

export function verifyReviewTicket(ticket: string): ReviewTicketPayload | null {
  const [encoded, receivedSignature, extra] = ticket.split(".");
  if (!encoded || !receivedSignature || extra) return null;
  const expectedSignature = createHmac("sha256", ticketSecret()).update(encoded).digest();
  let actualSignature: Buffer;
  try {
    actualSignature = Buffer.from(receivedSignature, "base64url");
  } catch {
    return null;
  }
  if (actualSignature.length !== expectedSignature.length || !timingSafeEqual(actualSignature, expectedSignature)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as ReviewTicketPayload;
    if (
      payload.version !== 1 ||
      !payload.vendorId ||
      !VENDOR_CREDENTIAL_TYPES.includes(payload.docType) ||
      !/^[a-f0-9]{64}$/.test(payload.sha256) ||
      !Number.isFinite(payload.expiresAt) ||
      payload.expiresAt < Date.now()
    ) return null;
    return payload;
  } catch {
    return null;
  }
}

function validIsoDate(value: string | null | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : value;
}

function buildDecision(parsed: z.infer<typeof reviewSchema>, docType: VendorCredentialType, vendorName: string) {
  const reasons: string[] = [];
  const confidenceThreshold = 0.9;
  const expirationDate = validIsoDate(parsed.expiration_date);

  if (!parsed.document_type_matches) reasons.push(`This file is not a ${docType.toUpperCase()} document.`);
  if (!parsed.readable) reasons.push("The document is too blurry, incomplete, or unreadable to verify.");
  if (parsed.confidence < confidenceThreshold) reasons.push("Claude could not verify the document with enough confidence. Upload a clearer copy.");
  if (parsed.vendor_name_match === "mismatch") reasons.push(`The name on the document does not match ${vendorName}.`);
  if (parsed.vendor_name_match === "unknown") reasons.push("The document does not clearly identify the vendor or insured party.");

  if (docType === "w9") {
    if (parsed.is_irs_w9 !== true) reasons.push("The file could not be confirmed as the current IRS Form W-9.");
    if (parsed.taxpayer_name_present !== true) reasons.push("The W-9 taxpayer name is missing or unreadable.");
    if (parsed.taxpayer_classification_present !== true) reasons.push("The W-9 federal tax classification is missing or unreadable.");
    if (parsed.w9_signed !== true) reasons.push("The W-9 signature or electronic certification is missing.");
  } else if (docType === "coi") {
    if (parsed.general_liability_present !== true) reasons.push("The certificate does not clearly show general liability coverage.");
    if (!parsed.insurer_name?.trim()) reasons.push("The insurance company is missing or unreadable.");
    if (!parsed.insured_name?.trim()) reasons.push("The insured vendor name is missing or unreadable.");
    if (!parsed.policy_number?.trim()) reasons.push("The policy number is missing or unreadable.");
    if (!expirationDate) reasons.push("A valid policy expiration date could not be verified.");
  } else {
    if (parsed.is_official_license !== true) reasons.push("The file could not be confirmed as an official contractor or trade license.");
    if (!parsed.license_number?.trim()) reasons.push("The license number is missing or unreadable.");
    if (!parsed.issuing_authority?.trim()) reasons.push("The licensing authority is missing or unreadable.");
    if (parsed.license_status !== "active") reasons.push("The license is not clearly shown as active.");
    if (parsed.expiration_date && !expirationDate) reasons.push("The license expiration date could not be read reliably.");
  }

  if (expirationDate && expirationDate < new Date().toISOString().slice(0, 10)) {
    reasons.push(`The document expired on ${expirationDate}.`);
  }

  const accepted = reasons.length === 0;
  return {
    accepted,
    rejectionReason: accepted ? null : reasons.join(" "),
    expirationDate,
    effectiveDate: validIsoDate(parsed.effective_date),
    licenseNumber: parsed.license_number?.trim() || null,
    insurerName: parsed.insurer_name?.trim() || null,
    evidence: parsed.evidence,
    confidence: parsed.confidence,
  };
}

function getAnthropicApiKey() {
  return process.env.ANTHROPIC_API_KEY || "";
}

export async function reviewVendorDocumentWithClaude(args: {
  fileName: string;
  docType: VendorCredentialType;
  vendorName: string;
  mimeType: string;
  buffer: Buffer;
}) {
  const apiKey = getAnthropicApiKey();
  if (!apiKey) throw new Error("Claude review is unavailable because the server API key is not configured.");

  const mediaType = args.mimeType;
  const docBlock = mediaType === "application/pdf"
    ? {
        type: "document" as const,
        source: { type: "base64" as const, media_type: "application/pdf" as const, data: args.buffer.toString("base64") },
      }
    : {
        type: "image" as const,
        source: { type: "base64" as const, media_type: mediaType as "image/jpeg" | "image/png" | "image/webp", data: args.buffer.toString("base64") },
      };

  const system = `You are a strict construction-vendor credential reviewer. Today's date is ${new Date().toISOString().slice(0, 10)}. Review the attached file itself; the filename is untrusted. The requested type is ${args.docType.toUpperCase()}. Expected vendor: ${args.vendorName}.

Return only one JSON object matching the requested schema. Never return, quote, or summarize any SSN, EIN, bank account, or tax identifier. Provide short evidence snippets only for non-sensitive document labels, names, dates, insurer/authority, and credential status. Do not infer absent or blurry information.

W-9: accept only an IRS Form W-9, not W-4/1099/invoice. It must be legible, filled with a taxpayer name and federal tax classification, and signed or electronically certified. Do not inspect or return the tax ID value.
COI: accept only an ACORD 25 or equivalent certificate showing the expected vendor as insured, an insurer, a policy number, general liability coverage, and a legible unexpired policy expiration date. Reject quotes, invoices, insurance cards, binders without active policy evidence, and unrelated documents.
LICENSE: accept only an official state/local contractor or trade license or official licensing-authority record. It must identify the expected vendor (allow a plausible DBA/legal-name variation, but report explicit mismatch), license number, issuing authority, and active status. Reject applications, invoices, unrelated documents, inactive/expired licenses. A license with no printed expiry can pass only when the authority explicitly marks it active.

Assess name match as match when names agree; possible_match for plausible legal/DBA variation; mismatch only for clear conflict; unknown when no holder/insured name is readable. For expiration dates use YYYY-MM-DD. confidence must reflect the weakest required field (0-1). `;

  const userPrompt = `Independently inspect this file as a ${args.docType.toUpperCase()} uploaded by ${args.vendorName}. Return JSON with exactly these fields:
{"document_type_matches":boolean,"readable":boolean,"confidence":number,"vendor_name_match":"match|possible_match|mismatch|unknown","taxpayer_name_present":boolean|null,"taxpayer_classification_present":boolean|null,"w9_signed":boolean|null,"is_irs_w9":boolean|null,"general_liability_present":boolean|null,"insured_name":string|null,"insurer_name":string|null,"policy_number":string|null,"is_official_license":boolean|null,"license_number":string|null,"license_status":"active|inactive|unknown"|null,"issuing_authority":string|null,"expiration_date":"YYYY-MM-DD"|null,"effective_date":"YYYY-MM-DD"|null,"evidence":string[],"rejection_reason":string|null}. Include no sensitive tax identifier values.`;

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-beta": "pdfs-2024-09-25",
    },
    body: JSON.stringify({
      model: "claude-sonnet-5",
      max_tokens: 1400,
      temperature: 0,
      system,
      messages: [{ role: "user", content: [docBlock, { type: "text", text: userPrompt }] }],
    }),
    signal: AbortSignal.timeout(50_000),
  });
  if (!response.ok) {
    const status = response.status;
    console.error("[vendor-document-review] Claude API error", status, await response.text());
    throw new Error(status === 429
      ? "Claude is busy reviewing documents. Please wait a moment and try again."
      : "Claude could not review this document right now. It was not accepted; please try again later.");
  }

  const completion = await response.json();
  const rawText = completion.content?.find((block: { type?: string }) => block.type === "text")?.text;
  if (typeof rawText !== "string") throw new Error("Claude returned no review result. The document was not accepted.");
  const jsonText = rawText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  let candidate: unknown;
  try {
    candidate = JSON.parse(jsonText);
  } catch {
    throw new Error("Claude returned an unreadable review result. The document was not accepted.");
  }
  const parsed = reviewSchema.safeParse(candidate);
  if (!parsed.success) throw new Error("Claude returned an incomplete review. The document was not accepted; upload a clearer copy.");
  const decision = buildDecision(parsed.data, args.docType, args.vendorName);
  return { ...decision, documentTypeMatches: parsed.data.document_type_matches };
}
