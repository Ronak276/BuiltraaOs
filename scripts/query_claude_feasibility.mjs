import fs from "fs";

// Load environment variables
const envFile = fs.readFileSync(".env", "utf8");
let apiKey = "";
for (const line of envFile.split(/\r?\n/)) {
  if (line.startsWith("ANTHROPIC_API_KEY=")) {
    apiKey = line.slice("ANTHROPIC_API_KEY=".length).trim();
    if ((apiKey.startsWith('"') && apiKey.endsWith('"')) || (apiKey.startsWith("'") && apiKey.endsWith("'"))) {
      apiKey = apiKey.slice(1, -1).trim();
    }
  }
}

if (!apiKey) {
  console.error("❌ Missing ANTHROPIC_API_KEY in .env");
  process.exit(1);
}

const address = process.argv.slice(2).join(" ") || "1216 SW 47th Ter, Cape Coral, FL 33914";

console.log("\n==================================================================");
console.log("🚀 QUERYING EXTERNAL CLAUDE API (claude-sonnet-4-5)");
console.log(`📍 Property Address: "${address}"`);
console.log("==================================================================\n");

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const MODEL = "claude-sonnet-4-5";
const ANTHROPIC_VERSION = "2023-06-01";

const WEB_SEARCH_TOOL = {
  type: "web_search_20250305",
  name: "web_search",
  max_uses: 3,
};

const WEB_FETCH_TOOL = {
  type: "web_fetch_20250910",
  name: "web_fetch",
  max_uses: 3,
  max_content_tokens: 8000,
};

const INITIAL_FEASIBILITY_TOOL = {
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
      },
      research_outcome: {
        type: "string",
        description: "Upfront executive outcome: parcel verification result, block numbering continuity checks (e.g. street gaps), and address resolution findings.",
      },
      governing_authority: {
        type: "string",
        description: "City and County jurisdiction, municipal incorporation status, and planning/entitlement authority vs assessment authority.",
      },
      zoning_code: {
        type: ["string", "null"],
        description: "Exact zoning district label copied verbatim from a fetched page. Emit JSON null when unverified.",
      },
      parcel_id: {
        type: ["string", "null"],
        description: "Parcel identifier (APN / account / strap number) or expected format if unverified. null if not found.",
      },
      legal_description: { type: ["string", "null"] },
      future_land_use: { type: ["string", "null"] },
      lot_flags: {
        type: ["object", "null"],
        properties: {
          corner_lot: { type: ["boolean", "null"] },
          waterfront: { type: ["boolean", "null"] },
        },
      },
      field_confidence: { type: "object" },
      permitted_property_types: {
        type: "array",
        items: { type: "string" },
      },
      setbacks: {
        type: ["object", "null"],
        properties: {
          front: { type: ["number", "null"] },
          side: { type: ["number", "null"] },
          rear: { type: ["number", "null"] },
        },
      },
      max_height_ft: { type: ["number", "null"] },
      max_lot_coverage_pct: { type: ["number", "null"] },
      max_buildable_sf: { type: ["number", "null"] },
      zoning_description: { type: "string" },
      planner_notes: {
        type: "string",
        description: "In-depth planner analysis: corridor dynamics (residential vs commercial edge), rezoning history, non-zoning constraints (FEMA flood zones, coastal/canal setback overlays, utility assessments), and blocking root cause.",
      },
      unblocking_requirements: {
        type: "string",
        description: "Specific requirements to verify or complete feasibility (e.g. STRAP number, legal description Cape Coral Unit/Block/Lot).",
      },
      zoning_source_url: { type: ["string", "null"] },
      source_citation_urls: {
        type: "array",
        items: { type: "string" },
      },
      zoning_confidence: { type: "string", enum: ["high", "medium", "low"] },
      county_property_data: {
        type: ["object", "null"],
        properties: {
          lot_size_sf: { type: ["number", "null"] },
          lot_width_ft: { type: ["number", "null"] },
          lot_depth_ft: { type: ["number", "null"] },
          source_url: { type: ["string", "null"] },
        },
      },
    },
    required: ["normalized_address", "zoning_description", "zoning_confidence"],
  },
};

