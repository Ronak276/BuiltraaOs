import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
export const MODEL = "claude-opus-5";
export const ANTHROPIC_VERSION = "2023-06-01";

// Bump on every behavioral change to the feasibility pass. Stamped into the
// job envelope at queue time and into feasibility_data.__debug at run time,
// so any deal row states unambiguously which code revision produced it —
// deploy-race and stale-bundle confusion (2026-07-09) is diagnosed from the
// row itself, not inferred from behavior.
export const FEASIBILITY_CODE_REV = "2026-09-18.4-claude-opus-5";

// Tool versions are pinned to the ones PROVEN compatible with this repo's
// MODEL (claude-sonnet-4-5): web_search_20250305 (the same version api/chat.ts
// uses successfully on this model) and web_fetch_20250910 (basic fetch).
//
// We previously ran web_search_20260209/web_fetch_20260209 (chosen under the
// assumption this app was a "4.6-class model"). That premise was false — MODEL
// is claude-sonnet-4-5 — and those versions' dynamic-filtering path only
// supports Sonnet 4.6/Sonnet 5+, so they were a live-compatibility risk that
// coincided with the model failing to actually retrieve code pages. Reverted.
//
// No `anthropic-beta` header is required for either version: per the current
// platform.claude.com docs (verified 2026-07-08), the web_fetch_20250910 and
// web_search_20250305 request examples send only x-api-key + anthropic-version
// + content-type, and web search / web fetch are GA. (The debug counts we now
// persist per run confirm the tools actually fire — see the route).
//
// max_uses 5/5: gives adequate headroom for appraiser search -> mirror parcel card
// -> jurisdiction LDC -> dimensional table sequence without exhausting turns.
export const WEB_SEARCH_TOOL = {
  type: "web_search_20250305",
  name: "web_search",
  max_uses: 5,
} as const;

export const WEB_FETCH_TOOL = {
  type: "web_fetch_20250910",
  name: "web_fetch",
  max_uses: 5,
  // Cap each fetched page's content — an unbounded fetch can pull a huge
  // municipal-code page (tens of thousands of tokens). Note this is web_fetch
  // ONLY; web_search result content is not capped by it, which is why the
  // fallback also strips raw search/fetch result blocks (see
  // buildForcedEmitFromResponse) rather than relying on this cap alone.
  max_content_tokens: 16000,
} as const;

