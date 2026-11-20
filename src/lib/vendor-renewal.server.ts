import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export const renewalDocumentLabels = {
  coi: "Certificate of Liability Insurance (COI)",
  license: "Contractor License",
} as const;

export type RenewalDocument = keyof typeof renewalDocumentLabels;
type RenewalRequest = {
  id: string;
  vendorId: string;
  docType: RenewalDocument;
  previousExpiry: string | null;
  expiresAt: number;
};

function signature(payload: string) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("Renewal link signing is unavailable.");
  return createHmac("sha256", secret).update("buildos:vendor-renewal:v1:" + payload).digest();
}

export function createRenewalLink(origin: string, vendorId: string, docType: RenewalDocument, previousExpiry: string | null) {
  const request: RenewalRequest = {
    id: randomUUID(),
    vendorId,
    docType,
    previousExpiry,
    expiresAt: Date.now() + 14 * 24 * 60 * 60 * 1000,
  };
  const payload = Buffer.from(JSON.stringify(request)).toString("base64url");
  const token = `${payload}.${signature(payload).toString("base64url")}`;
  const url = new URL("/api/vendor-upload", origin);
  url.searchParams.set("renewal", token);
  return { request, url: url.href };
}

export function readRenewalToken(token: string): RenewalRequest | null {
  if (!/^[\w-]{1,1024}\.[\w-]{43}$/.test(token)) return null;
  const [payload, proof] = token.split(".");
  const digest = Buffer.from(proof, "base64url");
  if (digest.length !== 32 || !timingSafeEqual(signature(payload), digest)) return null;
  try {
    const request = JSON.parse(Buffer.from(payload, "base64url").toString()) as RenewalRequest;
    if (!request.id || !request.vendorId || !Object.hasOwn(renewalDocumentLabels, request.docType) ||
      !Number.isFinite(request.expiresAt) || request.expiresAt <= Date.now()) return null;
    return request;
  } catch {
    return null;
  }
}

export function nextRenewalReminder(expirations: unknown[], cadence: unknown, now = new Date()): string | null {
  const days = Array.isArray(cadence) ? cadence : [60, 30, 15, 7, 0];
  const today = now.toISOString().slice(0, 10);
  const dates: string[] = [];
  for (const expiration of expirations) {
    if (typeof expiration !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(expiration)) continue;
    const expiryDate = Date.parse(expiration);
    if (!Number.isFinite(expiryDate)) continue;
    for (const day of days) {
      if (!Number.isInteger(day) || day < 0 || day > 365) continue;
      const date = new Date(expiryDate - day * 86400000).toISOString().slice(0, 10);
      if (date >= today) dates.push(date);
    }
  }
  return dates.sort()[0] ?? null;
}