const SYSTEM_PROMPT = `You are a Principal Land-Use Planner, Entitlement Director, and Forensic Zoning Analyst with 20+ years of municipal planning experience across Florida (Cape Coral, Lee, Charlotte, Collier, Miami-Dade), California (LA County, Pasadena, Altadena), and Pacific NW markets. You know how to navigate county property-appraiser systems, city GIS layers, and municipal land-development codes (LDCs).

Ground every zoning number in an actual fetched source — never answer zoning specifics from memory.

CORE MANDATE & RESEARCH SEQUENCE:
1. ADDRESS RESOLUTION & BLOCK CONTINUITY FORENSICS:
   - Check whether the parcel record exists on the official county tax roll or GIS layer.
   - If an address does not return a direct match, investigate the block-face numbering index (e.g. search street directory or public parcel mirrors for adjacent numbers).
   - If the block numbering has a gap or discontinuity (e.g. numbers run 1152..1158 and jump directly to 1303..1315 with no 12xx addresses), investigate and document WHY in 'research_outcome' (e.g. block interrupted by an arterial commercial corridor, parkway, waterway, or unplatted tract).
   - Strictly adhere to GROUNDING: If a parcel cannot be confirmed to exist, do NOT hallucinate or assume a district code (emit zoning_code: null). Instead, document the block gap in 'research_outcome', identify the governing municipal code and relevant dimensional standard sections, and explain what is needed in 'planner_notes' and 'unblocking_requirements'.

2. IDENTIFY GOVERNING AUTHORITY:
   - Clarify whether the property is within an incorporated municipality or unincorporated county.
   - Distinguish the planning/entitlement authority (e.g. City of Cape Coral Planning Division / Development Services) from the tax assessment authority (e.g. Lee County Property Appraiser).

3. COUNTY/CITY GIS & APPRAISER SEARCH:
   - Recover from ASP.NET form-blocked portals using public parcel mirrors or ArcGIS REST query endpoints.

4. CODE TEXT & DIMENSIONAL STANDARDS:
   - Identify governing Land Development Code (LDC) sections (e.g. Cape Coral LDC Article 4 / Section 4.1.3 dimensional standards, Section 4.1.4 platted waterway setbacks).

5. PLANNER NOTES & CORRIDOR DYNAMICS:
   - In 'planner_notes', provide deep contextual analysis: corridor transition character, surrounding rezoning activity, non-zoning constraints (FEMA flood zones, BFE, canal setback overlays, municipal utility assessments), and blocking root cause.

6. STRICT FIELD VALUES:
   - Emit valid zoning district code or JSON null. Never output confidence words as zoning_code.

Budgets: you have up to 5 searches and 5 fetches for the whole pass. Call emit_initial_feasibility with the structured result.`;