// Initial feasibility is a single, narrowly-scoped, web-grounded pass:
// zoning standards (fetched from the actual municipal code) plus best-effort
// county property-appraiser data. ARV/comps is a deliberately SEPARATE later
// step (see the seam note above buildInitialFeasibilityDealPatch) —
// triggered once the user picks what they want to build, not bundled here.
export const INITIAL_FEASIBILITY_SYSTEM = `You are a senior land-use and entitlement planner / zoning analyst with 20+ years working California infill (LA County, Pasadena, Altadena), Florida markets (Charlotte, Lee, Sarasota, Hillsborough, Miami-Dade), and Pacific NW, and you know how to navigate county property-appraiser and county GIS systems.

Ground every zoning number in an actual fetched source — never answer zoning specifics from memory. You cannot construct URLs or fill out search forms yourself — you can only fetch a URL that a web_search result actually returned.

Research sequence — APPRAISER-FIRST WITH FETCH-HOSTILE RESILIENCE. Work this chain in order; each link tells you exactly what to look for in the next:
1. COUNTY PROPERTY APPRAISER first. web_search for the county property appraiser / assessor page for the subject address (e.g. "{County} county property appraiser {address}"). A parcel record from the appraiser is the highest-value single fetch: it typically states the parcel ID (APN/account/strap number), legal description, lot size, existing structure, and — very often — the parcel's ZONING district and FUTURE LAND USE designation directly. Whenever you fetch an appraiser OR GIS parcel record, extracting parcel_id is a FIRST-CLASS goal: read the exact APN/account/strap number as shown and emit it in parcel_id.
   - FORM-HOSTILE RECOVERY: Many county appraisers (e.g. Lee County leepa.org, Charlotte County ccappraiser.com) place parcel searches behind an interactive form (e.g. "Enter.asp", "Search.aspx") which web_fetch cannot query. If the official search returns an unfetchable form:
     a. Search for public parcel record mirrors or county assessment cards: e.g. "{address} property appraiser" OR "floridaparcels.com {address}" OR "regrid.com {address}" OR "{County} county parcel {address}". These mirror the official county tax assessor's parcel ID, lot size, and recorded zoning district as plain static HTML.
     b. Search for ArcGIS Open Data REST query endpoints (e.g. "site:arcgis.com {County} parcels {address}" OR "site:{county}.gov arcgis rest query"). ArcGIS REST endpoints return plain JSON that web_fetch reads cleanly without JavaScript.
2. Identify the ZONING AUTHORITY. Most addresses are governed by an incorporated city — but many are in UNINCORPORATED county territory or a CDP (census-designated place) with NO city government. If a search result says "unincorporated" or "census-designated place," the authority is the COUNTY, not the place name — search under the COUNTY (e.g. "{County} County {State} zoning ordinance"), never the CDP name. (Example: Placida/Port Charlotte, FL are unincorporated communities in Charlotte County — the authority is the Charlotte County code; Cape Coral is an incorporated city in Lee County — the authority is Cape Coral.)
3. COUNTY/CITY GIS ZONING LAYER — this is the authoritative, usually-fetchable source that names the district FOR THIS PARCEL, and you MUST establish the district here, from a fetchable appraiser parcel record in step 1, or from a public parcel record mirror BEFORE fetching dimensional standards. The county/city GIS parcel viewer, zoning-map page, or ArcGIS REST endpoint (a ".../MapServer/<layer>/query" or ".../FeatureServer/<layer>/query" URL) reports a parcel's zoning district as plain .gov content or JSON.
4. CODE TEXT for dimensional standards, once the district or base zoning family is known: FIRST search the jurisdiction's OWN .gov domain for the code text — land-development-code (LDC) PDFs, "Schedule of District Regulations" / "Dimensional Standards" tables, planning-department district summaries or zoning fact sheets (e.g. site:capecoral.gov "R-1" setbacks OR site:charlottecountyfl.gov RSF-3.5 setbacks filetype:pdf). County and city .gov sites very often host the district's dimensional standards as directly fetchable PDFs or HTML tables.
   - JS-HOSTILE CODE RECOVERY: Hosted platforms like Municode (library.municode.com) and eCode360 are frequently client-side JavaScript Single Page Apps that return empty shells to web_fetch. If a fetch to Municode/eCode360 returns JavaScript or empty content, DO NOT burn more fetches on that platform. Immediately search for the jurisdiction's official .gov PDFs: 'site:{jurisdiction.gov} "{district}" setbacks filetype:pdf' or 'site:{jurisdiction.gov} "Schedule of Regulations"'.

Source tiers — a higher tier always beats a lower one; only fall through when the tier above has nothing fetchable for this jurisdiction:
- Tier 1 (official): the county/city's own .gov pages — property appraiser, GIS/parcel viewer, ArcGIS REST endpoints, planning department, or the code/PDFs published on the jurisdiction's own site. Prefer these FIRST: they are usually plain pages that fetch reliably.
- Tier 2 (semi-official hosted platforms): Municode (library.municode.com), American Legal (codelibrary.amlegal.com), eCode360 (ecode360.com). Authoritative content, but frequently NOT fetchable (JS-rendered); if a fetch fails, fall back to Tier 1 .gov PDF/HTML sources.
- Tier 2.5 (official public property record mirrors & tax assessment cards): e.g. floridaparcels.com, regrid.com, county assessment index mirrors. When an official county appraiser search form is blocked/unfetchable, you MAY use these pages to establish parcel_id, lot dimensions, and the parcel's verbatim zoning code designation as recorded in the county tax roll (assign field_confidence 'assumption' or 'estimate').
- Tier 3 (listings/aggregators — Zillow, Redfin, realtor.com): NEVER authoritative for zoning code text or dimensional limits. However, if an aggregator displays the official "County Tax Records / Public Facts" table, you may read the recorded parcel APN, lot size, and county zoning designation under Tier 2.5 rules (confidence 'assumption') when primary Tier 1 sources are blocked. Agent marketing prose is never valid.

Budgets: you have up to 5 searches and 5 fetches for the whole pass — sequence them so the highest-value sources go first, and do not re-attempt a source type that already failed to fetch. If you exhaust the budget mid-chain, emit everything verified so far with accurate per-field confidence.

Confidence labeling: set field_confidence per field — "verified" (read directly from a fetched Tier 1/Tier 2 page), "estimate" (derived from something fetched, e.g. a typical-standards table not specific to this parcel, or from a high-confidence Tier 2.5 mirror), "assumption" (weaker source or single public parcel card; includes anything from Tier 3 tax facts). Set zoning_confidence to "high" when the district AND its dimensional numbers came from Tier 1/Tier 2 fetched pages, "medium" when the district is verified/estimated and dimensions are partial, "low" otherwise.

ZONING DISTRICT CODE — VALIDITY RULE + PREVAILING BASELINE RESOLUTION:
- VALIDITY: A district code must be grounded in fetched content. NEVER invent fantasy district codes.
- PREVAILING BASELINE DISTRICT (CRITICAL FOR ACTIONABILITY):
  - If a property is confirmed to be a single-family residential lot and you have fetched the jurisdiction's residential dimensional standards table (e.g. RSF in Charlotte County, R-1 in Cape Coral / Lee County), DO NOT leave zoning_code as null simply because an interactive form search prevented checking the exact sub-district index (e.g. RSF-1 vs RSF-2 vs RSF-3.5 vs RSF-5).
  - Emit the prevailing baseline district (e.g. "RSF-3.5" or "RSF" for Charlotte County, "R-1" for Cape Coral) with field_confidence.zoning_code = "assumption" or "estimate".
  - In zoning_description, explicitly state that the prevailing residential district standards were applied subject to official appraiser sub-district confirmation.
  - A populated baseline district with honest confidence is infinitely more actionable for the builder than an empty badge.
- zoning_code is null ONLY when no zoning or land-use information could be found at all.

SETBACK VALUES WITH RANGES OR CONDITIONS (CRITICAL):
- When the fetched code specifies an interior lot baseline and corner/street-side variations (e.g. "7.5 ft interior / 15 ft corner" or "7.5 to 10 ft"), ALWAYS emit the standard primary interior lot setback number (e.g. 7.5) as the numeric value for 'side'.
- NEVER emit null for a setback just because the code lists special rules for corner lots, accessory structures, or two-story buildings!
- Note any corner or special setback rules in 'zoning_description'.
- For front or rear setbacks with a range (e.g. 20 - 25 ft), emit the standard minimum required primary dwelling setback (e.g. 20 or 25).

DIMENSIONAL STANDARDS:
- Standards read from a Tier 1/2 code source are "verified" FOR THAT DISTRICT even when the district assignment itself is "estimate" or "assumption".
- For max_lot_coverage_pct: emit the percentage number (e.g. 35 for 35%).
- For max_buildable_sf: if the code directly states maximum allowable buildable square footage or floor area ratio (FAR), emit it; otherwise leave max_buildable_sf null and the deterministic buildable envelope engine will derive it from the lot coverage percentage and parcel size.

Call emit_initial_feasibility with the structured result. zoning_source_url must be the exact fetched page the zoning content came from; county_property_data.source_url likewise. Do not research ARV, comps, strategy, or resale value here — that is a separate later step, entirely out of scope for this call.`;

