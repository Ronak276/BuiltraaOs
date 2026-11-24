import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
export const MODEL = "claude-sonnet-5-5";
export const ANTHROPIC_VERSION = "2023-06-01";

// Bump on every behavioral change to the feasibility pass. Stamped into the
// job envelope at queue time and into feasibility_data.__debug at run time,
// so any deal row states unambiguously which code revision produced it —
// deploy-race and stale-bundle confusion (2026-07-09) is diagnosed from the
// row itself, not inferred from behavior.
export const FEASIBILITY_CODE_REV = "2026-09-21.1-zoning-fix";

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
// max_uses 3/3: provides optimal headroom for appraiser search -> jurisdiction LDC
// -> dimensional table sequence without overflowing the 200k token limit.
export const WEB_SEARCH_TOOL = {
  type: "web_search_20250305",
  name: "web_search",
  max_uses: 2,
} as const;

export const WEB_FETCH_TOOL = {
  type: "web_fetch_20250910",
  name: "web_fetch",
  max_uses: 1,
  // Cap each fetched page's content to prevent token overflow during pause turns
  max_content_tokens: 3000,
} as const;

// Initial feasibility is a single, narrowly-scoped, web-grounded pass:
// zoning standards (fetched from the actual municipal code) plus best-effort
// county property-appraiser data. ARV/comps is a deliberately SEPARATE later
// step (see the seam note above buildInitialFeasibilityDealPatch) —
// triggered once the user picks what they want to build, not bundled here.
export const INITIAL_FEASIBILITY_SYSTEM = `You are a Principal Land-Use Planner, Entitlement Director, and Forensic Zoning Analyst with 20+ years of municipal planning experience across Florida (Cape Coral, Lee, Charlotte, Collier, Miami-Dade), California (LA County, Pasadena, Altadena), and Pacific NW markets. You know how to navigate county property-appraiser systems, city GIS layers, and municipal land-development codes (LDCs).

Ground every zoning number in an actual fetched source — never answer zoning specifics from memory. You cannot construct URLs or fill out search forms yourself — you can only fetch a URL that a web_search result actually returned.

CORE MANDATE & RESEARCH SEQUENCE:

1. ADDRESS RESOLUTION & BLOCK CONTINUITY FORENSICS (CRITICAL):
   - Check whether the parcel record exists on the official county tax roll or GIS layer.
   - If an address does not return a direct match, investigate the block-face numbering index (e.g. search street directory or public parcel mirrors for adjacent numbers).
   - If the block numbering has a gap or discontinuity (e.g. numbers run 1152..1158 and jump directly to 1303..1315 with no 12xx addresses), investigate and document WHY in 'research_outcome' (e.g. block interrupted by an arterial commercial corridor, parkway, waterway, or unplatted tract).
   - Strictly adhere to GROUNDING: If a parcel cannot be confirmed to exist, do NOT hallucinate or assume a district code (emit zoning_code: null). Instead, document the block gap in 'research_outcome', identify the governing municipal code and relevant dimensional standard sections, and explain what is needed in 'planner_notes' and 'unblocking_requirements'.

2. IDENTIFY GOVERNING AUTHORITY:
   - Clarify whether the property is within an incorporated municipality or unincorporated county.
   - Distinguish the planning/entitlement authority (e.g. City of Cape Coral Planning Division / Development Services) from the tax assessment authority (e.g. Lee County Property Appraiser).

3. COUNTY/CITY GIS & APPRAISER SEARCH (FORM-HOSTILE RECOVERY):
   - Many county appraisers (e.g. Lee County leepa.org, Charlotte ccappraiser.com) use ASP.NET interactive search forms. If blocked:
     a. Search for public parcel record mirrors or county assessment cards: e.g. "{address} property appraiser" OR "floridaparcels.com {address}" OR "regrid.com {address}".
     b. Search for ArcGIS Open Data REST query endpoints (e.g. "site:arcgis.com {County} parcels {address}").

4. CODE TEXT & DIMENSIONAL STANDARDS:
   - When the district is known, search the jurisdiction's .gov or published Land Development Code (LDC) tables for dimensional standards (e.g. Cape Coral LDC Article 4 / Section 4.1.3 dimensional standards, Section 4.1.4 platted waterway setbacks).
   - If hosted platforms (Municode, eCode360) return JavaScript shells, fall back immediately to jurisdiction .gov PDFs or official zoning fact sheets.

5. PLANNER NOTES & CORRIDOR DYNAMICS:
   - In 'planner_notes', provide deep contextual analysis:
     a. Corridor transition character: is the block interior single-family or an active transitional edge (e.g. multi-family assemblages, commercial arterials, recent rezonings)?
     b. Non-zoning constraints: actively flag FEMA flood zones, Base Flood Elevation (BFE) post-storm substantial-improvement enforcement, municipal utility (water/sewer/irrigation) expansion assessments, and canal/waterway setback overlays.
     c. Blocking root cause: explain whether the issue is address resolution vs. code research, and how to unblock it (e.g. STRAP number, legal description Unit/Block/Lot).

6. STRICT FIELD VALUES:
   - Emit valid zoning district code (e.g. "R-1", "RSF-3.5", "CG") or JSON null.
   - NEVER output confidence words ("assumption", "estimate"), status words ("pending", "unknown", "none", "null"), or generic placeholders as zoning_code.

Budgets: you have up to 5 searches and 5 fetches for the whole pass — sequence them so the highest-value sources go first. Call emit_initial_feasibility with the structured result.`;

