// Shared, user-facing wording for AI (Anthropic) failures.
//
// Raw provider JSON must never reach the interface. Every AI call site passes
// the HTTP status and the raw response body here and throws/returns the result
// instead. The raw body still goes to console.error for debugging.

const OUT_OF_CREDIT =
  "is temporarily unavailable — the workspace AI account is out of credit. An account owner needs to add credits in the Anthropic console (Plans & Billing) to restore AI features.";

const AUTH =
  "is temporarily unavailable — the workspace AI credentials were rejected. An account owner needs to check the AI key in Settings.";

const BUSY = "is busy right now. Give it a few seconds and try again.";

const UPSTREAM = "is temporarily unavailable. Please try again in a moment.";

/** True when the failure is a billing/credit denial that no retry can clear. */
export function isAiCreditError(status: number, body: string): boolean {
  if (status === 402) return true;
  const b = body.toLowerCase();
  return (
    (status === 400 || status === 403) &&
    (b.includes("credit balance is too low") ||
      b.includes("insufficient_quota") ||
      b.includes("billing"))
  );
}

/**
 * Plain-language message for a failed Anthropic response.
 * `body` is the raw response text — it is inspected but never surfaced.
 * `feature` names the thing the user was doing, e.g. "Foreman's daily review".
 */
export function aiErrorMessage(status: number, body: string, feature?: string): string {
  const subject = feature ?? "Foreman";
  if (isAiCreditError(status, body)) return `${subject} ${OUT_OF_CREDIT}`;
  if (status === 401) return `${subject} ${AUTH}`;
  if (status === 429) return `${subject} ${BUSY}`;
  return `${subject} ${UPSTREAM}`;
}

/** Log the raw provider failure (server-side only) and return the safe message. */
export function reportAiError(
  tag: string,
  status: number,
  body: string,
  feature?: string,
): string {
  console.error(`[${tag}] Anthropic ${status}`, body.slice(0, 800));
  return aiErrorMessage(status, body, feature);
}