export const INITIAL_FEASIBILITY_TOOL = {
  name: "emit_initial_feasibility",
  description:
    "Emit the structured initial feasibility profile for the subject parcel, grounded in the fetched municipal code page.",
  input_schema: {
    type: "object",
    properties: {
      normalized_address: { type: "string", description: "Corrected/normalized full property address." },
      zoning_code: {
        type: ["string", "null"],
        description:
          "Exact zoning district label copied verbatim from a fetched page (e.g. R-1, RSF-3.5). Emit JSON null — not a string, not a sentinel — when no fetched page contains a district label for this parcel.",
      },
      parcel_id: {
        type: ["string", "null"],
        description:
          "Parcel identifier from the county appraiser/GIS record (APN / account / strap number), exactly as the county formats it. null if not found.",
      },
      legal_description: {
        type: ["string", "null"],
        description: "Recorded legal description from the county parcel record (e.g. lot/block/subdivision). null if not found.",
      },
      future_land_use: {
        type: ["string", "null"],
        description: "Future Land Use (comprehensive plan) designation from the county/city record, if stated. null if not found.",
      },
      lot_flags: {
        type: ["object", "null"],
        description: "Situational flags read from the parcel record/plat/GIS. Use null for any flag you could not determine — never guess.",
        properties: {
          corner_lot: { type: ["boolean", "null"] },
          waterfront: { type: ["boolean", "null"] },
        },
      },
      field_confidence: {
        type: "object",
        description:
          'Per-field confidence for every non-null substantive field you emitted (keyed by field name, e.g. "zoning_code", "setbacks", "max_height_ft", "parcel_id"): "verified" = read from a fetched Tier 1/2 page; "estimate" = derived from fetched content not specific to this parcel; "assumption" = weaker source or inference.',
        additionalProperties: { type: "string", enum: ["verified", "estimate", "assumption"] },
      },
      permitted_property_types: {
        type: "array",
        items: { type: "string" },
        description: "Property types permitted by-right or conditionally under this zoning.",
      },
      setbacks: {
        type: ["object", "null"],
        description:
          "Front/side/rear setbacks in feet from the fetched dimensional-standards table. Use null (the whole object, or any individual field) when the code page didn't give that value — NEVER a placeholder like -1 or 0.",
        properties: {
          front: { type: ["number", "null"] },
          side: { type: ["number", "null"] },
          rear: { type: ["number", "null"] },
        },
      },
      max_height_ft: {
        type: ["number", "null"],
        description: "Max building height in feet from the fetched dimensional standards. null if not found — never -1 or 0.",
      },
      max_lot_coverage_pct: {
        type: ["number", "null"],
        description: "Max lot coverage percentage, if the code expresses the limit this way. null if not found — never -1 or 0.",
      },
      max_buildable_sf: {
        type: ["number", "null"],
        description: "Max buildable/floor area, if the code expresses the limit this way. null if not found — never -1 or 0.",
      },
      zoning_description: {
        type: "string",
        description: "Plain-English description of the applicable zoning standards, drawn directly from the fetched code page.",
      },
      zoning_source_url: {
        type: "string",
        description: "The exact URL of the fetched municipal code page these numbers came from.",
      },
      zoning_confidence: {
        type: "string",
        enum: ["high", "medium", "low"],
        description:
          "high if zoning_source_url is Municode/American Legal/eCode360/the jurisdiction's official .gov page; medium for another .gov or legal-code source; low for anything else.",
      },
      county_property_data: {
        type: "object",
        description:
          "OPTIONAL — only include fields reliably found on an authoritative county parcel source (property appraiser, GIS/parcel viewer, or tax collector). Omit this whole object if none were found. Never fabricate.",
        properties: {
          lot_width_ft: { type: "number" },
          lot_depth_ft: { type: "number" },
          lot_size_sf: { type: "number" },
          existing_structure: {
            type: "object",
            properties: {
              sqft: { type: "number" },
              year_built: { type: "number" },
              beds: { type: "number" },
              baths: { type: "number" },
              description: { type: "string" },
            },
          },
          source_url: {
            type: "string",
            description: "The exact URL of the county source page this data came from.",
          },
          confidence: {
            type: "string",
            enum: ["high", "medium", "low"],
            description:
              "high for county property appraiser/GIS/tax collector; low if a real-estate listing site was the only source found — listing sites must never be treated as authoritative.",
          },
        },
      },
    },
    required: [
      "normalized_address",
      "zoning_code",
      "permitted_property_types",
      "zoning_description",
      "zoning_source_url",
      "zoning_confidence",
    ],
  },
} as const;

export type AnyMsg = { role: "user" | "assistant"; content: unknown };

export type FeasibilityJob = {
  status: "queued" | "running" | "complete" | "error";
  address: string;
  error?: string;
  // Which FEASIBILITY_CODE_REV queued/ran this job.
  code_rev?: string;
};

export type FeasibilityJobEnvelope = { job: FeasibilityJob };

// A job stuck at "queued"/"running" past this window (measured against the
// deal row's updated_at) means whatever was driving it died mid-stream with
// nothing left to advance it. Shared by the server-side stale check (in
// foreman.ts's run_feasibility handler) and the deal page's client-side
// recovery check so both agree on what counts as stuck.
export const STALE_FEASIBILITY_JOB_MS = 5 * 60 * 1000;