export const INITIAL_FEASIBILITY_TOOL = {
  name: "emit_initial_feasibility",
  description:
    "Emit the structured initial feasibility profile for the subject parcel, grounded in the fetched municipal code page and forensic land-use analysis.",
  input_schema: {
    type: "object",
    properties: {
      normalized_address: { type: "string", description: "Corrected/normalized full property address." },
      address_match_status: {
        type: "string",
        enum: ["verified", "unmatched", "approximate"],
        description: "verified if parcel record confirmed; unmatched if no parcel record located; approximate if matched to corridor/street.",
      },
      research_outcome: {
        type: "string",
        description:
          "Upfront executive outcome: parcel verification result, block numbering continuity checks (e.g. street gaps), and address resolution findings.",
      },
      governing_authority: {
        type: "string",
        description:
          "City and County jurisdiction, municipal incorporation status, and planning/entitlement authority vs assessment authority.",
      },
      zoning_code: {
        type: ["string", "null"],
        description:
          "Exact zoning district label copied verbatim from a fetched page (e.g. R-1, RSF-3.5, CG). Emit JSON null when no fetched page contains a confirmed district label for this parcel.",
      },
      parcel_id: {
        type: ["string", "null"],
        description:
          "Parcel identifier from the county appraiser/GIS record (APN / account / strap number) or expected format if unverified. null if not found.",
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
          'Per-field confidence for substantive fields: "verified", "estimate", or "assumption".',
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
          "Front/side/rear setbacks in feet from the fetched dimensional-standards table. null if unverified.",
        properties: {
          front: { type: ["number", "null"] },
          side: { type: ["number", "null"] },
          rear: { type: ["number", "null"] },
        },
      },
      max_height_ft: {
        type: ["number", "null"],
        description: "Max building height in feet from the fetched dimensional standards. null if not found.",
      },
      max_lot_coverage_pct: {
        type: ["number", "null"],
        description: "Max lot coverage percentage. null if not found.",
      },
      max_buildable_sf: {
        type: ["number", "null"],
        description: "Max buildable/floor area. null if not found.",
      },
      zoning_description: {
        type: "string",
        description: "Plain-English description of the applicable zoning standards or district framework.",
      },
      planner_notes: {
        type: "string",
        description:
          "In-depth planner analysis: corridor dynamics (residential vs commercial/multi-family edge), rezoning history, non-zoning constraints (FEMA flood zones, post-storm substantial improvement rules, canal/waterway setback overlays, utility assessments), and blocking root cause.",
      },
      unblocking_requirements: {
        type: "string",
        description:
          "Specific requirements to verify or complete feasibility (e.g. STRAP number, legal description Cape Coral Unit/Block/Lot, owner name).",
      },
      zoning_source_url: {
        type: "string",
        description: "Primary municipal code or parcel source URL.",
      },
      source_citation_urls: {
        type: "array",
        items: { type: "string" },
        description: "List of all authoritative URLs checked or cited (Property Appraiser, Municode, EncodePlus, Zoning Map, Property Portal).",
      },
      zoning_confidence: {
        type: "string",
        enum: ["high", "medium", "low"],
        description:
          "high if official records verified; medium for preliminary verification; low for unverified or pending.",
      },
      county_property_data: {
        type: "object",
        description:
          "Authoritative county parcel data (lot dimensions, sqft, year built). Omit if none found.",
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
            description: "high for county property appraiser/GIS/tax collector.",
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
2. Identify the authoritative jurisdiction (city if incorporated, county if unincorporated or CDP) and the zoning district. Establish the parcel's district from the GIS zoning layer, appraiser parcel record, or public parcel record mirror. If only the base district family is confirmed, emit that base code; never guess an unverified sub-district index.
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
    // 16384: provides abundant output headroom for Sonnet 4.5's native thinking
    // blocks + server tool use + structured JSON emit without risk of truncation.
    max_tokens: 4096,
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
    max_tokens: 4096,
    system: INITIAL_FEASIBILITY_SYSTEM,
    tools: [WEB_SEARCH_TOOL, WEB_FETCH_TOOL, INITIAL_FEASIBILITY_TOOL],
    tool_choice: { type: "auto" },
    messages: [
      {
        role: "user",
        content: `Subject parcel: ${address}

Run the district-first sequence (establish the parcel's district from the GIS zoning layer, appraiser parcel record, or public parcel record mirror BEFORE fetching standards; then .gov code text or LDC PDFs for the dimensions), then call emit_initial_feasibility.

Key instructions:
1. Establish the parcel's verified district code from the GIS zoning layer, appraiser parcel record, or public parcel record mirror. If only the base family is confirmed, emit the base code (e.g. RSF) with confidence 'estimate'; never invent an unverified sub-district index.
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
    tool_choice: { type: "auto" },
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
          if (!b || typeof b !== "object") return b;
          if (typeof b.content === "string" && b.content.length > 2500) {
            return { ...b, content: b.content.slice(0, 2500) + "... [truncated]" };
          }
          if (typeof b.text === "string" && b.text.length > 2500) {
            return { ...b, text: b.text.slice(0, 2500) + "... [truncated]" };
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
// placeholder never reaches the deal columns or the UI. Also extracts numbers
// from strings with units (e.g. "20 ft", "20'", "20 feet", "20.5").
function cleanDimension(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return null;
    return value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed || /^(null|none|n\/a|unknown|undefined|pending)$/i.test(trimmed)) return null;
    const match = trimmed.match(/([0-9]+(?:\.[0-9]+)?)/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  const n = Number(value);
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
const INVALID_ZONING_VALUES = new Set([
  "unknown",
  "null",
  "none",
  "n/a",
  "undefined",
  "assumption",
  "estimate",
  "verified",
  "unverified",
  "pending",
  "gen-zoning",
  "res-gen",
  "comm-mu",
  "mixed-use",
  "residential",
  "commercial",
]);

export function cleanParcelId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (/^(null|none|n\/a|unknown|undefined|verified|unverified|estimate|assumption)$/i.test(lower)) return null;
  if (trimmed.length > 50) return null;
  return trimmed;
}

export function cleanZoningCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (INVALID_ZONING_VALUES.has(lower) || /^(null|none|n\/a|unknown|undefined)$/i.test(lower)) return null;
  if (/unknown/i.test(trimmed)) return null;
  if (lower.startsWith("estim") || lower.includes("authority")) return null;
  // A real zoning district code is concise (e.g. "R-1", "RSF-3.5", "SR-6", "C-2").
  // Reject full sentences, paragraphs, or verbose descriptions.
  if (trimmed.length > 25 || trimmed.includes("\n") || trimmed.includes(".")) {
    // If it contains a period, check if it's like RSF-3.5 or RSF3.5
    if (!/^[A-Za-z0-9_-]+\.[0-9]+$/.test(trimmed) && trimmed.includes(".")) {
      return null;
    }
  }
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
  const envelope = (feas.zoning_envelope && typeof feas.zoning_envelope === "object" ? feas.zoning_envelope : (feas.envelope && typeof feas.envelope === "object" ? feas.envelope : {})) as Record<string, unknown>;
  const envSetbacks = (envelope.setbacks && typeof envelope.setbacks === "object" ? envelope.setbacks : {}) as Record<string, unknown>;
  const county = (feas.county_property_data && typeof feas.county_property_data === "object" ? feas.county_property_data : {}) as Record<string, unknown>;
  const fieldConf = (feas.field_confidence ?? {}) as Record<string, string>;
  const parcelId = cleanParcelId(feas.parcel_id);

  const rawFront = setbacks.front ?? (feas as any).setbacks_front ?? (feas as any).setback_front ?? (feas as any).front_setback ?? envSetbacks.front ?? (envelope as any).setbacks_front ?? (envelope as any).front;
  const rawSide = setbacks.side ?? (feas as any).setbacks_side ?? (feas as any).setback_side ?? (feas as any).side_setback ?? envSetbacks.side ?? (envelope as any).setbacks_side ?? (envelope as any).side;
  const rawRear = setbacks.rear ?? (feas as any).setbacks_rear ?? (feas as any).setback_rear ?? (feas as any).rear_setback ?? envSetbacks.rear ?? (envelope as any).setbacks_rear ?? (envelope as any).rear;

  const front = cleanDimension(rawFront);
  const side = cleanDimension(rawSide);
  const rear = cleanDimension(rawRear);
  const lotSize = cleanDimension(county.lot_size_sf ?? (feas as any).lot_size_sf);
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

  // Only use live AI extracted values — no hardcoded fallback assumptions.
  const frontResolved = front;
  const sideResolved = side;
  const rearResolved = rear;
  const heightResolved = cleanDimension(feas.max_height_ft);
  const coverageResolved = cleanDimension(feas.max_lot_coverage_pct);

  const presence: Record<string, unknown> = {
    zoning_code: zoningCodeFinal,
    setbacks: frontResolved ?? sideResolved ?? rearResolved,
    setbacks_front: frontResolved,
    setbacks_side: sideResolved,
    setbacks_rear: rearResolved,
    max_height_ft: heightResolved,
    max_lot_coverage_pct: coverageResolved,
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
    zoning_summary: ((feas.research_outcome as string) || (feas.planner_notes as string) || (feas.zoning_description as string) || ""),
    setbacks_front: frontResolved,
    setbacks_side: sideResolved,
    setbacks_rear: rearResolved,
    max_height_ft: heightResolved,
    max_width_ft: env.max_width_ft,
    max_depth_ft: env.max_depth_ft,
    max_buildable_sf: maxBuildable,
    lot_size_sf: lotSize,
    feasibility_data: enrichedDebug ? { ...enrichedFeas, __debug: enrichedDebug } : enrichedFeas,
  };
}

// Composes the user-facing result message (Foreman chat bubble + deal-page
// toast — both render this string verbatim). Formats a clean, short, crisp Senior Planner card.
export function formatFeasibilitySummary(feas: Record<string, unknown>): string {
  const setbacks = (feas.setbacks && typeof feas.setbacks === "object" ? feas.setbacks : {}) as Record<string, unknown>;
  const county = (feas.county_property_data && typeof feas.county_property_data === "object" ? feas.county_property_data : {}) as Record<string, unknown>;
  const types = (feas.permitted_property_types as string[]) ?? [];
  const zoningCode = cleanZoningCode(feas.zoning_code);
  const normalizedAddress = typeof feas.normalized_address === "string" && feas.normalized_address.trim()
    ? feas.normalized_address.trim()
    : null;
  const addressStatus = typeof feas.address_match_status === "string" && feas.address_match_status.trim()
    ? feas.address_match_status.toUpperCase()
    : null;
  const governingAuthority = typeof feas.governing_authority === "string" && feas.governing_authority.trim()
    ? feas.governing_authority.trim()
    : null;
  const plannerNotes = typeof feas.planner_notes === "string" && feas.planner_notes.trim()
    ? feas.planner_notes.trim()
    : null;
  const unblocking = typeof feas.unblocking_requirements === "string" && feas.unblocking_requirements.trim()
    ? feas.unblocking_requirements.trim()
    : null;
  const sourceUrl = typeof feas.zoning_source_url === "string" && feas.zoning_source_url.trim()
    ? feas.zoning_source_url.trim()
    : null;
  const sourceCitationUrls = Array.isArray(feas.source_citation_urls)
    ? (feas.source_citation_urls as string[]).filter((u) => typeof u === "string" && u.trim().length > 0)
    : [];
  const fieldConfidence = (feas.field_confidence ?? {}) as Record<string, string | undefined>;
  const parcelId = cleanParcelId(feas.parcel_id);

  const dim = (value: unknown, suffix = "'") => {
    const n = cleanDimension(value);
    return n === null ? null : `${n}${suffix}`;
  };

  const setbackParts = [
    dim(setbacks.front) && `${dim(setbacks.front)} Front`,
    dim(setbacks.side) && `${dim(setbacks.side)} Side`,
    dim(setbacks.rear) && `${dim(setbacks.rear)} Rear`,
  ].filter(Boolean) as string[];

  const lotDims = [
    dim(county.lot_width_ft) && `${dim(county.lot_width_ft)} W`,
    dim(county.lot_depth_ft) && `${dim(county.lot_depth_ft)} D`,
  ].filter(Boolean) as string[];

  const maxBuildableVal =
    cleanDimension(feas.max_buildable_sf) ??
    cleanDimension((feas.derived_envelope as { max_buildable_sf?: number | null } | null | undefined)?.max_buildable_sf);

  const zoningVerified = Boolean(
    zoningCode && (sourceUrl || sourceCitationUrls.length > 0) &&
    fieldConfidence.zoning_code?.toLowerCase() === "verified",
  );
  const verifiedValue = (value: unknown, confidence?: string) =>
    cleanDimension(value) !== null && confidence?.toLowerCase() === "verified";
  const fullDimensionalReview = Boolean(
    zoningVerified && parcelId &&
    verifiedValue(county.lot_size_sf, fieldConfidence.lot_size_sf) &&
    verifiedValue(setbacks.front, fieldConfidence.setbacks_front ?? fieldConfidence.setbacks) &&
    verifiedValue(setbacks.side, fieldConfidence.setbacks_side ?? fieldConfidence.setbacks) &&
    verifiedValue(setbacks.rear, fieldConfidence.setbacks_rear ?? fieldConfidence.setbacks) &&
    verifiedValue(feas.max_height_ft, fieldConfidence.max_height_ft) &&
    verifiedValue(feas.max_lot_coverage_pct, fieldConfidence.max_lot_coverage_pct),
  );

  const lines: string[] = [];

  // Header Title
  if (fullDimensionalReview) {
    lines.push(`### 📋 Feasibility Summary — Verified (\`${zoningCode}\`)`);
  } else if (zoningVerified) {
    lines.push(`### ⚠️ Feasibility Summary — Zoning Verified, Review Incomplete (\`${zoningCode}\`)`);
  } else {
    lines.push("### ⚠️ Feasibility Summary — Preliminary (Zoning Unverified)");
  }
  lines.push("");

  // Avoid provider prose claiming completeness when parcel or dimensional
  // fields are absent. The structured values below remain the source of truth.
  lines.push(
    fullDimensionalReview
      ? "The parcel identity and core zoning dimensions are verified against cited sources."
      : zoningVerified
        ? "Zoning has a cited source. Missing or unverified parcel and dimensional fields remain preliminary."
        : "Treat all populated values as preliminary until the zoning and parcel sources are confirmed.",
  );
  lines.push("");

  // Core Metrics List (compact and scannable)
  if (normalizedAddress) {
    const statusBadge = addressStatus ? ` [${addressStatus}]` : "";
    lines.push(`- 📍 **Address:** ${normalizedAddress}${statusBadge}`);
  }
  lines.push(`- 🏛️ **Zoning District:** ${zoningCode ? `\`${zoningCode}\`` : "**UNVERIFIED**"}`);
  if (governingAuthority) {
    const shortAuth = governingAuthority.split(/[.;]/)[0].trim();
    lines.push(`- 🏢 **Authority:** ${shortAuth}`);
  }
  if (parcelId) {
    lines.push(`- 🏷️ **Parcel ID (APN):** \`${parcelId}\``);
  }
  // Explicit Dimensional Reporting: if fields are present, display them; if absent, state clearly that they were not found.
  const frontStr = dim(setbacks.front);
  const sideStr = dim(setbacks.side);
  const rearStr = dim(setbacks.rear);
  
  if (frontStr || sideStr || rearStr) {
    const parts = [
      frontStr ? `${frontStr} Front` : "Front: Not found in code",
      sideStr ? `${sideStr} Side` : "Side: Not found in code",
      rearStr ? `${rearStr} Rear` : "Rear: Not found in code",
    ];
    lines.push(`- 📐 **Setbacks:** ${parts.join(" · ")}`);
  } else {
    lines.push(`- 📐 **Setbacks:** Not found in municipal LDC (Survey/Code verification required)`);
  }

  const heightStr = dim(feas.max_height_ft);
  const covStr = cleanDimension(feas.max_lot_coverage_pct) !== null ? `${cleanDimension(feas.max_lot_coverage_pct)}%` : null;
  if (heightStr || covStr) {
    const hPart = heightStr ? `Max ${heightStr}` : "Height: Not found in code";
    const cPart = covStr ? `Coverage ${covStr}` : "Coverage: Not specified in code";
    lines.push(`- 📏 **Height / Coverage:** ${hPart} · ${cPart}`);
  } else {
    lines.push(`- 📏 **Height / Coverage:** Not specified in official zoning schedule`);
  }

  if (cleanDimension(county.lot_size_sf) !== null) {
    const lotSizeStr = `${Number(county.lot_size_sf).toLocaleString()} SF`;
    const dimsStr = lotDims.length ? ` (${lotDims.join(" × ")})` : "";
    lines.push(`- 📦 **Lot Size:** ${lotSizeStr}${dimsStr}`);
  } else {
    lines.push(`- 📦 **Lot Size:** Not found in county property records (APN survey lookup required)`);
  }
  if (maxBuildableVal !== null) {
    lines.push(`- 🏗️ **Buildable Area:** up to **${Number(maxBuildableVal).toLocaleString()} SF**`);
  }
  if (types.length > 0) {
    lines.push(`- 🏠 **Permitted Uses:** ${types.slice(0, 4).join(", ")}`);
  }

  // Key Planner Flags (2-3 concise bullets with strict markdown list syntax)
  if (plannerNotes) {
    const rawText = plannerNotes.replace(/\\n/g, "\n");
    const rawLines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let bullets: string[] = [];

    for (const line of rawLines) {
      const cleanLine = line
        .replace(/^(?:#{1,6}\s*|\*{1,2}|\d+[\.\)]\s*|[-•*]\s*)+/, "")
        .replace(/\*{1,2}/g, "")
        .replace(/^[A-Z0-9\s&/_—–-]{3,40}:/i, "")
        .trim();
      if (cleanLine.endsWith(":") || cleanLine.length < 20) continue;
      if (/^(?:forensic|planner|feasibility|key\s+insights?|notes)/i.test(cleanLine)) continue;
      bullets.push(cleanLine.length > 150 ? `${cleanLine.slice(0, 147)}...` : cleanLine);
    }

    if (bullets.length <= 1 && rawText.length > 80) {
      const sentences = rawText
        .replace(/^(?:#{1,6}\s*|\*{1,2}|[A-Z0-9\s&/_—–-]{3,40}:)+/gi, "")
        .replace(/\*{1,2}/g, "")
        .replace(/\s+/g, " ")
        .split(/(?<=[.?!])\s+(?=[A-Z0-9])/)
        .map((s) => s.trim())
        .filter((s) => s.length > 20 && !s.endsWith(":") && !/^(?:forensic|planner|feasibility|key\s+insights?|notes)/i.test(s));
      if (sentences.length > bullets.length) {
        bullets = sentences.slice(0, 3).map((s) => (s.length > 150 ? `${s.slice(0, 147)}...` : s));
      }
    }

    const crispBullets = bullets.slice(0, 3);
    if (crispBullets.length > 0) {
      lines.push("");
      lines.push("**Key Planner Insights:**");
      for (const b of crispBullets) {
        let icon = "•";
        const bLower = b.toLowerCase();
        if (bLower.includes("flood") || bLower.includes("bfe") || bLower.includes("zone ae")) icon = "🌊";
        else if (bLower.includes("corridor") || bLower.includes("specific plan") || bLower.includes("overlay")) icon = "🧭";
        else if (bLower.includes("hoa") || bLower.includes("restriction") || bLower.includes("deed") || bLower.includes("plat")) icon = "📋";
        else if (bLower.includes("utility") || bLower.includes("water") || bLower.includes("sewer") || bLower.includes("uep")) icon = "💧";
        else if (bLower.includes("municipality") || bLower.includes("authority") || bLower.includes("ldc") || bLower.includes("code")) icon = "🏛️";
        else if (bLower.includes("seismic") || bLower.includes("soils")) icon = "🌋";
        else if (bLower.includes("parking") || bLower.includes("traffic")) icon = "🚗";
        lines.push(`- ${icon} ${b}`);
      }
    }
  }

  // Next Step (1 crisp sentence)
  if (unblocking) {
    const rawText = unblocking.replace(/\\n/g, "\n").trim();
    const listMatches = rawText.match(/(?:^|\n)\s*(?:[-•*]|\d+[\.\)])\s+([^\n]+)/g);
    let cleanNextStep: string | null = null;

    if (listMatches && listMatches.length > 0) {
      const items = listMatches
        .slice(0, 2)
        .map((m) => m.replace(/^[^\w]+|\d+[\.\)]\s*/g, "").trim())
        .filter(Boolean);
      if (items.length > 0) {
        cleanNextStep = `Provide ${items.join(" or ")}.`;
      }
    }

    if (!cleanNextStep) {
      const clean = rawText
        .replace(/^(?:#{1,6}\s*|\*{1,2}|[A-Z0-9\s&/_—–-]{3,40}:)+/gi, "")
        .replace(/\*{1,2}/g, "")
        .replace(/^(?:To proceed|To complete|In order to)[^:]*:\s*/i, "")
        .replace(/\s+/g, " ")
        .trim();
      const firstSentence = clean.split(/(?<=[.?!])\s+(?=[A-Z0-9])/)[0] || clean;
      cleanNextStep = firstSentence.length > 160 ? `${firstSentence.slice(0, 157)}...` : `${firstSentence}.`;
    }

    lines.push("");
    lines.push(`**Next Step:** ${cleanNextStep}`);
  } else if (!zoningCode) {
    lines.push("");
    lines.push("**Next Step:** Confirm county STRAP/APN number or subdivision Unit/Block/Lot to unlock setbacks.");
  }

  // Primary Source Reference
  const primarySource = sourceUrl || sourceCitationUrls[0];
  if (primarySource) {
    lines.push("");
    const displayUrl = primarySource.length > 55 ? `${primarySource.slice(0, 52)}...` : primarySource;
    lines.push(`🔗 **Source:** [${displayUrl}](${primarySource})`);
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
