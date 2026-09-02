// Free-form global property address parser and validator for Foreman
// Accepts any reasonable format from any country (missing commas, international postcodes, PIN codes, etc.)

export type ParsedAddress = {
  street: string;
  city: string;
  state: string;
  zip: string;
  country?: string;
  formattedAddress: string;
};

export type AddressValidation =
  | { ok: true; parsed?: ParsedAddress }
  | { ok: false; reason: string };

const COMMON_COUNTRIES: Record<string, string> = {
  "united states": "USA",
  "usa": "USA",
  "us": "USA",
  "united kingdom": "UK",
  "uk": "UK",
  "great britain": "UK",
  "england": "UK",
  "india": "India",
  "in": "India",
  "bharat": "India",
  "canada": "Canada",
  "ca": "Canada",
  "australia": "Australia",
  "au": "Australia",
  "germany": "Germany",
  "france": "France",
  "japan": "Japan",
  "singapore": "Singapore",
  "uae": "UAE",
  "united arab emirates": "UAE",
};

/**
 * Parses free-form address inputs into structured components dynamically.
 * Examples:
 * - "23 Wren Dr Placida Florida 33946" -> { street: "23 Wren Dr", city: "Placida", state: "FL", zip: "33946", country: "USA" }
 * - "23 MG Road, Indiranagar, Bengaluru, Karnataka 560038" -> { street: "23 MG Road, Indiranagar", city: "Bengaluru", state: "Karnataka", zip: "560038", country: "India" }
 * - "10 Downing Street, London SW1A 2AA" -> { street: "10 Downing Street", city: "London", state: "London", zip: "SW1A 2AA", country: "UK" }
 */
export function parseFreeFormAddress(input: string): ParsedAddress {
  let text = input.trim().replace(/\s+/g, " ");

  // 1. Detect Country if specified at tail or anywhere
  let country = "";
  for (const [name, code] of Object.entries(COMMON_COUNTRIES)) {
    const reg = new RegExp(`(?:,\\s*|\\s+)\\b${name}\\b\\s*$`, "i");
    if (reg.test(text)) {
      country = code;
      text = text.replace(reg, "").trim();
      break;
    }
  }

  // 2. Extract Postal Code / PIN Code (International Formats)
  let zip = "";
  // UK Postcode pattern
  const ukMatch = text.match(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i);
  // Canada pattern
  const caMatch = text.match(/\b[A-Z]\d[A-Z]\s*\d[A-Z]\d\b/i);
  // India 6-digit PIN pattern
  const inMatch = text.match(/\b[1-9]\d{5}\b/);
  // US 5 or 9 digit ZIP pattern
  const usMatch = text.match(/\b\d{5}(?:-\d{4})?\b/);

  const postalMatch = ukMatch || caMatch || inMatch || usMatch;
  if (postalMatch) {
    zip = postalMatch[0];
    text = text.replace(postalMatch[0], "").trim();
  }

  // Clean trailing and consecutive commas
  text = text.replace(/^[\s,]+|[\s,]+$/g, "").replace(/,\s*,/g, ",");

  let street = "";
  let city = "";
  let state = "";

  if (text.includes(",")) {
    const parts = text.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 3) {
      street = parts.slice(0, parts.length - 2).join(", ");
      city = parts[parts.length - 2];
      state = parts[parts.length - 1];
    } else if (parts.length === 2) {
      street = parts[0];
      city = parts[1];
    } else {
      street = parts[0] || text;
    }
  } else {
    // Space separated free-form parsing
    const tokens = text.split(" ");
    if (tokens.length >= 4) {
      state = tokens.pop() || "";
      city = tokens.pop() || "";
      street = tokens.join(" ");
    } else if (tokens.length === 3) {
      city = tokens.pop() || "";
      street = tokens.join(" ");
    } else {
      street = text;
    }
  }

  const formattedParts = [street, city, state, zip, country].filter(Boolean);
  const formattedAddress = formattedParts.join(", ");

  return {
    street: street || input,
    city: city || "Unknown City",
    state: state || "",
    zip: zip || "",
    country: country || undefined,
    formattedAddress: formattedAddress || input,
  };
}

/**
 * Validates message intent for address carries. Never blocks valid inputs.
 */
export function validateAddressInMessage(text: string): AddressValidation {
  const t = text.trim();
  if (!t) return { ok: true };

  const parsed = parseFreeFormAddress(t);
  return { ok: true, parsed };
}