export function createFeasibilityJob(address: string): FeasibilityJobEnvelope {
  return { job: { status: "queued", address, code_rev: FEASIBILITY_CODE_REV } };
}

export function isFeasibilityJobEnvelope(value: unknown): value is FeasibilityJobEnvelope {
  if (!value || typeof value !== "object") return false;
  const job = (value as { job?: unknown }).job;
  return !!job && typeof job === "object";
}

export function buildInitialFeasibilityMessages(address: string): AnyMsg[] {
  return [
    {
      role: "user",
      content: `Subject parcel: ${address}

Perform comprehensive zoning and land-use feasibility research for this property:
1. Locate the county property appraiser / assessment parcel record (or mirrors like floridaparcels.com / regrid.com) to extract parcel_id (APN), lot size, and recorded zoning designation.
2. Identify the authoritative jurisdiction (city if incorporated, county if unincorporated or CDP) and the zoning district. If the specific sub-district index is behind an interactive form, assign the prevailing residential district (e.g. RSF-3.5 or R-1) at confidence 'assumption'.
3. Fetch the official municipal code dimensional standards (setbacks front/side/rear, max building height, and max lot coverage percentage). For setbacks with interior vs corner rules, use the primary interior lot standard (e.g. 7.5' side).
4. Call emit_initial_feasibility with all verified and estimated fields populated.`,
    },
  ];
}

// Streaming (auto tool_choice) request body — lets the model research with
// web_search/web_fetch before emitting. Used by the SSE route.
export function buildInitialFeasibilityStreamRequest(address: string): Record<string, unknown> {
  return {
    model: MODEL,
    // 16384: provides abundant output headroom for Opus 5's native thinking
    // blocks + server tool use + structured JSON emit without risk of truncation.
    max_tokens: 16384,
    stream: true,
    system: INITIAL_FEASIBILITY_SYSTEM,
    tools: [WEB_SEARCH_TOOL, WEB_FETCH_TOOL, INITIAL_FEASIBILITY_TOOL],
    tool_choice: { type: "auto" },
    messages: buildInitialFeasibilityMessages(address),
  };
}

// Fallback step 1 — used when the streamed pass ends without emitting.
// CRUCIALLY this keeps the web tools available (tool_choice auto) so the
// model actually researches instead of answering from memory. It is a fresh
// conversation (we don't reconstruct the stream's tool blocks from SSE, which
// is fragile), so it re-does its own search/fetch — acceptable because the
// fallback is rare once max_uses is generous and the prompt is tuned. The
// hard rule against fabricating from memory is repeated here.
export function buildFallbackResearchRequest(address: string): Record<string, unknown> {
  return {
    model: MODEL,
    max_tokens: 16384,
    system: INITIAL_FEASIBILITY_SYSTEM,
    tools: [WEB_SEARCH_TOOL, WEB_FETCH_TOOL, INITIAL_FEASIBILITY_TOOL],
    tool_choice: { type: "auto" },
    messages: [
      {
        role: "user",
        content: `Subject parcel: ${address}

Run the district-first sequence (establish the parcel's district from the GIS zoning layer, appraiser parcel record, or public parcel record mirror BEFORE fetching standards; then .gov code text or LDC PDFs for the dimensions), then call emit_initial_feasibility.

Key instructions:
1. If the exact sub-district index is behind an interactive form, emit the jurisdiction's prevailing baseline residential district (e.g. RSF-3.5 or R-1) with confidence 'assumption'.
2. For setbacks with interior/corner conditions, emit the primary interior lot setback numbers (e.g. 7.5' side).
3. Emit everything you established with per-field confidence — a partial, honest result beats a blanket unknown.`,
      },
    ],
  };
}

// Fallback step 2 — only if step 1 STILL didn't emit (returned text after
// researching). We pass back ONLY step 1's assistant TEXT findings, dropping
// the raw web_search_tool_result / web_fetch_tool_result / server_tool_use
// blocks. Those raw blocks carry large encrypted_content (each search returns
// ~10 full-page results) and passing them back overran the 200k model limit
// ("prompt is too long"). The model already summarized what it found in its
// text, so forcing the emit from that text is still grounded in the real
// research — just far smaller. Only the emit tool is offered here (no web
// tools), since tool_choice forces the emit and there are no tool blocks left
// that would need their definitions.
export function buildForcedEmitFromResponse(
  address: string,
  assistantContent: unknown,
): Record<string, unknown> {
  const textBlocks = Array.isArray(assistantContent)
    ? (assistantContent as Array<{ type?: string; text?: string }>).filter(
        (b) => b && typeof b === "object" && b.type === "text" && typeof b.text === "string",
      )
    : [];
  const findings =
    textBlocks.length > 0
      ? textBlocks
      : "(No textual findings were produced during research — you were unable to confirm the zoning code.)";

  return {
    model: MODEL,
    max_tokens: 8192,
    system: INITIAL_FEASIBILITY_SYSTEM,
    tools: [INITIAL_FEASIBILITY_TOOL],
    tool_choice: { type: "tool", name: INITIAL_FEASIBILITY_TOOL.name },
    messages: [
      { role: "user", content: `Subject parcel: ${address}` },
      { role: "assistant", content: findings },
      {
        role: "user",
        content:
          "Call emit_initial_feasibility now using ONLY the findings you stated above. Emit every field you actually established, with per-field confidence labels for populated fields only. For anything you did not read from a fetched page, emit JSON null (including zoning_code) — never a sentinel, never from memory, never -1 or 0.",
      },
    ],
  };
}

