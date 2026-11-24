export function documentAddressesMatch(left: string, right: string): boolean {
  const normalize = (value: string) => value.toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\bstreet\b/g, "st").replace(/\bavenue\b/g, "ave")
    .replace(/\broad\b/g, "rd").replace(/\bdrive\b/g, "dr")
    .replace(/\s+/g, " ").trim();
  const a = normalize(left);
  const b = normalize(right);
  if (!a || !b) return false;
  return a === b || (a.includes(" ") && b.startsWith(a + " ")) || (b.includes(" ") && a.startsWith(b + " "));
}

export function documentPostingKey(docName: string, storagePath?: string | null, vendor?: string | null, reference?: string | null): string {
  const normalize = (value: string) => value.trim().toLowerCase();
  return vendor?.trim() && reference?.trim()
    ? JSON.stringify(["invoice", normalize(vendor), normalize(reference)])
    : JSON.stringify(["file", storagePath || normalize(docName)]);
}

export async function stableDocumentRowId(...parts: (string | number)[]): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(parts)));
  const bytes = new Uint8Array(digest.slice(0, 16));
  bytes[6] = (bytes[6] & 15) | 128;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
export function invoiceLineNeedsReview(line: { confidence?: number; needsReview?: boolean }): boolean {
  return line.needsReview === true || typeof line.confidence !== "number"
    || !Number.isFinite(line.confidence) || line.confidence < 0.85;
}