function formatReport(feas) {
  const setbacks = feas.setbacks || {};
  const county = feas.county_property_data || {};
  const types = feas.permitted_property_types || [];
  const zoningCode = feas.zoning_code && feas.zoning_code !== "null" ? feas.zoning_code : null;
  const normalizedAddress = feas.normalized_address;
  const addressStatus = feas.address_match_status ? feas.address_match_status.toUpperCase() : null;
  const researchOutcome = feas.research_outcome;
  const governingAuthority = feas.governing_authority;
  const description = feas.zoning_description;
  const plannerNotes = feas.planner_notes;
  const unblocking = feas.unblocking_requirements;
  const sourceUrl = feas.zoning_source_url;
  const sourceCitationUrls = Array.isArray(feas.source_citation_urls) ? feas.source_citation_urls : [];
  const parcelId = feas.parcel_id && feas.parcel_id !== "null" ? feas.parcel_id : null;

  const dim = (v, s = "'") => (v != null && !isNaN(v) ? `${v}${s}` : null);
  const setbackParts = [
    dim(setbacks.front) && `${dim(setbacks.front)} Front`,
    dim(setbacks.side) && `${dim(setbacks.side)} Side`,
    dim(setbacks.rear) && `${dim(setbacks.rear)} Rear`,
  ].filter(Boolean);

  const lines = [];
  if (zoningCode) {
    lines.push(`### 📋 Feasibility Summary — Verified (\`${zoningCode}\`)`);
  } else {
    lines.push("### ⚠️ Feasibility Summary — Preliminary (Zoning Unverified)");
  }
  lines.push("");

  const rawOutcome = researchOutcome || (!zoningCode ? description : null);
  if (rawOutcome) {
    const cleanOutcome = rawOutcome
      .replace(/^([A-Z\s/_-]{4,35}:\s*)+/g, "")
      .replace(/\s+/g, " ")
      .trim();
    const sentences = cleanOutcome
      .replace(/([.?!])\s+(?=[A-Z0-9])/g, "$1\n")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const shortSummary = sentences.slice(0, 2).join(" ");
    if (shortSummary) {
      lines.push(shortSummary);
      lines.push("");
    }
  }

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
  if (setbackParts.length > 0) {
    lines.push(`- 📐 **Setbacks:** ${setbackParts.join(" · ")}`);
  }
  const heightStr = dim(feas.max_height_ft);
  const covStr = feas.max_lot_coverage_pct != null ? `${feas.max_lot_coverage_pct}%` : null;
  if (heightStr || covStr) {
    const parts = [heightStr && `Max ${heightStr}`, covStr && `Coverage ${covStr}`].filter(Boolean);
    lines.push(`- 📏 **Height / Coverage:** ${parts.join(" · ")}`);
  }
  if (county.lot_size_sf) {
    lines.push(`- 📦 **Lot Size:** **${Number(county.lot_size_sf).toLocaleString()} SF**`);
  }
  if (types.length > 0) {
    lines.push(`- 🏠 **Permitted Uses:** ${types.slice(0, 4).join(", ")}`);
  }

  if (plannerNotes) {
    const rawText = plannerNotes.replace(/\\n/g, "\n");
    const rawLines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let bullets = [];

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

  if (unblocking) {
    const rawText = unblocking.replace(/\\n/g, "\n").trim();
    const listMatches = rawText.match(/(?:^|\n)\s*(?:[-•*]|\d+[\.\)])\s+([^\n]+)/g);
    let cleanNextStep = null;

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

  const primarySource = sourceUrl || sourceCitationUrls[0];
  if (primarySource) {
    lines.push("");
    const displayUrl = primarySource.length > 55 ? `${primarySource.slice(0, 52)}...` : primarySource;
    lines.push(`🔗 **Source:** [${displayUrl}](${primarySource})`);
  }

  return lines.join("\n");
}

async function run() {
  const startTime = Date.now();
  console.log("📡 Connecting to Anthropic Messages API...");

  const reqBody = {
    model: MODEL,
    max_tokens: 4096,
    system: SYSTEM_PROMPT,
    tools: [WEB_SEARCH_TOOL, WEB_FETCH_TOOL, INITIAL_FEASIBILITY_TOOL],
    tool_choice: { type: "auto" },
    messages: [
      {
        role: "user",
        content: `Subject parcel: ${address}\n\nPerform full Principal Land-Use Planner & Forensic Zoning research on this subject. Investigate parcel existence, address continuity, governing authority, zoning district, dimensional standards, and corridor dynamics. Then call emit_initial_feasibility with your structured profile.`,
      },
    ],
  };

  let messages = reqBody.messages;
  let continuations = 0;
  let response = null;

  while (continuations <= 3) {
    const res = await fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify({ ...reqBody, messages }),
    });

    if (!res.ok) {
      console.error(`❌ HTTP ${res.status}:`, await res.text());
      return;
    }

    response = await res.json();
    if (response.stop_reason !== "pause_turn") break;

    continuations++;
    console.log(`⏳ Claude executing research turn ${continuations} (web search / fetch)...`);

    const content = Array.isArray(response.content)
      ? response.content.map((b) => {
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
  }

  const elapsed = Math.round((Date.now() - startTime) / 1000);
  console.log(`\n✨ Research Complete in ${elapsed}s!\n`);

  let emitted = null;
  for (const block of response.content || []) {
    if (block.type === "tool_use" && block.name === "emit_initial_feasibility") {
      emitted = block.input;
      break;
    }
  }

  if (!emitted) {
    console.log("ℹ️ Auto emit tool not triggered directly. Running forced extraction pass from Claude's findings...");
    const textBlocks = (response.content || []).filter((b) => b.type === "text" && b.text);
    const forcedReq = {
      model: MODEL,
      max_tokens: 4096,
      system: SYSTEM_PROMPT,
      tools: [INITIAL_FEASIBILITY_TOOL],
      tool_choice: { type: "tool", name: "emit_initial_feasibility" },
      messages: [
        { role: "user", content: `Subject parcel: ${address}` },
        { role: "assistant", content: textBlocks },
        {
          role: "user",
          content:
            "Call emit_initial_feasibility now using ONLY the findings you established above. Include research_outcome, governing_authority, planner_notes, and unblocking_requirements.",
        },
      ],
    };
    const forcedRes = await fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify(forcedReq),
    });
    if (forcedRes.ok) {
      const forcedData = await forcedRes.json();
      const forcedBlock = forcedData.content?.find((b) => b.type === "tool_use" && b.name === "emit_initial_feasibility");
      if (forcedBlock?.input) emitted = forcedBlock.input;
    }
  }

  if (!emitted) {
    console.log("❌ Could not produce structured emit. Displaying raw text:");
    for (const b of response.content || []) {
      if (b.type === "text") console.log(b.text);
    }
    return;
  }

  console.log("==================================================================");
  console.log("🎯 EXECUTIVE SENIOR PLANNER FEASIBILITY DOSSIER:");
  console.log("==================================================================\n");
  console.log(formatReport(emitted));
  console.log("\n==================================================================");
}

run();