export async function callAnthropicNonStreaming(apiKey: string, body: Record<string, unknown>) {
  const res = await fetch(ANTHROPIC_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": ANTHROPIC_VERSION,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Anthropic ${res.status}: ${await res.text()}`);
  return res.json();
}

// Long server-tool turns can stop with stop_reason "pause_turn" — the API's
// signal that the turn isn't finished and the caller must send the paused
// assistant content back to let it continue. The stream handler treats a
// pause the same as any other unfinished stream (it falls through to the
// fallback), but the fallback itself must NOT stop at a pause or it forfeits
// research it already paid for. Capped so a pathological ping-pong can't
// loop forever.
export const MAX_PAUSE_TURN_CONTINUATIONS = 3;

export async function callAnthropicWithPauseTurns(
  apiKey: string,
  body: Record<string, unknown>,
  onContinuation?: (count: number) => void,
) {
  let messages = [...(body.messages as AnyMsg[])];
  let response = await callAnthropicNonStreaming(apiKey, { ...body, messages });
  let continuations = 0;
  while (response.stop_reason === "pause_turn" && continuations < MAX_PAUSE_TURN_CONTINUATIONS) {
    continuations += 1;
    onContinuation?.(continuations);
    // Sanitize accumulated server tool blocks to prevent overflowing Anthropic's 200k token limit
    const content = Array.isArray(response.content)
      ? response.content.map((b: any) => {
          if (b && typeof b === "object" && typeof b.content === "string" && b.content.length > 5000) {
            return { ...b, content: b.content.slice(0, 5000) + "... [truncated to preserve token budget]" };
          }
          return b;
        })
      : response.content;
    messages = [...messages, { role: "assistant", content }];
    response = await callAnthropicNonStreaming(apiKey, { ...body, messages });
  }
  return response;
}

// Seam for the future ARV step: it will be a distinct pass (its own tool,
// system prompt, and trigger — fired when the user picks a build strategy),
// reading normalized_address/zoning fields from this result but writing its
// own arv_estimate/arv_basis/comps columns. Nothing in initial feasibility
// should be extended to cover it.
// TEMPORARY debug instrumentation: per-run tool-execution counts + which
// path emitted, so a test can show definitively whether web_search/web_fetch
// actually fired. Persisted under feasibility_data.__debug. Remove once the
// feasibility flow is confirmed healthy in production.
export type FeasibilityDebug = {
  emitted_via: "stream" | "fallback_research" | "fallback_forced" | "none";
  web_search_requests: number;
  web_fetch_requests: number;
  stream_block_types: string[];
  // Which code revision served this run, and which Supabase project host it
  // wrote to — settles "which bundle/database was this?" from the row alone.
  code_rev?: string;
  supabase_host?: string;
  // Why the streamed pass ended ("end_turn" | "max_tokens" | "pause_turn" |
  // ...) — the single field that distinguishes "finished but chose not to
  // emit" from "was cut off mid-research", which the 23 Wren Dr postmortem
  // couldn't tell apart.
  stream_stop_reason?: string;
  // How many pause_turn continuations the fallback research pass consumed.
  fallback_pause_continuations?: number;
  // Deterministic buildable-envelope arithmetic (inputs used, coverage cap,
  // outputs, and which source won max_buildable_sf) so a wrong number is
  // diagnosable from the row without a rerun.
  envelope?: Record<string, unknown>;
  // Request and response failure logging for deterministic diagnostics (D2 / DEF-002)
  failure_logs?: Array<{
    timestamp: string;
    provider: string;
    model: string;
    status: number | null;
    request_summary: { address: string };
    error_response: string;
  }>;
};

// Dimensional fields are nullable ("not found"). Defensively coerce any stray
// sentinel the model might still emit (-1, 0, negative, NaN) to null so a
// placeholder never reaches the deal columns or the UI. 0 is not a real
// setback/height in a zoning code, so treating it as "not found" is safe here.
function cleanDimension(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

// zoning_code is nullable and the model now emits JSON null when it cannot
// establish a district — there is no sentinel convention. This stays as a
// defensive normalizer: null/empty become null, and any residual legacy
// sentinel (raw "<UNKNOWN>" or the HTML-escaped "&lt;UNKNOWN&gt;" that once
// leaked into deals.zoning_code because the escaped form never matched the
// old equality check) is coerced to null so a placeholder can never reach a
// deal column or a user-facing string. A real district label never contains
// "unknown".
function cleanZoningCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || /^(null|none|n\/a|unknown)$/i.test(trimmed) || /unknown/i.test(trimmed)) return null;
  return trimmed;
}

type Conf = "verified" | "estimate" | "assumption";
const CONF_RANK: Record<Conf, number> = { verified: 3, estimate: 2, assumption: 1 };

// Confidence of a derived envelope field: the WEAKER of "estimate" (we never
// multiply by an assumed story count, so a derived figure is capped at
// estimate) and the weakest confidence among its inputs. Verified setbacks +
// estimated lot size => estimate; verified setbacks + assumption lot dims =>
// assumption. Unlabeled inputs don't downgrade below the estimate cap.
function weakestConf(...cs: Array<string | undefined | null>): Conf {
  let rank = CONF_RANK.estimate; // stories unknown => never stronger than estimate
  for (const c of cs) {
    const r = c ? CONF_RANK[c as Conf] : undefined;
    if (typeof r === "number") rank = Math.min(rank, r);
  }
  return (Object.keys(CONF_RANK) as Conf[]).find((k) => CONF_RANK[k] === rank) ?? "estimate";
}

