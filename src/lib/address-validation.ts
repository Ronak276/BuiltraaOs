// Client-side heuristic to catch obviously incomplete US property addresses
// before we hand them to Foreman. We don't try to be a full parser — we just
// make sure the user gave us enough to look up a municipal zoning code.

const STREET_TOKEN =
  /\b(st|street|ave|avenue|rd|road|blvd|boulevard|ln|lane|dr|drive|way|ct|court|pl|place|hwy|highway|pkwy|parkway|ter|terrace|cir|circle|trail|trl|loop|row|sq|square|aly|alley)\b/i;

const HAS_STREET_NUMBER = /\b\d{1,6}\b/;
const HAS_STATE = /(?:,\s*|\s)([A-Z]{2})\b(?!\w)/; // ", TX" or " TX"
const HAS_ZIP = /\b\d{5}(?:-\d{4})?\b/;
const HAS_COMMA = /,/;

// Rough intent detector — deal intake / feasibility phrasing.
const INTAKE_INTENT =
  /\b(add|new|log|analy[sz]e|feasibility|deal|property|lot|parcel|underwrite|run)\b/i;

export type AddressValidation =
  | { ok: true }
  | { ok: false; reason: string };

export function validateAddressInMessage(text: string): AddressValidation {
  const t = text.trim();
  if (!t) return { ok: true };

  const looksLikeAddress =
    HAS_STREET_NUMBER.test(t) && STREET_TOKEN.test(t);
  const intake = INTAKE_INTENT.test(t);

  // Only enforce when the message actually looks like it's carrying a property.
  if (!looksLikeAddress && !intake) return { ok: true };
  if (!looksLikeAddress) return { ok: true }; // pure intent, no address yet — let Foreman ask

  const hasState = HAS_STATE.test(t);
  const hasZip = HAS_ZIP.test(t);
  const hasComma = HAS_COMMA.test(t);

  if ((hasState || hasZip) && hasComma) return { ok: true };

  const missing: string[] = [];
  if (!hasComma) missing.push("city");
  if (!hasState && !hasZip) missing.push("state or ZIP");

  return {
    ok: false,
    reason:
      `I need a complete address to pull the right municipal zoning code — that one is missing the ${missing.join(" and ")}. ` +
      `Try the format: **123 Main St, Austin, TX 78701** (street, city, state — ZIP optional but helpful).`,
  };
}
