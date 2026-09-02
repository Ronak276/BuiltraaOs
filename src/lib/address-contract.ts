/**
 * Normalized Address Contract
 * Standardized data contract between Frontend UI, Backend API routes, and AI Foreman.
 */

export interface NormalizedAddressContract {
  /** Raw, unparsed input string provided by the user */
  raw_input: string;
  /** House / building number (e.g. "23") */
  street_number: string | null;
  /** Street name and suffix (e.g. "Wren Dr") */
  street_name: string | null;
  /** Unit or suite number if applicable (e.g. "Apt 4B") */
  unit_suite: string | null;
  /** City or municipality name (e.g. "Placida") */
  city: string;
  /** County name (e.g. "Charlotte County") - critical for GIS & tax parcel lookup */
  county: string | null;
  /** 2-letter uppercase state code or region name (e.g. "FL", "ON", "MH") */
  state: string;
  /** Country name or code (e.g. "United States", "India") */
  country: string | null;
  /** 5-digit US ZIP code or international postal code */
  zip_code: string | null;
  /** Standardized full formatted address string */
  formatted_address: string;
  /** WGS84 Latitude coordinate */
  latitude: number | null;
  /** WGS84 Longitude coordinate */
  longitude: number | null;
  /** Match confidence score between 0.0 (fallback guess) and 1.0 (exact geocode match) */
  confidence_score: number;
  /** Source provider used to resolve the location */
  geocoder_provider: "census_gov" | "nominatim" | "mapbox" | "arcgis" | "heuristic_parser";
}

/**
 * Creates a clean default contract structure when parsing fails or operates offline.
 */
export function createDefaultAddressContract(
  rawInput: string,
  overrides?: Partial<NormalizedAddressContract>
): NormalizedAddressContract {
  const trimmed = rawInput.trim();
  return {
    raw_input: trimmed,
    street_number: null,
    street_name: null,
    unit_suite: null,
    city: "Unknown City",
    county: null,
    state: "",
    country: null,
    zip_code: null,
    formatted_address: trimmed,
    latitude: null,
    longitude: null,
    confidence_score: 0.3,
    geocoder_provider: "heuristic_parser",
    ...overrides,
  };
}