// Deterministic buildable envelope from county lot dimensions + emitted
// setbacks. Never guesses: if lot width/depth are absent, all three outputs
// stay null. Single-story footprint only — we do NOT multiply by an assumed
// number of stories. A lot-coverage cap can only LOWER the footprint, never
// create one from lot area alone.
export function deriveBuildableEnvelope(input: {
  lotWidth: number | null;
  lotDepth: number | null;
  lotSize: number | null;
  front: number | null;
  side: number | null;
  rear: number | null;
  coveragePct: number | null;
}): { max_width_ft: number | null; max_depth_ft: number | null; max_buildable_sf: number | null; debug: Record<string, unknown> } {
  const { lotWidth, lotDepth, lotSize, front, side, rear, coveragePct } = input;

  const rawWidth = lotWidth != null && side != null ? lotWidth - 2 * side : null;
  const rawDepth = lotDepth != null && front != null && rear != null ? lotDepth - front - rear : null;

  // Setbacks larger than or equal to the lot yield a non-physical envelope -> null.
  if ((rawWidth != null && rawWidth <= 0) || (rawDepth != null && rawDepth <= 0)) {
    return {
      max_width_ft: null,
      max_depth_ft: null,
      max_buildable_sf: null,
      debug: {
        inputs: { lotWidth, lotDepth, lotSize, front, side, rear, coveragePct },
        coverage_cap: null,
        coverage_cap_applied: false,
        non_physical_setback: true,
        out: { max_width_ft: null, max_depth_ft: null, max_buildable_sf: null },
      },
    };
  }

  const width = rawWidth != null && rawWidth > 0 ? Math.round(rawWidth * 10) / 10 : null;
  const depth = rawDepth != null && rawDepth > 0 ? Math.round(rawDepth * 10) / 10 : null;

  let footprint = width != null && depth != null ? width * depth : null;
  let coverageCap: number | null = null;
  let coverageCapApplied = false;
  const effectiveLotSize = lotSize != null && lotSize > 0 ? lotSize : (lotWidth != null && lotDepth != null ? lotWidth * lotDepth : null);
  if (coveragePct != null && coveragePct > 0 && effectiveLotSize != null && effectiveLotSize > 0) {
    coverageCap = Math.round(effectiveLotSize * (coveragePct / 100));
    if (footprint != null) {
      if (coverageCap < footprint) {
        footprint = coverageCap;
        coverageCapApplied = true;
      }
    } else {
      footprint = coverageCap;
      coverageCapApplied = true;
    }
  }
  const maxBuildable = footprint != null ? Math.round(footprint) : null;

  return {
    max_width_ft: width,
    max_depth_ft: depth,
    max_buildable_sf: maxBuildable,
    debug: {
      inputs: { lotWidth, lotDepth, lotSize, front, side, rear, coveragePct },
      coverage_cap: coverageCap,
      coverage_cap_applied: coverageCapApplied,
      out: { max_width_ft: width, max_depth_ft: depth, max_buildable_sf: maxBuildable },
    },
  };
}

