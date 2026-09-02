import { NormalizedAddressContract, createDefaultAddressContract } from "./address-contract";
import { parseFreeFormAddress } from "./address-validation";

function fetchWithTimeout(url: string, options: RequestInit = {}, timeoutMs = 5000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

/**
 * Esri ArcGIS World Geocoding API (100% Free, No API Key Required, Full CORS Support)
 * Gold standard geocoding service for real estate & GIS parcel coordinates worldwide in browser.
 */
async function geocodeWithArcGIS(inputAddress: string): Promise<NormalizedAddressContract | null> {
  try {
    const encoded = encodeURIComponent(inputAddress);
    const url = `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?f=json&singleLine=${encoded}&outFields=StAddr,City,Subregion,Region,Postal,CntryName,Country&maxLocations=1`;

    const response = await fetchWithTimeout(url, {}, 5000);
    if (!response.ok) return null;

    const json = await response.json();
    const candidates = json?.candidates;
    if (!Array.isArray(candidates) || candidates.length === 0) return null;

    const candidate = candidates[0];
    const loc = candidate.location || {};
    const attr = candidate.attributes || {};

    const county = attr.Subregion ? (attr.Subregion.toLowerCase().includes("county") ? attr.Subregion : `${attr.Subregion} County`) : null;
    const state = attr.Region || "";
    const country = attr.CntryName || attr.Country || null;

    return {
      raw_input: inputAddress,
      street_number: null,
      street_name: attr.StAddr || null,
      unit_suite: null,
      city: attr.City || "Unknown City",
      county: county,
      state: state.length === 2 ? state.toUpperCase() : state,
      country: country,
      zip_code: attr.Postal || null,
      formatted_address: candidate.address || inputAddress,
      latitude: typeof loc.y === "number" ? loc.y : null,
      longitude: typeof loc.x === "number" ? loc.x : null,
      confidence_score: 0.96,
      geocoder_provider: "arcgis",
    };
  } catch (error) {
    console.warn("[geocoder] ArcGIS Geocoder fetch failed:", error);
    return null;
  }
}

/**
 * US Census Bureau Geocoder API (Tier 1 - 100% Free, Server-side Provider)
 * Official US Government REST Geocoding Service (Used on server where CORS is bypassed).
 */
async function geocodeWithCensus(inputAddress: string): Promise<NormalizedAddressContract | null> {
  try {
    const encoded = encodeURIComponent(inputAddress);
    const url = `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=${encoded}&benchmark=Public_AR_Current&format=json`;

    const response = await fetchWithTimeout(url, {}, 5000);
    if (!response.ok) return null;

    const json = await response.json();
    const matches = json?.result?.addressMatches;
    if (!Array.isArray(matches) || matches.length === 0) return null;

    const match = matches[0];
    const coords = match.coordinates || {};
    const comps = match.addressComponents || {};

    const streetNum = comps.fromAddress || "";
    const streetPre = comps.streetName || "";
    const suffix = comps.suffixType || "";
    const streetName = [streetNum, streetPre, suffix].filter(Boolean).join(" ");

    return {
      raw_input: inputAddress,
      street_number: comps.fromAddress || null,
      street_name: streetName || null,
      unit_suite: null,
      city: comps.city || "Unknown City",
      county: null,
      state: comps.state || "",
      country: "United States",
      zip_code: comps.zip || null,
      formatted_address: match.matchedAddress || inputAddress,
      latitude: typeof coords.y === "number" ? coords.y : null,
      longitude: typeof coords.x === "number" ? coords.x : null,
      confidence_score: 0.95,
      geocoder_provider: "census_gov",
    };
  } catch (error) {
    console.warn("[geocoder] US Census Geocoder fetch failed or timed out:", error);
    return null;
  }
}

/**
 * OpenStreetMap Nominatim Geocoder API (100% Free, No API Key Required)
 * Global open-source geocoding service fallback.
 */
async function geocodeWithNominatim(inputAddress: string): Promise<NormalizedAddressContract | null> {
  try {
    const encoded = encodeURIComponent(inputAddress);
    const url = `https://nominatim.openstreetmap.org/search?q=${encoded}&format=json&addressdetails=1&limit=1`;

    const response = await fetchWithTimeout(url, {}, 5000);
    if (!response.ok) return null;

    const results = await response.json();
    if (!Array.isArray(results) || results.length === 0) return null;

    const first = results[0];
    const addr = first.address || {};

    const city = addr.city || addr.town || addr.village || addr.municipality || addr.county || "Unknown City";
    const county = addr.county || null;
    const state = addr.state_code?.toUpperCase() || addr.state || "";
    const country = addr.country || null;
    const zip = addr.postcode || null;
    const lat = parseFloat(first.lat);
    const lon = parseFloat(first.lon);

    return {
      raw_input: inputAddress,
      street_number: addr.house_number || null,
      street_name: addr.road || null,
      unit_suite: null,
      city,
      county,
      state: state.length === 2 ? state.toUpperCase() : state,
      country,
      zip_code: zip,
      formatted_address: first.display_name || inputAddress,
      latitude: isNaN(lat) ? null : lat,
      longitude: isNaN(lon) ? null : lon,
      confidence_score: 0.9,
      geocoder_provider: "nominatim",
    };
  } catch (error) {
    console.warn("[geocoder] Nominatim Geocoder fetch failed or timed out:", error);
    return null;
  }
}

/**
 * Mapbox Geocoding API (Optional Keyed Geocoder)
 * Enabled automatically when VITE_MAPBOX_TOKEN is present in env.
 */
async function geocodeWithMapbox(inputAddress: string, token: string): Promise<NormalizedAddressContract | null> {
  try {
    const encoded = encodeURIComponent(inputAddress);
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encoded}.json?access_token=${token}&limit=1`;

    const response = await fetchWithTimeout(url, {}, 5000);
    if (!response.ok) return null;

    const json = await response.json();
    const features = json?.features;
    if (!Array.isArray(features) || features.length === 0) return null;

    const feat = features[0];
    const center = feat.center || [];
    const context = feat.context || [];

    let city = "Unknown City";
    let state = "";
    let country: string | null = null;
    let zip: string | null = null;
    let county: string | null = null;

    for (const ctx of context) {
      if (ctx.id?.startsWith("place.")) city = ctx.text;
      if (ctx.id?.startsWith("district.")) county = ctx.text;
      if (ctx.id?.startsWith("region.")) state = ctx.short_code?.toUpperCase()?.replace("US-", "") || ctx.text;
      if (ctx.id?.startsWith("country.")) country = ctx.text;
      if (ctx.id?.startsWith("postcode.")) zip = ctx.text;
    }

    return {
      raw_input: inputAddress,
      street_number: feat.address || null,
      street_name: feat.text || null,
      unit_suite: null,
      city,
      county,
      state: state.length === 2 ? state.toUpperCase() : state,
      country,
      zip_code: zip,
      formatted_address: feat.place_name || inputAddress,
      latitude: typeof center[1] === "number" ? center[1] : null,
      longitude: typeof center[0] === "number" ? center[0] : null,
      confidence_score: 0.98,
      geocoder_provider: "mapbox",
    };
  } catch (error) {
    console.warn("[geocoder] Mapbox Geocoder fetch failed:", error);
    return null;
  }
}

/**
 * Master Geocoding Resolution Function
 * Executes multi-tier global fallback:
 * 1. ArcGIS World Geocoder / US Census API (100% Free, zero keys)
 * 2. OpenStreetMap Nominatim API (100% Free, zero keys)
 * 3. Mapbox API (if optional token present)
 * 4. Heuristic Regex Parser Fallback
 */
export async function geocodeAddress(inputAddress: string): Promise<NormalizedAddressContract> {
  const trimmed = inputAddress.trim();
  if (!trimmed) {
    return createDefaultAddressContract(inputAddress);
  }

  const parsed = parseFreeFormAddress(trimmed);
  const isValidCandidate = (res: NormalizedAddressContract | null): res is NormalizedAddressContract => {
    if (!res || res.latitude === null || res.longitude === null) return false;
    // Guard against geocoder matching wrong state if state was explicitly supplied and both are short 2-letter codes
    if (
      parsed.state &&
      res.state &&
      parsed.state.length === 2 &&
      res.state.length === 2 &&
      res.state.toUpperCase() !== parsed.state.toUpperCase()
    ) {
      return false;
    }
    return true;
  };

  const isBrowser = typeof window !== "undefined";

  if (isBrowser) {
    const arcgisResult = await geocodeWithArcGIS(trimmed);
    if (isValidCandidate(arcgisResult)) {
      return arcgisResult;
    }

    const nominatimResult = await geocodeWithNominatim(trimmed);
    if (isValidCandidate(nominatimResult)) {
      return nominatimResult;
    }
  } else {
    const censusResult = await geocodeWithCensus(trimmed);
    if (isValidCandidate(censusResult)) {
      return censusResult;
    }

    const arcgisResult = await geocodeWithArcGIS(trimmed);
    if (isValidCandidate(arcgisResult)) {
      return arcgisResult;
    }

    const nominatimResult = await geocodeWithNominatim(trimmed);
    if (isValidCandidate(nominatimResult)) {
      return nominatimResult;
    }
  }

  // Optional Mapbox API if token exists
  const mapboxToken = (typeof process !== "undefined" ? process.env?.VITE_MAPBOX_TOKEN : null) ||
    (typeof import.meta !== "undefined" ? (import.meta as any).env?.VITE_MAPBOX_TOKEN : null);

  if (mapboxToken) {
    const mapboxResult = await geocodeWithMapbox(trimmed, mapboxToken);
    if (mapboxResult && mapboxResult.latitude && mapboxResult.longitude) {
      return mapboxResult;
    }
  }

  // Heuristic Regex Parser Fallback
  return createDefaultAddressContract(trimmed, {
    street_name: parsed.street,
    city: parsed.city,
    state: parsed.state,
    zip_code: parsed.zip || null,
    formatted_address: parsed.formattedAddress,
    confidence_score: 0.5,
    geocoder_provider: "heuristic_parser",
  });
}

// Expose on window for easy client-side browser console testing
if (typeof window !== "undefined") {
  (window as any).geocodeAddress = geocodeAddress;
}