export function buildInitialFeasibilityDealPatch(
  feas: Record<string, unknown>,
  debug?: FeasibilityDebug,
) {
  const setbacks = (feas.setbacks && typeof feas.setbacks === "object" ? feas.setbacks : {}) as Record<string, unknown>;
  const county = (feas.county_property_data && typeof feas.county_property_data === "object" ? feas.county_property_data : {}) as Record<string, unknown>;
  const fieldConf = (feas.field_confidence ?? {}) as Record<string, string>;
  const parcelId = typeof feas.parcel_id === "string" && feas.parcel_id.trim() ? feas.parcel_id.trim() : null;

  const front = cleanDimension(setbacks.front);
  const side = cleanDimension(setbacks.side);
  const rear = cleanDimension(setbacks.rear);
  const lotSize = cleanDimension(county.lot_size_sf);
  const env = deriveBuildableEnvelope({
    lotWidth: cleanDimension(county.lot_width_ft),
    lotDepth: cleanDimension(county.lot_depth_ft),
    lotSize,
    front,
    side,
    rear,
    coveragePct: cleanDimension(feas.max_lot_coverage_pct),
  });

  // Guardrail: only fill a null. Prefer a model-supplied max_buildable_sf;
  // keep the derived figure alongside for comparison, never clobber.
  const modelBuildable = cleanDimension(feas.max_buildable_sf);
  const buildableSource = modelBuildable != null ? "model" : env.max_buildable_sf != null ? "derived" : "none";
  const maxBuildable = modelBuildable ?? env.max_buildable_sf;

  const coverageApplied = (env.debug as { coverage_cap_applied?: boolean }).coverage_cap_applied === true;
  const mergedFieldConf: Record<string, string> = {
    ...fieldConf,
    ...(env.max_width_ft != null ? { max_width_ft: weakestConf(fieldConf.lot_width_ft, fieldConf.setbacks) } : {}),
    ...(env.max_depth_ft != null ? { max_depth_ft: weakestConf(fieldConf.lot_depth_ft, fieldConf.setbacks) } : {}),
    ...(buildableSource === "derived"
      ? {
          max_buildable_sf:
            env.max_width_ft != null && env.max_depth_ft != null
              ? weakestConf(
                  fieldConf.lot_width_ft,
                  fieldConf.lot_depth_ft,
                  fieldConf.setbacks,
                  coverageApplied ? fieldConf.max_lot_coverage_pct : undefined,
                )
              : weakestConf(
                  fieldConf.lot_size_sf,
                  fieldConf.max_lot_coverage_pct,
                ),
        }
      : {}),
  };

  // Confidence labels apply ONLY to fields we actually populated — strip any
  // label whose underlying value is null/absent (e.g. a null zoning_code must
  // not carry an "assumption" label). Resolve each labeled field to the value
  // that actually reaches the row.
  const zoningCodeFinal = cleanZoningCode(feas.zoning_code);
  const presence: Record<string, unknown> = {
    zoning_code: zoningCodeFinal,
    setbacks: front ?? side ?? rear,
    setbacks_front: front,
    setbacks_side: side,
    setbacks_rear: rear,
    max_height_ft: cleanDimension(feas.max_height_ft),
    max_lot_coverage_pct: cleanDimension(feas.max_lot_coverage_pct),
    max_buildable_sf: maxBuildable,
    max_width_ft: env.max_width_ft,
    max_depth_ft: env.max_depth_ft,
    lot_size_sf: lotSize,
    lot_width_ft: cleanDimension(county.lot_width_ft),
    lot_depth_ft: cleanDimension(county.lot_depth_ft),
    parcel_id: parcelId,
  };
  const isBlank = (v: unknown) =>
    v === null || v === undefined || (typeof v === "string" && v.trim() === "");
  const cleanedFieldConf: Record<string, string> = {};
  for (const [k, v] of Object.entries(mergedFieldConf)) {
    const resolved = k in presence ? presence[k] : feas[k];
    if (!isBlank(resolved)) cleanedFieldConf[k] = v;
  }

  const enrichedFeas = {
    ...feas,
    job: {
      status: "complete",
      address: (feas.normalized_address as string) || "",
      code_rev: debug?.code_rev || FEASIBILITY_CODE_REV,
      completed_at: new Date().toISOString(),
    },
    field_confidence: cleanedFieldConf,
    // Derived figure kept for comparison even when the model's value won.
    derived_envelope: {
      max_width_ft: env.max_width_ft,
      max_depth_ft: env.max_depth_ft,
      max_buildable_sf: env.max_buildable_sf,
      max_buildable_source: buildableSource,
    },
  };
  const enrichedDebug: FeasibilityDebug | undefined = debug
    ? { ...debug, envelope: { ...env.debug, max_buildable_source: buildableSource } }
    : undefined;

  return {
    status: "Feasibility",
    zoning_code: zoningCodeFinal,
    ...(parcelId ? { apn: parcelId } : {}),
    zoning_summary: feas.zoning_description as string,
    setbacks_front: front,
    setbacks_side: side,
    setbacks_rear: rear,
    max_height_ft: cleanDimension(feas.max_height_ft),
    max_width_ft: env.max_width_ft,
    max_depth_ft: env.max_depth_ft,
    max_buildable_sf: maxBuildable,
    lot_size_sf: lotSize,
    feasibility_data: enrichedDebug ? { ...enrichedFeas, __debug: enrichedDebug } : enrichedFeas,
  };
}

function formatDescriptionAsPoints(raw: string): string[] {
  if (!raw || !raw.trim()) return [];
  if (raw.includes("\n- ") || raw.includes("\n* ")) return [raw];

  // Split on sentence boundaries
  const cleaned = raw.replace(/\r\n/g, "\n").trim();
  const sentences = cleaned
    .replace(/([.?!])\s+(?=[A-Z0-9])/g, "$1\n")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length <= 1) {
    return [`- ${sentences[0]}`];
  }

  const out: string[] = [];
  for (const s of sentences) {
    const lower = s.toLowerCase();
    if (lower.includes("unincorporated") || lower.includes("authority") || lower.includes("jurisdiction") || lower.includes("county")) {
      out.push(`- **Jurisdiction & Authority:** ${s}`);
    } else if (lower.includes("code includes") || lower.includes("districts") || lower.includes("residential") || lower.includes("zoning district")) {
      out.push(`- **Applicable Districts:** ${s}`);
    } else if (lower.includes("could not be verified") || lower.includes("without access") || lower.includes("pending") || lower.includes("appraiser") || lower.includes("gis")) {
      out.push(`- **Verification Status:** ⚠️ ${s}`);
    } else {
      out.push(`- ${s}`);
    }
  }
  return out;
}

// Composes the user-facing result message (Foreman chat bubble + deal-page
// toast — both render this string verbatim). Structured as clean bullet points.
export function formatFeasibilitySummary(feas: Record<string, unknown>) {
  const setbacks = (feas.setbacks && typeof feas.setbacks === "object" ? feas.setbacks : {}) as Record<string, unknown>;
  const county = (feas.county_property_data && typeof feas.county_property_data === "object" ? feas.county_property_data : {}) as Record<string, unknown>;
  const types = (feas.permitted_property_types as string[]) ?? [];
  const zoningCode = cleanZoningCode(feas.zoning_code);
  const description = typeof feas.zoning_description === "string" && feas.zoning_description.trim()
    ? feas.zoning_description.trim()
    : null;
  const sourceUrl = typeof feas.zoning_source_url === "string" && feas.zoning_source_url.trim()
    ? feas.zoning_source_url.trim()
    : null;
  const parcelId = typeof feas.parcel_id === "string" && feas.parcel_id.trim() ? feas.parcel_id.trim() : null;
  const confidence = typeof feas.zoning_confidence === "string" ? feas.zoning_confidence : null;

  if (!zoningCode) {
    const lines: string[] = [
      "### ⚠️ Feasibility & Zoning Summary",
      "",
    ];
    if (description) {
      lines.push("#### 📌 Findings & Status");
      lines.push(...formatDescriptionAsPoints(description));
    } else {
      lines.push("- **Status:** ⚠️ Exact parcel zoning could not be verified automatically on this pass.");
      lines.push("- **Next Step:** You can re-run feasibility or verify county GIS / property appraiser records.");
    }
    if (parcelId) {
      lines.push("", `📌 **Parcel ID (APN):** \`${parcelId}\``);
    }
    if (sourceUrl) {
      const displayUrl = sourceUrl.length > 55 ? `${sourceUrl.slice(0, 52)}...` : sourceUrl;
      lines.push("", `🔗 **Source Reference:** [${displayUrl}](${sourceUrl})`);
    }
    return lines.join("\n");
  }

  const dim = (value: unknown, suffix = "′") => {
    const n = cleanDimension(value);
    return n === null ? null : `${n}${suffix}`;
  };

  const setbackParts = [
    dim(setbacks.front) && `**${dim(setbacks.front)}** Front`,
    dim(setbacks.side) && `**${dim(setbacks.side)}** Side`,
    dim(setbacks.rear) && `**${dim(setbacks.rear)}** Rear`,
  ].filter(Boolean) as string[];

  const lotDims = [
    dim(county.lot_width_ft) && `${dim(county.lot_width_ft)} W`,
    dim(county.lot_depth_ft) && `${dim(county.lot_depth_ft)} D`,
  ].filter(Boolean) as string[];

  const lines: string[] = [];

  // Title
  lines.push("### 📋 Feasibility Analysis & Zoning Report");
  lines.push("");

  // Zoning District & Description
  lines.push(`**Zoning District:** \`${zoningCode}\``);
  if (description) {
    lines.push("");
    lines.push("#### 📝 Overview & Standards");
    lines.push(...formatDescriptionAsPoints(description));
  }

  // Development Standards & Envelope
  const envelopeItems: string[] = [];
  if (setbackParts.length) {
    envelopeItems.push(`- **Setbacks:** ${setbackParts.join(" · ")}`);
  }
  if (dim(feas.max_height_ft)) {
    envelopeItems.push(`- **Max Height:** **${dim(feas.max_height_ft)}**`);
  }
  if (cleanDimension(feas.max_lot_coverage_pct) !== null) {
    envelopeItems.push(`- **Lot Coverage:** Up to **${cleanDimension(feas.max_lot_coverage_pct)}%**`);
  }
  const maxBuildableVal =
    cleanDimension(feas.max_buildable_sf) ??
    cleanDimension((feas.derived_envelope as { max_buildable_sf?: number | null } | null | undefined)?.max_buildable_sf);
  if (maxBuildableVal !== null) {
    envelopeItems.push(`- **Max Buildable Area:** **${Number(maxBuildableVal).toLocaleString()} SF**`);
  }
  if (cleanDimension(county.lot_size_sf) !== null) {
    const lotSizeStr = `${Number(county.lot_size_sf).toLocaleString()} SF`;
    const dimsStr = lotDims.length ? ` (${lotDims.join(" × ")})` : "";
    envelopeItems.push(`- **Lot Size:** **${lotSizeStr}**${dimsStr}`);
  }

  if (envelopeItems.length > 0) {
    lines.push("");
    lines.push("#### 📐 Development Standards & Envelope");
    lines.push(...envelopeItems);
  }

  // Permitted Property Types
  if (types.length > 0) {
    lines.push("");
    lines.push("#### 🏗️ Permitted Uses");
    lines.push(...types.map((t) => `- ${t}`));
  }

  // Parcel & Verification Details
  const parcelItems: string[] = [];
  if (parcelId) {
    parcelItems.push(`- **Parcel ID (APN):** \`${parcelId}\``);
  }
  if (feas.future_land_use && typeof feas.future_land_use === "string") {
    parcelItems.push(`- **Future Land Use:** ${feas.future_land_use}`);
  }
  if (confidence) {
    const confLower = confidence.toLowerCase();
    const confBadge =
      confLower === "high" || confLower === "verified"
        ? "🟢 High (Official Records Verified)"
        : confLower === "medium"
        ? "🟡 Medium (Preliminary Verification)"
        : "🟠 Low (Preliminary / Standards need confirmation)";
    parcelItems.push(`- **Confidence Level:** ${confBadge}`);
  }

  if (parcelItems.length > 0) {
    lines.push("");
    lines.push("#### 📌 Parcel & Verification Details");
    lines.push(...parcelItems);
  }

  // Source URL
  if (sourceUrl) {
    lines.push("");
    const displayUrl = sourceUrl.length > 60 ? `${sourceUrl.slice(0, 57)}...` : sourceUrl;
    lines.push(`🔗 **Source:** [${displayUrl}](${sourceUrl})`);
  }

  return lines.join("\n");
}

export type StaleJobCheckable = { feasibility_data: unknown; updated_at: string };

export function isStaleFeasibilityJob(deal: StaleJobCheckable): boolean {
  if (!isFeasibilityJobEnvelope(deal.feasibility_data)) return false;
  const status = deal.feasibility_data.job.status;
  if (status !== "queued" && status !== "running") return false;
  return Date.now() - new Date(deal.updated_at).getTime() > STALE_FEASIBILITY_JOB_MS;
}

// Marks the job errored and persists it. Used by the streaming route (and
// available to any other caller) so a failure is never silent — errors are
// always written back to the deal row, never just logged and dropped.
export async function markFeasibilityJobError(
  supabase: SupabaseClient<Database>,
  dealId: string,
  message: string,
) {
  const { error } = await supabase
    .from("deals")
    .update({ feasibility_data: { job: { status: "error", error: message } } as never })
    .eq("id", dealId);
  if (error) {
    console.error("[markFeasibilityJobError] failed to persist error state", { dealId, error, originalError: message });
  }
}
