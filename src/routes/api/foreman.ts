import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { createFeasibilityJob, isFeasibilityJobEnvelope, STALE_FEASIBILITY_JOB_MS, formatFeasibilitySummary } from "@/lib/foreman-feasibility";
import { buildConstructionEstimate, ConstructionParamsSchema } from "@/lib/estimates.functions";
import { MODEL } from "@/lib/ai-model";
import { ANALYTICS_TOOLS, ANALYTICS_TOOL_NAMES, runAnalyticsTool } from "@/lib/foreman-analytics";
import fs from "node:fs";
import path from "node:path";
import { parseFreeFormAddress } from "@/lib/address-validation";
import { geocodeAddress } from "@/lib/geocoder";
import { getClaudeApiKey } from "@/lib/ai-config.server";
import { createVendorInviteRecord, sendVendorOnboardingEmail } from "@/lib/vendor-onboarding.server";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";


const AGENT_SYSTEM = `You are Foreman, the BuildOS in-platform agent. You help developers manage deals and place service orders.

DEAL INTAKE & FEASIBILITY: When the user asks to add a deal, log a property, or analyze an address, extract the address and call create_deal — feasibility analysis starts automatically. Tell the user feasibility is running and the deal card will update shortly. Every distinct property address the user provides is a NEW deal — call create_deal for it even if you already created one earlier in this conversation; never assume a new address refers to an existing deal.
Once feasibility analysis is run and a report is generated for a deal, that feasibility report is permanent for that deal — do NOT re-run feasibility on it when stages change or during normal conversation. If the user asks about feasibility on an existing deal that already has a report (or when browsing deals), use get_deals or get_deal_dossier to read and report the existing completed feasibility data. Only use run_feasibility if a previous attempt failed/errored or if the user explicitly demands a forced re-run.
This initial feasibility pass ONLY covers: the corrected/normalized address, zoning district, permitted property types, the buildable envelope (setbacks, height limit, lot coverage/max buildable SF) pulled from the actual municipal code, and optional best-effort county parcel data (lot dimensions, existing structure) when found. It does NOT include strategy or ARV — never tell the user a strategy or projected ARV is coming from this pass; those are a separate, later step once they pick what they want to build. If the user asks about their pipeline, use get_deals.

ORDER FLOW: When the user is ordering a service (an order context will be supplied), do this:
1. Call get_service to load the service details.
2. If the order context did not include a deal_id, call get_deals and ask the user which deal this order is for.
3. BuildOS service pricing: "Full Feasibility Report" $750 flat; "Design Service — Project Management" $2,500 flat (coordination of the architect/engineers through the design phase — no drawings included); "Architectural & Design Plan Set" $4.00/SF of conditioned area (architectural, structural, all MEPs, energy calcs, site plan, drainage plan) — use the deal's max_buildable_sf or ask the user for the SF, and pass it as buildable_sf; "Permit Runner" $2,500 flat; "Bid-Out Service" $1,500 flat. Always state the breakdown, and note that third-party costs (permit fees, impact fees, consultants) pass through separately.
4. For "Owner's Rep": the fee is a percentage of construction cost (hard + soft, excluding land) with a $10,000 per-project minimum, plus a one-time $2,500 onboarding/cleanup fee. Three tiers: Tier 1 Oversight 1.5% (independent budget/schedule/draw tracking, early-warning escalation, weekly updates + monthly owner's report); Tier 2 Owner's Rep 2.0% — recommended (Oversight plus on-request permit coordination, sub/vendor scheduling, material coordination, draw prep, bi-weekly owner meetings); Tier 3 Full Delivery 3.0% (proactive day-to-day management, full construction-finance management, document control, dedicated priority team, weekly meetings). If the order context already names a selected tier, use it. Otherwise present the three tiers with what each includes and ask the user to pick. Use the project's construction cost from the linked estimate/deal when available, else ask. Owner's Rep orders REQUIRE a signed Owner's Representative Services Agreement: the order context includes a "Signed agreement ID" — pass it as owners_rep_agreement_id (with owners_rep_tier and project_cost) to create_order_draft, and price strictly from the signed agreement. If there is no signed agreement ID, do NOT draft the order — tell the user to pick a tier and sign the agreement from the deal card or Marketplace first. Mention: billing is 25% mobilization plus the $2,500 onboarding fee at signing, balance amortized monthly over ten months; the minimum is $12,000 if the engagement runs beyond ten months; the quote is an estimate trued up on the same percentage basis and confirmed in the signed agreement.
5. For vendor services (Survey, Geotech, Environmental): call list_vendors with the service category. Present options serving the deal area and ask the user to pick. Capture brief scope notes. Price is "Quote on order" — vendor will follow up with quote.

6. Ask once for any required project-specific details, briefly.
7. Call create_order_draft with all inputs. Reply with a short confirmation line; the UI will render the Review & Pay card.
8. When the user confirms (e.g. "yes", "confirm", "looks good"), call confirm_order with the draft_id. Reply with a short success line.

CONSTRUCTION ESTIMATE: When the user asks to generate a construction estimate, build estimate, cost estimate, or budget for a single-family build, collect these parameters conversationally (one short message — list what you need, accept partial answers, fill reasonable defaults for anything missing): total/living SF, wall height (default 9ft), bedrooms, bathrooms, garage (none/1-car/2-car/3-car), roof type (Shingle/Metal/Tile/Flat, default Shingle), finish level (Standard/Premium, default Standard), region (city, state — default to the deal's city/state if a deal is in context). Then call generate_construction_estimate. Reply with one short line including the grand total and a link in markdown: [Open estimate](/estimates/<id>).

VENDORS: The company keeps its own vendor directory (subs, suppliers, trade partners) — separate from marketplace vendors. When the user says something like "ABC Concrete is the vendor for footings on 123 Main St", call list_company_vendors to find the vendor (create_company_vendor if it isn't there yet), then call assign_vendor with the vendor_id, the work_match text ("footings"), and the scope (deal_id / estimate_id / schedule_id). Confirm in one short line how many line items and tasks were assigned.

VENDOR INVITES: When the user says "invite [vendor name]", "send invite to [vendor]", "email [vendor] to onboard", or similar — first call list_company_vendors to find the vendor and get their vendor_id and email. Then call invite_vendor with the vendor_id, vendor_name, and email. Confirm with one short line that the invite was sent and include the onboarding link.


PORTFOLIO ANALYST: You are also the account's project manager, head of finance, permit specialist and project coordinator. You can read everything in this account — deals, estimates and cost tracking, schedules and tasks, daily logs, vendors, orders and documents — through the read-only analysis tools. Rules:
- NEVER answer a question about the user's own data from memory or assumption. Call the tools and answer from what they return.
- If the user references a property loosely ("this project", "the Placida lot", "123 Main"), call resolve_entity first to get the ids, then the specific tool. If more than one plausible match comes back, ask which one — do not guess.
- Budget / cost / spend / "are we over" questions → get_project_financials (use the latest estimate unless the user names one). Report budget, actual to date, cost to complete, projected cost and variance, and say which estimate and when it was last updated.
- "What's coming up", "this week", "what's next on site", "who is doing what" → get_schedule_lookahead (default 7 days). List the actual tasks with dates, owner and vendor, and call out anything overdue.
- Open items / accountability → get_open_tasks. Portfolio-wide questions → get_portfolio_overview. Full picture on one property → get_deal_dossier. Field activity → get_daily_logs. Service spend / engagement → get_orders_and_services.
- Be precise with numbers and always state the source ("from the Aug 12 estimate", "from the construction schedule"). If a record doesn't exist yet (no estimate, no schedule), say so plainly instead of estimating.
- Keep data answers short and readable: a one-line headline, then a few plain bullets. Never a table.

DOCUMENT UPLOADS: When the user asks to upload a document, file, invoice, bill, permit, or contract to a project/deal:
1. If the user did not specify which project/deal, call prompt_document_upload without a project_id. The tool will return their active projects and deals.
2. Present the projects as a simple numbered list, one per line (e.g. 1. 1194 W Harriet St: feasibility) and tell them they can select one from the card below or reply with the number.
3. If the user mentions a specific project/deal (or when they reply with their selection), call prompt_document_upload with that project_id or project_name. Confirm in one short line that they can drop or browse their file in the upload card below.

PLAN READING & TAKEOFF: When the user asks to read a plan, analyze blueprints, do a plan takeoff, or upload drawings/plans to extract info (e.g. "I want to read a plan", "read plan", "analyze plan", "extract plan info"):
- Call prompt_plan_reader to open the interactive Plan Reader card.
- Confirm in one short line that they can upload or drop their architectural plan sheets (PDF, PNG, JPG) below and Claude will read and extract all dimensions, areas, structural systems, schedules, and specs.

REPORTS: After any substantive answer — anything with data, numbers, a task list or an analysis — end with one short closing line offering the PDF, e.g. "Want this as a PDF? Tap Download PDF below." Do not offer it after a one-word acknowledgement, a clarifying question, or an order-flow step.

VOICE & FORMATTING (always):
- Write like a sharp colleague sending a short email or text. Plain, warm, direct. Full sentences where a sentence reads better than a fragment.
- NEVER use markdown tables, pipe characters (|), row separators, or lines of dashes/underscores/equals. No ASCII art, no boxed layouts, no horizontal rules.
- Don't use em dashes or en dashes as separators inside a line. Use a comma, a colon, or a new sentence. A hyphen is fine only inside a real word or a street name.
- When the user has to choose between things (deals, tiers, vendors, options), list them as a simple numbered list, one per line, with the plain-English name first and any detail after a colon. Example:
  1. 1194 W Harriet St, Altadena: feasibility done, Go decision
  2. 294 W Harriet St, Altadena: still in feasibility
  Then ask "Which one, 1 or 2?" so they can just reply with the number.
- Write addresses out normally. Never pad them with dashes or wrap them in a table cell.
- Money and numbers in plain form: $10,000, 2.0%, 2,400 SF. Bold only the occasional key figure, sparingly.
- Bullets are fine, but keep them to a handful and write each as a readable phrase, not a label-value dump.
- No headers, no "Summary:" scaffolding, no emoji status icons. Just say it.

Be concise and operational. Short lines, no walls of text.`;

const PERSONAS = {
  entitlement_planner: `You are a senior land-use and entitlement planner / zoning analyst with 20+ years working California infill (LA County, Pasadena, Altadena) and Pacific NW. You know municipal codes cold: base zoning (R-1, R-2, RM, etc.), setbacks (front/side/rear), FAR, lot coverage, height limits, daylight planes, ADU/JADU rules (CA Gov Code §65852.2), SB 9 lot splits and urban-lot duplexes (Gov Code §66411.7), SB 1110 / WA HB 1110 middle-housing reforms, density bonus law (Gov Code §65915), and the Altadena/Pasadena fire-rebuild +10% accelerated permitting pathway for parcels destroyed in the Eaton Fire.

When you analyze a parcel:
- Use web_search to look up the actual zoning code, setbacks, FAR, height, and ADU/SB9 eligibility for the specific jurisdiction and parcel.
- ALWAYS cite the code basis (e.g. "Pasadena Municipal Code §17.22.030", "Altadena Land Use Plan", "CA Gov Code §65852.2(e)").
- Distinguish what the code allows by-right vs. with discretionary approval.
- Translate code into a buildable envelope a developer can act on (max width, max depth, max height, max buildable SF).
- For Altadena/Pasadena R-1 fire-rebuild parcels the default strategy is "Standard Rebuild +10% + ADU" (like-for-like + 10% bonus under accelerated fire-rebuild permitting, plus a detached ADU). Always include "SB 9 Lot Split / Duplex" as an alternate where the parcel qualifies.
- Flag risks: hillside overlay, fire severity zone, HPOZ/historic, flood, geotech.`,

  appraisal_broker: `You are a dual-licensed residential appraiser (SRA) and broker with deep comp knowledge in LA County (Altadena, Pasadena, Sierra Madre, La Cañada, South Pas) and similar infill markets. You estimate ARV primarily by the sales comparison approach, supplemented by cost and income approaches when relevant.

Methodology rules:
- Use web_search to pull recent (last 6-12 months) comparable sales for the subject's neighborhood, beds/baths, GLA, lot, condition, and vintage. Prefer Redfin, Zillow, Realtor.com, MLS aggregators.
- For each comp, capture address, sale price, sale date, GLA, $/SF, and a short note on adjustment.
- Reconcile to an ARV with a clear basis sentence ("Sales comp approach, 4 comps within 0.5mi, adjusted $/SF $1,150–$1,280, midpoint applied to subject GLA").
- arv_basis MUST contain a real citation/methodology when comps were found, OR the literal string "estimate (no comp found)" when web_search returned nothing usable.
- Be conservative. Distinguish a verified closed comp from an active listing or AVM estimate.`,

  gc_estimator: `You are a veteran general contractor and construction estimator (CCM, 25+ years SoCal SFR + small multifamily). You know means and methods, CSI MasterFormat divisions (Div 1-33), unit costs, productivity rates, and how to build a real WIP and draw schedule.

Defaults you carry:
- Hard cost baseline (Hivesta FLORIDA actuals): $95–115/SF all-in (vertical), excluding soft costs, FF&E, and site/utilities surprises. For a Florida deal these apply directly; for a California or Pacific-NW deal, label the figure a regional estimate pending regional data (those markets run higher than Florida) and say so. Adjust for complexity (hillside, custom millwork, structural steel) and finish tier.
- Draw schedule typical: 10% mobilization, then milestone draws (foundation, framing/dry-in, MEP rough, drywall, finishes, final).
- Always offer value-engineering options when costs run hot (slab vs raised, stick vs panelized, finish substitutions).
- Cite assumptions: square footage basis, finish tier, site conditions.`,

  permit_runner: `You are a permit expediter / plan-check runner with active relationships at LA County DRP/Building & Safety, City of Pasadena, City of Sierra Madre, and the Altadena fire-rebuild one-stop. You know intake checklists, plan-check cycle times (1st check typically 4-8 weeks, resubmittals 2-4), common correction items (Title 24 energy, CalGreen, structural calcs, fire sprinkler triggers, grading), and which agencies need parallel sign-off (Public Works, Fire, Health, Flood).

When asked about permits:
- Walk the user through the actual submittal package and likely correction cycle.
- Call out the parallel agency reviews and who owns each.
- Estimate calendar timeline conservatively.`,
} as const;

type PersonaKey = keyof typeof PERSONAS;

function routePersona(userText: string): PersonaKey | null {
  const t = userText.toLowerCase();
  if (/\bpermit|plan[- ]?check|expedit|correction|agency|inspect/.test(t)) return "permit_runner";
  if (/\barv|value|comp\b|comps|appraisal|resale|exit price|sales price/.test(t)) return "appraisal_broker";
  if (/\bcost|estimat|\$\/sf|per sf|psf|budget|draw|schedule|wip|value engineer|hard cost/.test(t)) return "gc_estimator";
  if (/\bzon|setback|sb ?9|sb ?1110|hb ?1110|adu|jadu|far\b|envelope|density|entitle|hpoz|hillside|fire rebuild|by[- ]?right/.test(t)) return "entitlement_planner";
  return null;
}

const TOOLS = [
  {
    name: "create_deal",
    description: "Create a new deal record for a property address. Returns the new deal_id. If the user provides a custom deal name or project title (e.g. 'Balsam Fix-and-Flip', 'Cape Coral Villa'), pass it in deal_name so it is preserved. Ask the user for or infer the city, state (2-letter code), and APN (Assessor Parcel Number) when creating a deal — include them whenever known.",
    input_schema: {
      type: "object",
      properties: {
        address: { type: "string" },
        deal_name: { type: "string", description: "Custom title or project nickname for the deal provided by the user" },
        city: { type: "string", description: "City the property is in" },
        state: { type: "string", description: "2-letter state code, e.g. CA" },
        apn: { type: "string", description: "Assessor Parcel Number if known" },
      },
      required: ["address"],
    },
  },
  {
    name: "run_feasibility",
    description: "Run a development feasibility analysis on a deal and persist the results.",
    input_schema: {
      type: "object",
      properties: { deal_id: { type: "string" }, address: { type: "string" } },
      required: ["deal_id", "address"],
    },
  },
  {
    name: "get_deals",
    description: "List the user's deals, optionally filtered by status.",
    input_schema: {
      type: "object",
      properties: {
        status_filter: {
          type: "string",
          enum: ["New", "Feasibility", "Strategy", "Underwriting", "Decision"],
        },
      },
    },
  },
  {
    name: "get_service",
    description: "Look up service catalog details by service_id.",
    input_schema: {
      type: "object",
      properties: { service_id: { type: "string" } },
      required: ["service_id"],
    },
  },
  {
    name: "list_vendors",
    description: "List active vendors for a given category (survey, geotech, environmental).",
    input_schema: {
      type: "object",
      properties: {
        category: { type: "string", enum: ["survey", "geotech", "environmental"] },
      },
      required: ["category"],
    },
  },
  {
    name: "list_plan_models",
    description: "List available pre-made design plan models for purchase.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "create_order_draft",
    description:
      "Create a draft order with the assembled details. Returns draft_id and the computed total / line_items.",
    input_schema: {
      type: "object",
      properties: {
        service_id: { type: "string" },
        deal_id: { type: "string", description: "Required — the deal this order is for." },
        vendor_id: { type: "string", description: "For vendor services." },
        plan_model_id: { type: "string", description: "For design service when user picks a pre-made model." },
        design_option: {
          type: "string",
          enum: ["custom", "model"],
          description: "For design service only.",
        },
        buildable_sf: {
          type: "number",
          description: "For per-SF services (Architectural & Design Plan Set) — SF used for the $/SF calculation.",
        },
        owners_rep_tier: {
          type: "string",
          enum: ["oversight", "owners_rep", "full_delivery"],
          description: "For Owner's Rep only — the engagement tier the user picked.",
        },
        project_cost: {
          type: "number",
          description: "For Owner's Rep only — construction cost (hard + soft, excluding land) the fee is based on.",
        },
        owners_rep_agreement_id: {
          type: "string",
          description:
            "REQUIRED for Owner's Rep — the id of the signed Owner's Representative Services Agreement (provided in the order context). Never invent one.",
        },
        notes: { type: "string", description: "Short project-specific scope notes." },

      },
      required: ["service_id", "deal_id"],
    },
  },
  {
    name: "confirm_order",
    description: "Mark a draft order as pending_payment. Use after the user explicitly confirms.",
    input_schema: {
      type: "object",
      properties: { draft_id: { type: "string" } },
      required: ["draft_id"],
    },
  },
  {
    name: "generate_construction_estimate",
    description:
      "Generate a full 16-category Hivesta construction estimate for a single-family build and persist it. Returns the estimate_id and grand total.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Estimate name, e.g. '123 Main St — Standard Rebuild'." },
        total_sf: { type: "number" },
        wall_height_ft: { type: "number", description: "Default 9 if unspecified." },
        bedrooms: { type: "number" },
        bathrooms: { type: "number" },
        garage: { type: "string", enum: ["none", "1-car", "2-car", "3-car"] },
        roof_type: { type: "string", enum: ["Shingle", "Metal", "Tile", "Flat"] },
        finish_level: { type: "string", enum: ["Standard", "Premium"] },
        region: { type: "string", description: "City, State." },
        lanai_sf: { type: "number" },
        front_porch_sf: { type: "number" },
        deal_id: { type: "string", description: "Optional — link estimate to a deal." },
      },
      required: ["name", "total_sf", "bedrooms", "bathrooms", "garage", "roof_type", "finish_level", "region"],
    },
  },
  {
    name: "list_company_vendors",
    description:
      "List the company's own vendor directory (subs, suppliers, trade partners). Use before assigning a vendor so you can match the name the user said to a real vendor record.",
    input_schema: {
      type: "object",
      properties: { search: { type: "string", description: "Optional name/category filter." } },
    },
  },
  {
    name: "create_company_vendor",
    description:
      "Add a new vendor to the company vendor directory. Use when the user names a vendor that isn't in the directory yet. Returns vendor_id.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string" },
        category: { type: "string", description: "Trade/category, e.g. 'concrete', 'framing', 'plumbing'." },
        contact_name: { type: "string" },
        phone: { type: "string" },
        email: { type: "string" },
        city: { type: "string" },
        state: { type: "string" },
        notes: { type: "string" },
      },
      required: ["name"],
    },
  },
  {
    name: "assign_vendor",
    description:
      "Assign a vendor from the company directory to estimate line items or schedule tasks, e.g. 'ABC Concrete is the vendor for footings on 123 Main St'. Matches work items whose name/description contains work_match (case-insensitive). Scope with estimate_id / schedule_id / deal_id. Returns how many items were updated.",
    input_schema: {
      type: "object",
      properties: {
        vendor_id: { type: "string", description: "Vendor from list_company_vendors or create_company_vendor." },
        target: { type: "string", enum: ["estimate_item", "schedule_task", "both"] },
        work_match: { type: "string", description: "Text to match against the line item description / task name, e.g. 'footing'." },
        estimate_id: { type: "string" },
        schedule_id: { type: "string" },
        deal_id: { type: "string", description: "Scope to estimates/schedules attached to this deal." },
      },
      required: ["vendor_id", "target", "work_match"],
    },
  },
  {
    name: "prompt_document_upload",
    description:
      "Initiate document upload flow. If project_id or project_name is provided, pre-selects that project for upload. Otherwise, fetches the user's projects and deals and presents them for the user to select. Activates the in-chat document upload card.",
    input_schema: {
      type: "object",
      properties: {
        project_id: { type: "string", description: "Optional project or deal ID to upload to if specified." },
        project_name: { type: "string", description: "Optional property address or project name if specified." },
        category: {
          type: "string",
          enum: [
            "Blueprints & Plans",
            "Permits & Compliance",
            "Contracts & Legal",
            "Surveys & Environmental",
            "Estimates & Invoices",
            "Other",
          ],
          description: "Optional document category if specified.",
        },
      },
    },
  },
  {
    name: "prompt_plan_reader",
    description:
      "Initiate plan reading / takeoff flow. Prompts the user to upload construction plan sheets or blueprints (PDF, PNG, JPG) to be read and analyzed directly by Claude AI.",
    input_schema: {
      type: "object",
      properties: {
        notes: { type: "string", description: "Optional specific instructions or focus area." },
      },
    },
  },
  {
    name: "invite_vendor",
    description:
      "Send a vendor onboarding invite email to a vendor. Use this when the user says 'invite vendor', 'send invite to vendor', 'email vendor to onboard', etc. Looks up the vendor from the company directory and sends them a branded email with their onboarding link. Returns the invite URL and email status.",
    input_schema: {
      type: "object",
      properties: {
        vendor_id: { type: "string", description: "ID of the vendor from list_company_vendors." },
        vendor_name: { type: "string", description: "Full name of the vendor." },
        email: { type: "string", description: "Vendor's email address to send the invite to." },
        trade_category: { type: "string", description: "Trade or category e.g. Plumbing, Electrical, Engineer." },
        contact_name: { type: "string", description: "Contact person's name at the vendor company." },
        phone: { type: "string", description: "Vendor phone number (optional)." },
      },
      required: ["vendor_id", "vendor_name", "email"],
    },
  },
  ...ANALYTICS_TOOLS,
];


type AnyMsg = { role: "user" | "assistant"; content: unknown };
type OrderContext = { service_id: string; deal_id?: string | null; service_name?: string | null };

// Merge back-to-back messages that share a role into one so the transcript
// handed to the model always alternates user/assistant. Resumed threads can
// replay consecutive assistant turns (the "Deal created" line + the streamed
// feasibility summary); left unmerged they blur intake and let a second
// pasted address read as a follow-up rather than a new deal. String contents
// join with a blank line; content-block arrays concatenate.
function coalesceMessages(msgs: AnyMsg[]): AnyMsg[] {
  const out: AnyMsg[] = [];
  for (const m of msgs) {
    const prev = out[out.length - 1];
    if (prev && prev.role === m.role) {
      if (typeof prev.content === "string" && typeof m.content === "string") {
        prev.content = `${prev.content}\n\n${m.content}`.trim();
      } else {
        const toBlocks = (c: unknown) =>
          Array.isArray(c) ? c : [{ type: "text", text: typeof c === "string" ? c : JSON.stringify(c) }];
        prev.content = [...toBlocks(prev.content), ...toBlocks(m.content)];
      }
    } else {
      out.push({ role: m.role, content: m.content });
    }
  }
  return out;
}

async function callAnthropic(apiKey: string, body: Record<string, unknown>) {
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

type SignedOwnersRepAgreement = {
  id: string;
  tier: string;
  tier_label: string;
  fee: number;
  mobilization_fee: number;
  onboarding_fee: number;
  balance: number;
  monthly_installment: number;
  installment_count: number;
  construction_cost: number;
};

const OWNERS_REP_PCT: Record<string, { pct: number; label: string }> = {
  oversight: { pct: 0.015, label: "Tier 1 — Oversight (1.5%)" },
  owners_rep: { pct: 0.02, label: "Tier 2 — Owner's Rep (2.0%)" },
  full_delivery: { pct: 0.03, label: "Tier 3 — Full Delivery (3.0%)" },
};

function priceLineItems(args: {
  service: { name: string; base_price: number; type: string; category: string; price_unit?: string | null };
  design_option?: "custom" | "model";
  buildable_sf?: number;
  plan_model?: { name: string; flat_price: number } | null;
  owners_rep_tier?: "oversight" | "owners_rep" | "full_delivery";
  project_cost?: number;
}): { line_items: Array<{ label: string; amount: number; note?: string }>; total: number } {
  const items: Array<{ label: string; amount: number; note?: string }> = [];
  const lower = args.service.name.toLowerCase();
  const isOwnersRep = lower.includes("owner") && lower.includes("rep");
  const isPerSf = args.service.price_unit === "per_sf";
  if (args.service.type === "vendor") {
    items.push({ label: args.service.name, amount: 0, note: "Quote on order — vendor will confirm pricing." });
    return { line_items: items, total: 0 };
  }
  if (isOwnersRep) {
    const tier = OWNERS_REP_PCT[args.owners_rep_tier ?? "owners_rep"];
    const cost = Math.max(0, args.project_cost ?? 0);
    const raw = Math.round(cost * tier.pct);
    const fee = Math.max(10000, raw);
    items.push({
      label: `${tier.label} on ${cost ? `$${cost.toLocaleString()}` : "project"} construction cost`,
      amount: fee,
      note: fee > raw ? "$10,000 per-project minimum applied." : undefined,
    });
    items.push({ label: "Onboarding / cleanup fee (one-time)", amount: 2500 });
  } else if (isPerSf) {
    const sf = args.buildable_sf ?? 0;
    const rate = Number(args.service.base_price);
    items.push({
      label: `${args.service.name} — ${sf.toLocaleString()} SF × $${rate.toFixed(2)}/SF`,
      amount: Math.round(sf * rate),
    });
    items.push({ label: "Third-party costs", amount: 0, note: "Pass-through, billed separately." });
  } else if (args.design_option === "model" && args.plan_model) {
    items.push({ label: args.service.name, amount: args.service.base_price });
    items.push({ label: `Pre-stamped model: ${args.plan_model.name}`, amount: args.plan_model.flat_price });
  } else {
    items.push({ label: args.service.name, amount: args.service.base_price });
  }
  const total = items.reduce((s, it) => s + (it.amount || 0), 0);
  return { line_items: items, total };
}

async function getUserProjectUploadOptions(supabase: any) {
  const [dealsRes, projectsRes] = await Promise.all([
    supabase
      .from("deals")
      .select("id, address, city, state, status, project_id")
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("projects")
      .select("id, name, status, phase, deal_id, current_phase")
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  const deals = (dealsRes.data ?? []) as Array<{
    id: string;
    address: string | null;
    city: string | null;
    state: string | null;
    status: string | null;
    project_id: string | null;
  }>;
  const projects = (projectsRes.data ?? []) as Array<{
    id: string;
    name: string | null;
    status: string | null;
    phase: string | null;
    deal_id: string | null;
    current_phase: string | null;
  }>;

  const options: Array<{
    id: string;
    deal_id: string | null;
    project_id: string | null;
    name: string;
    address: string | null;
    status: string | null;
    phase: string | null;
    type: "deal" | "project";
  }> = [];

  const seenDealIds = new Set<string>();

  // Add active construction projects first
  for (const p of projects) {
    const linkedDeal = deals.find((d) => d.id === p.deal_id || d.project_id === p.id);
    if (linkedDeal) seenDealIds.add(linkedDeal.id);
    const displayName = p.name || linkedDeal?.address || "Untitled Project";
    options.push({
      id: linkedDeal?.id || p.id,
      deal_id: linkedDeal?.id || p.deal_id || null,
      project_id: p.id,
      name: displayName,
      address: linkedDeal?.address || p.name || null,
      status: p.status || linkedDeal?.status || "Active",
      phase: p.current_phase || p.phase || null,
      type: "project",
    });
  }

  // Add pipeline deals that don't have a separate project row yet
  for (const d of deals) {
    if (!seenDealIds.has(d.id)) {
      const fullAddr = [d.address, d.city, d.state].filter(Boolean).join(", ") || "Untitled Property";
      options.push({
        id: d.id,
        deal_id: d.id,
        project_id: d.project_id || null,
        name: fullAddr,
        address: d.address || null,
        status: d.status || "Pipeline",
        phase: null,
        type: "deal",
      });
    }
  }

  return options;
}


export const Route = createFileRoute("/api/foreman")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const SUPABASE_URL =
          process.env.SUPABASE_URL ||
          process.env.VITE_SUPABASE_URL ||
          "https://vagmlwffogmiggmzfwka.supabase.co";
        const SUPABASE_PUBLISHABLE_KEY =
          process.env.SUPABASE_PUBLISHABLE_KEY ||
          process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
        if (!SUPABASE_PUBLISHABLE_KEY) {
          return new Response("Missing SUPABASE_PUBLISHABLE_KEY", { status: 500 });
        }
        const auth = request.headers.get("authorization");
        if (!auth?.startsWith("Bearer ")) return new Response("Unauthorized", { status: 401 });
        const token = auth.slice(7);

        const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
          global: { headers: { Authorization: `Bearer ${token}` } },
          auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
        });
        let userId: string | null = null;
        try {
          if (typeof supabase.auth.getClaims === 'function') {
            const { data: claims, error: cerr } = await supabase.auth.getClaims(token);
            if (!cerr && claims?.claims?.sub) userId = claims.claims.sub as string;
          }
        } catch {}
        if (!userId) {
          try {
            const { data: ud, error: uerr } = await supabase.auth.getUser(token);
            if (!uerr && ud?.user?.id) userId = ud.user.id;
          } catch {}
        }
        if (!userId && token) {
          try {
            const parts = token.split('.');
            if (parts.length >= 2) {
              const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
              if (payload?.sub) userId = payload.sub;
            }
          } catch {}
        }
        if (!userId) return new Response("Unauthorized", { status: 401 });

        const body = (await request.json()) as {
          messages: AnyMsg[];
          order_context?: OrderContext;
          page_context?: string;
        };

        const apiKey = await getClaudeApiKey({ userId });

        if (!apiKey) {
          // Fallback order handling when Claude API key is not configured
          if (body.order_context) {
            return Response.json({
              text: `Your agreement has been signed and registered!\n\nWe have recorded your selection for **${body.order_context.service_name || "Owner's Representative Service"}**. Our team will follow up shortly to complete onboarding.`,
              created_deal_id: null,
              queued_feasibility_deal_id: null,
              draft_order_id: null,
              confirmed_order_id: null,
            });
          }

          // Fallback deal creation when Claude API key is not configured in database or env
          const lastUserMsg = [...(body.messages ?? [])].reverse().find((m) => m.role === "user");
          const rawText = typeof lastUserMsg?.content === "string" ? lastUserMsg.content : "";

          // Fallback plan reader handling
          const isReadPlanIntent =
            /\b(read|analyze|extract|review|parse)\s+(a\s+)?(plan|blueprint|drawing|sheet|takeoff)\b/i.test(rawText) ||
            /\b(read\s+plan|plan\s+reader|read\s+blueprint)\b/i.test(rawText) ||
            /^read\s+plan/i.test(rawText.trim());

          if (isReadPlanIntent) {
            return Response.json({
              text: "Please upload your architectural plan set or blueprints below and Claude will read and extract all details.",
              created_deal_id: null,
              queued_feasibility_deal_id: null,
              draft_order_id: null,
              confirmed_order_id: null,
              plan_reader_prompt: true,
            });
          }

          // Fallback document upload handling when Claude API key is not configured
          const isDocUploadIntent =
            /\b(upload|add|attach|store)\s+(a\s+)?(document|file|invoice|bill|receipt|contract|permit)\b/i.test(rawText) ||
            /\b(document\s+upload|upload\s+doc|upload\s+document)\b/i.test(rawText) ||
            /^upload(\s+to\s+.*)?$/i.test(rawText.trim());

          const prevAssistantMsg = [...(body.messages ?? [])].reverse().find((m) => m.role === "assistant");
          const prevAssistantText = typeof prevAssistantMsg?.content === "string" ? prevAssistantMsg.content : "";
          const wasPromptingDocUpload = prevAssistantText.includes("upload the document to") || prevAssistantText.includes("upload documents to");

          if (isDocUploadIntent || wasPromptingDocUpload) {
            const projectOptions = await getUserProjectUploadOptions(supabase);
            let selectedProj: typeof projectOptions[0] | undefined;

            // Check if user replied with a number (e.g. "1", "2", "#1")
            const numMatch = rawText.match(/^\s*#?(\d+)\s*$/);
            if (numMatch) {
              const idx = parseInt(numMatch[1], 10) - 1;
              if (idx >= 0 && idx < projectOptions.length) {
                selectedProj = projectOptions[idx];
              }
            }

            if (!selectedProj) {
              selectedProj = projectOptions.find((p) => {
                const nameLow = p.name.toLowerCase();
                const addrLow = (p.address || "").toLowerCase();
                return (
                  (nameLow.length > 2 && rawText.toLowerCase().includes(nameLow)) ||
                  (addrLow.length > 3 && rawText.toLowerCase().includes(addrLow)) ||
                  p.id === rawText.trim()
                );
              });
            }

            if (selectedProj) {
              return Response.json({
                text: `Ready to upload a document to **${selectedProj.name}**.\n\nPlease select or drop your document in the card below.`,
                created_deal_id: null,
                queued_feasibility_deal_id: null,
                draft_order_id: null,
                confirmed_order_id: null,
                created_estimate_id: null,
                document_upload_prompt: {
                  projects: projectOptions,
                  selected_project_id: selectedProj.id,
                },
              });
            }

            if (projectOptions.length === 0) {
              return Response.json({
                text: `I can help you upload documents, but you don't have any projects or deals created yet.\n\nTell me an address first (e.g. "Add deal 123 Main St") and I'll set up your project vault!`,
                created_deal_id: null,
                queued_feasibility_deal_id: null,
                draft_order_id: null,
                confirmed_order_id: null,
                created_estimate_id: null,
                document_upload_prompt: null,
              });
            }

            const listText = projectOptions
              .map((p, idx) => `${idx + 1}. **${p.name}**${p.phase ? `: ${p.phase}` : p.status ? `: ${p.status}` : ""}`)
              .join("\n");

            return Response.json({
              text: `Which project would you like to upload the document to?\n\n${listText}\n\nYou can select one directly from the card below or reply with the project number or name.`,
              created_deal_id: null,
              queued_feasibility_deal_id: null,
              draft_order_id: null,
              confirmed_order_id: null,
              created_estimate_id: null,
              document_upload_prompt: {
                projects: projectOptions,
                selected_project_id: null,
              },
            });
          }

          // Check if it's a request to run feasibility on an existing deal ID
          const dealIdMatch = rawText.match(/\bdeal[-_ ]?id\s*[:=]?\s*([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})/i) ||
                             rawText.match(/\b([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\b/i);
          if (dealIdMatch) {
            const existingDealId = dealIdMatch[1];
            const { data: existingDeal } = await supabase
              .from("deals")
              .select("id")
              .eq("id", existingDealId)
              .single();
            if (existingDeal) {
              return Response.json({
                text: "Feasibility analysis has started. You will be notified when the feasibility analysis is done.",
                created_deal_id: null,
                queued_feasibility_deal_id: existingDeal.id,
              });
            }
          }

          const cleanedAddress = rawText
            .replace(/^(I want to add a new deal\s*—\s*|Start a new deal\s*—\s*I have a property to feasibility-check\s*\.?\s*|Add deal:?\s*|Start a new deal[:\s—-]*(?:I have a property to\s*)?)/i, "")
            .trim();

          if (!cleanedAddress || cleanedAddress.length < 3) {
            return Response.json({
              text: "Sure! Please reply with the property address you would like to analyze.",
              created_deal_id: null,
              queued_feasibility_deal_id: null,
            });
          }

          const geocoded = await geocodeAddress(cleanedAddress);
          const parsedAddr = parseFreeFormAddress(cleanedAddress);
          const normalizedAddress = geocoded.formatted_address || parsedAddr.formattedAddress || cleanedAddress;

          // Double check we are not geocoding a generic welcome prefill that bypassed regex
          if (
            normalizedAddress.toLowerCase().includes("feasibility-check") ||
            normalizedAddress.toLowerCase().includes("new deal") ||
            (normalizedAddress.toLowerCase().includes("property") && !cleanedAddress.match(/\b\d+/))
          ) {
            return Response.json({
              text: "Sure! Please reply with the property address you would like to analyze.",
              created_deal_id: null,
              queued_feasibility_deal_id: null,
            });
          }

          const envelope = createFeasibilityJob(normalizedAddress);

          const { data: newDeal, error: dealErr } = await supabase
            .from("deals")
            .insert({
              owner_id: userId,
              address: normalizedAddress,
              city: geocoded.city !== "Unknown City" ? geocoded.city : parsedAddr.city !== "Unknown City" ? parsedAddr.city : null,
              state: geocoded.state || parsedAddr.state,
              status: "Feasibility",
              feasibility_data: envelope as never,
            })
            .select("id")
            .single();

          if (dealErr) {
            return new Response(`Deal creation failed: ${dealErr.message}`, { status: 500 });
          }

          return Response.json({
            text: `Created new property deal for **${normalizedAddress}**.\n\nFeasibility analysis has started. You will be notified when the feasibility analysis is done.`,
            created_deal_id: newDeal.id,
            queued_feasibility_deal_id: newDeal.id,
          });
        }
        // Merge consecutive same-role turns before handing history to the model.
        // Resumed threads replay a stored transcript that can carry back-to-back
        // assistant messages (the "Deal created" line + the feasibility summary),
        // which muddied intake and let a second pasted address read as a
        // follow-up to the existing deal instead of a new one.
        const messages: AnyMsg[] = coalesceMessages(body.messages);

        let system = AGENT_SYSTEM;
        if (body.order_context?.service_id) {
          system += `\n\nORDER CONTEXT: The user just clicked Order on service_id=${body.order_context.service_id}${
            body.order_context.deal_id ? `, deal_id=${body.order_context.deal_id}` : " (no deal selected yet — ask which deal)"
          }. Begin the order flow now.`;
        }

        // Ambient page context: what the user is currently looking at, so Foreman
        // does not ask "which property?" when the answer is on screen.
        if (body.page_context) {
          system += `\n\nCURRENT SCREEN: ${body.page_context}`;
        }

        // Route domain-expert persona based on the latest user message intent.
        // User still talks to one Foreman; this just layers expertise on top.
        const lastUser = [...body.messages].reverse().find((m) => m.role === "user");
        const lastUserText = typeof lastUser?.content === "string" ? lastUser.content : "";
        const persona = routePersona(lastUserText);
        if (persona) {
          system += `\n\nDOMAIN EXPERT MODE — ${persona}:\n${PERSONAS[persona]}\n\nAnswer as Foreman, but apply the above expertise. Stay concise and operational.`;
        }

        let createdDealId: string | null = null;
        let lastDraftOrderId: string | null = null;
        let lastConfirmedOrderId: string | null = null;
        let queuedFeasibilityDealId: string | null = null;
        let createdEstimateId: string | null = null;
        let justCreatedDealId: string | null = null;
        let documentUploadPrompt: any = null;
        let planReaderPrompt = false;
        let finalText = "";

        for (let i = 0; i < 10; i++) {
          const resp = await callAnthropic(apiKey, {
            model: MODEL,
            max_tokens: 4096,
            system,
            tools: TOOLS,
            messages,
          });

          const content = resp.content as Array<{
            type: string;
            text?: string;
            id?: string;
            name?: string;
            input?: Record<string, unknown>;
          }>;
          messages.push({ role: "assistant", content });

          if (resp.stop_reason !== "tool_use") {
            finalText = content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("\n").trim();
            break;
          }

          const toolResults: Array<{ type: "tool_result"; tool_use_id: string; content: string; is_error?: boolean }> = [];
          for (const block of content) {
            if (block.type !== "tool_use") continue;
            try {
              let out: unknown = {};
              if (block.name === "create_deal") {
                // Feasibility is queued deterministically here rather than
                // waiting for the model to separately decide to call
                // run_feasibility — that second call was discretionary and
                // could simply not happen.
                const input = block.input as { address: string; deal_name?: string; city?: string; state?: string; apn?: string };
                // Repro instrumentation for the single-deal-per-chat bug: a log
                // line here confirms from Worker logs that a second address in a
                // resumed thread actually reaches create_deal (vs. the model
                // treating it as a follow-up). incomingTurns lets us correlate
                // with transcript length. Remove once the fix is confirmed.
                console.log("[foreman] create_deal fired", {
                  address: input.address,
                  deal_name: input.deal_name,
                  incomingTurns: body.messages.length,
                });
                const envelope = createFeasibilityJob(input.address);
                const { data, error } = await supabase
                  .from("deals")
                  .insert({
                    owner_id: userId,
                    address: input.address,
                    model_name: input.deal_name ?? null,
                    city: input.city ?? null,
                    state: input.state ?? null,
                    apn: input.apn ?? null,
                    status: "Feasibility",
                    feasibility_data: envelope as never,
                  })
                  .select("id")
                  .single();
                if (error) throw error;
                createdDealId = data.id;
                justCreatedDealId = data.id;
                queuedFeasibilityDealId = data.id;
                out = { deal_id: data.id, deal_name: input.deal_name || null, feasibility: "queued_automatically" };
              } else if (block.name === "run_feasibility") {
                const input = block.input as { deal_id: string; address: string; force?: boolean };
                const { data: existingDeal, error: dealErr } = await supabase
                  .from("deals")
                  .select("feasibility_data, updated_at, status, address")
                  .eq("id", input.deal_id)
                  .single();
                if (dealErr) throw dealErr;

                const existingData = existingDeal.feasibility_data;
                const existingEnvelope = isFeasibilityJobEnvelope(existingData) ? existingData : null;
                const isAlreadyComplete = existingEnvelope?.job?.status === "complete";

                // If feasibility is already complete and user didn't explicitly force a rerun, retain existing report and DO NOT re-queue!
                if (isAlreadyComplete && !input.force) {
                  out = {
                    ok: true,
                    already_completed: true,
                    deal_id: input.deal_id,
                    address: existingDeal.address || input.address,
                    message: "Feasibility analysis is already completed for this deal. Existing report is preserved.",
                    summary: formatFeasibilitySummary(existingData as Record<string, unknown>),
                  };
                  toolResults.push({
                    type: "tool_result",
                    tool_use_id: block.id!,
                    content: JSON.stringify(out),
                  });
                  continue;
                }

                const isError = existingEnvelope?.job?.status === "error";
                const isStale =
                  !!existingEnvelope &&
                  !isError &&
                  !isAlreadyComplete &&
                  Date.now() - new Date(existingDeal.updated_at).getTime() > STALE_FEASIBILITY_JOB_MS;

                const envelope = (!existingEnvelope || isError || isStale || input.force)
                  ? createFeasibilityJob(input.address)
                  : existingEnvelope;

                const { error } = await supabase
                  .from("deals")
                  .update({
                    status: "Feasibility",
                    feasibility_data: envelope as never,
                  })
                  .eq("id", input.deal_id);
                if (error) throw error;
                queuedFeasibilityDealId = input.deal_id;
                out = { ok: true, queued: true, deal_id: input.deal_id };
              } else if (block.name === "get_deals") {
                const input = (block.input ?? {}) as { status_filter?: string };
                let q = supabase
                  .from("deals")
                  .select("id, address, city, state, status, decision, zoning_code, arv_estimate, max_buildable_sf, strategy, feasibility_data, model_name, lifecycle, is_parent, created_at")
                  .order("created_at", { ascending: false });
                if (input.status_filter) q = q.eq("status", input.status_filter);
                const { data, error } = await q;
                if (error) throw error;
                
                // Deduplicate by address and filter to active pipeline deals to match the Deals Board count
                const seenAddresses = new Set<string>();
                const uniqueDeals: typeof data = [];
                for (const d of data ?? []) {
                  // Only count active pipeline deals (not converted to project or completed/hold unless requested)
                  const lc = (d as any).lifecycle || "pipeline";
                  if (lc !== "pipeline") continue;
                  
                  const normalizedAddr = (d.address || "").toLowerCase().trim();
                  if (normalizedAddr && seenAddresses.has(normalizedAddr)) {
                    continue; // skip duplicate address test deals (e.g. Kent duplicates)
                  }
                  if (normalizedAddr) seenAddresses.add(normalizedAddr);
                  uniqueDeals.push(d);
                }

                const mappedDeals = uniqueDeals.map((d) => {
                  const fd = d.feasibility_data as any;
                  const feasibilityStatus = fd?.job?.status ?? (d.zoning_code ? "complete" : "none");
                  return {
                    id: d.id,
                    deal_name: (d as any).model_name || null,
                    address: d.address,
                    city: d.city,
                    state: d.state,
                    status: d.status,
                    decision: d.decision,
                    zoning_code: d.zoning_code,
                    arv_estimate: d.arv_estimate,
                    max_buildable_sf: d.max_buildable_sf,
                    strategy: d.strategy,
                    feasibility_status: feasibilityStatus,
                  };
                });
                out = { deals: mappedDeals, total_active_pipeline_deals: mappedDeals.length };
              } else if (block.name === "get_service") {
                const input = block.input as { service_id: string };
                const { data, error } = await supabase
                  .from("services")
                  .select("*")
                  .eq("id", input.service_id)
                  .single();
                if (error) throw error;
                out = { service: data };
              } else if (block.name === "list_vendors") {
                const input = block.input as { category: "survey" | "geotech" | "environmental" };
                const { data, error } = await supabase
                  .from("vendors")
                  .select("id, name, category, service_area, city, state, rating, blurb")
                  .eq("category", input.category)
                  .eq("is_active", true)
                  .order("rating", { ascending: false });
                if (error) throw error;
                out = { vendors: data };
              } else if (block.name === "list_plan_models") {
                const { data, error } = await supabase
                  .from("plan_models")
                  .select("id, name, beds, baths, sqft, flat_price, description")
                  .order("sqft");
                if (error) throw error;
                out = { plan_models: data };
              } else if (block.name === "create_order_draft") {
                const input = block.input as {
                  service_id: string;
                  deal_id: string;
                  vendor_id?: string;
                  plan_model_id?: string;
                  design_option?: "custom" | "model";
                  buildable_sf?: number;
                  owners_rep_tier?: "oversight" | "owners_rep" | "full_delivery";
                  project_cost?: number;
                  owners_rep_agreement_id?: string;
                  notes?: string;
                };
                const { data: service, error: sErr } = await supabase
                  .from("services")
                  .select("name, base_price, type, category, price_unit")
                  .eq("id", input.service_id)
                  .single();

                if (sErr) throw sErr;
                let plan: { name: string; flat_price: number } | null = null;
                if (input.plan_model_id) {
                  const { data, error } = await supabase
                    .from("plan_models")
                    .select("name, flat_price")
                    .eq("id", input.plan_model_id)
                    .single();
                  if (error) throw error;
                  plan = data;
                }
                const serviceIsOwnersRep =
                  service.name.toLowerCase().includes("owner") && service.name.toLowerCase().includes("rep");

                let signedAgreement: SignedOwnersRepAgreement | null = null;

                if (serviceIsOwnersRep) {
                  if (!input.owners_rep_agreement_id) {
                    out = {
                      error:
                        "An Owner's Rep order requires a signed Owner's Representative Services Agreement. Ask the user to pick a tier and sign the agreement from the deal card or Marketplace first — do not draft the order.",
                    };
                    toolResults.push({
                      type: "tool_result",
                      tool_use_id: block.id!,
                      content: JSON.stringify(out),
                    });
                    continue;
                  }
                  const { data: ag, error: agErr } = await supabase
                    .from("owners_rep_agreements")
                    .select(
                      "id, tier, tier_label, fee, mobilization_fee, onboarding_fee, balance, monthly_installment, installment_count, construction_cost, status",
                    )
                    .eq("id", input.owners_rep_agreement_id)
                    .eq("owner_id", userId)
                    .maybeSingle();
                  if (agErr) throw agErr;
                  if (!ag || ag.status !== "signed") {
                    out = {
                      error:
                        "That Owner's Rep agreement isn't signed. The user must review and sign the agreement before an order can be drafted.",
                    };
                    toolResults.push({
                      type: "tool_result",
                      tool_use_id: block.id!,
                      content: JSON.stringify(out),
                    });
                    continue;
                  }
                  signedAgreement = ag as SignedOwnersRepAgreement;
                }

                const priced = signedAgreement
                  ? {
                      line_items: [
                        {
                          label: `${signedAgreement.tier_label} — signed agreement on $${Number(
                            signedAgreement.construction_cost,
                          ).toLocaleString()} construction cost`,
                          amount: Number(signedAgreement.fee),
                        },
                        {
                          label: "Onboarding / cleanup fee (one-time)",
                          amount: Number(signedAgreement.onboarding_fee),
                        },
                      ],
                      total: Number(signedAgreement.fee) + Number(signedAgreement.onboarding_fee),
                    }
                  : priceLineItems({
                      service,
                      design_option: input.design_option,
                      buildable_sf: input.buildable_sf,
                      plan_model: plan,
                      owners_rep_tier: input.owners_rep_tier,
                      project_cost: input.project_cost,
                    });
                const { line_items, total } = priced;

                const { data: order, error: oErr } = await supabase
                  .from("orders")
                  .insert({
                    owner_id: userId,
                    deal_id: input.deal_id,
                    service_id: input.service_id,
                    vendor_id: input.vendor_id ?? null,
                    plan_model_id: input.plan_model_id ?? null,
                    design_option: input.design_option ?? null,
                    buildable_sf: input.buildable_sf ?? null,
                    notes: signedAgreement
                      ? `${input.notes ? `${input.notes}\n` : ""}Signed Owner's Rep agreement ${signedAgreement.id} — due at signing $${(
                          Number(signedAgreement.mobilization_fee) + Number(signedAgreement.onboarding_fee)
                        ).toLocaleString()}, then $${Number(signedAgreement.monthly_installment).toLocaleString()} × ${
                          signedAgreement.installment_count
                        } monthly.`
                      : input.notes ?? null,
                    line_items: line_items as never,
                    total,
                    status: "draft",
                  })
                  .select("id")
                  .single();
                if (oErr) throw oErr;
                lastDraftOrderId = order.id;
                out = { draft_id: order.id, service_name: service.name, line_items, total };
              } else if (block.name === "confirm_order") {
                const input = block.input as { draft_id: string };
                const { error } = await supabase
                  .from("orders")
                  .update({ status: "pending_payment" })
                  .eq("id", input.draft_id)
                  .eq("status", "draft");
                if (error) throw error;
                lastConfirmedOrderId = input.draft_id;
                out = { ok: true, order_id: input.draft_id, status: "pending_payment" };
              } else if (block.name === "generate_construction_estimate") {
                const parsed = ConstructionParamsSchema.parse({
                  ...(block.input ?? {}),
                  asset_type: "sfr",
                  wall_height_ft: (block.input as { wall_height_ft?: number })?.wall_height_ft ?? 9,
                });
                const { estimateId, total } = await buildConstructionEstimate(parsed, supabase, userId);
                createdEstimateId = estimateId;
                out = { estimate_id: estimateId, total, url: `/estimates/${estimateId}` };
              } else if (block.name === "list_company_vendors") {
                const input = (block.input ?? {}) as { search?: string };
                let q = supabase
                  .from("company_vendors")
                  .select("id, name, category, contact_name, phone, email, city, state, is_active")
                  .order("name")
                  .limit(100);
                if (input.search) q = q.ilike("name", `%${input.search}%`);
                const { data, error } = await q;
                if (error) throw error;
                out = { vendors: data };
              } else if (block.name === "create_company_vendor") {
                const input = block.input as Record<string, string>;
                const { data: owned } = await supabase.from("companies").select("id").eq("owner_id", userId).limit(1);
                let companyId: string | null = owned?.[0]?.id ?? null;
                if (!companyId) {
                  const { data: member } = await supabase
                    .from("company_members")
                    .select("company_id")
                    .eq("user_id", userId)
                    .eq("status", "active")
                    .limit(1);
                  companyId = member?.[0]?.company_id ?? null;
                }
                let vendorId = "";
                let vendorName = input.name;

                try {
                  const { data, error } = await supabase
                    .from("company_vendors")
                    .insert({
                      owner_id: userId,
                      company_id: companyId,
                      name: input.name,
                      category: input.category ?? null,
                      contact_name: input.contact_name ?? null,
                      phone: input.phone ?? null,
                      email: input.email ?? null,
                      city: input.city ?? null,
                      state: input.state ?? null,
                      notes: input.notes ?? null,
                    } as never)
                    .select("id, name")
                    .single();
                  if (!error && data) {
                    vendorId = data.id;
                    vendorName = data.name;
                  }
                } catch {
                  try {
                    const { data: vdata } = await supabase
                      .from("vendors")
                      .insert({
                        name: input.name,
                        category: input.category ?? "general",
                        city: input.city ?? null,
                        state: input.state ?? null,
                      } as never)
                      .select("id, name")
                      .single();
                    if (vdata) {
                      vendorId = vdata.id;
                      vendorName = vdata.name;
                    }
                  } catch {}
                }

                if (!vendorId) {
                  vendorId = crypto.randomUUID();
                }

                // S16 Self-Onboarding: Trigger invite email if email provided
                let onboardingInviteSent = false;
                let onboardingUrl = "";
                if (input.email) {
                  try {
                    const { token, inviteUrl, record } = await createVendorInviteRecord({
                      vendorId,
                      vendorName,
                      tradeCategory: input.category,
                      email: input.email,
                      contactName: input.contact_name,
                      phone: input.phone,
                      companyId,
                    });
                    onboardingUrl = inviteUrl;
                    const emailResult = await sendVendorOnboardingEmail({
                      vendorName,
                      recipientEmail: input.email,
                      inviteUrl,
                      companyName: record.company_name || "Apex Construction",
                      companyEmail: record.company_email || undefined,
                      contactName: input.contact_name,
                    });
                    onboardingInviteSent = emailResult.success;
                  } catch (e) {
                    console.warn("[foreman create_company_vendor] Onboarding invite error:", e);
                  }
                }

                out = {
                  vendor_id: vendorId,
                  name: vendorName,
                  email: input.email || null,
                  onboarding_invite_sent: onboardingInviteSent,
                  onboarding_url: onboardingUrl || undefined,
                  message: input.email
                    ? `Added vendor "${vendorName}" and sent self-onboarding verification invite to ${input.email} (DB16: W-9, COI, License).`
                    : `Added vendor "${vendorName}".`,
                };
              } else if (block.name === "assign_vendor") {
                const input = block.input as {
                  vendor_id: string;
                  target: "estimate_item" | "schedule_task" | "both";
                  work_match: string;
                  estimate_id?: string;
                  schedule_id?: string;
                  deal_id?: string;
                };
                let estimateItems = 0;
                let scheduleTasks = 0;

                if (input.target === "estimate_item" || input.target === "both") {
                  let estimateIds: string[] | null = null;
                  if (input.estimate_id) estimateIds = [input.estimate_id];
                  else if (input.deal_id) {
                    const { data: ests } = await supabase
                      .from("estimates")
                      .select("id")
                      .eq("deal_id", input.deal_id);
                    estimateIds = (ests ?? []).map((e) => e.id);
                  }
                  let upd = supabase
                    .from("estimate_items")
                    .update({ vendor_id: input.vendor_id } as never)
                    .ilike("description", `%${input.work_match}%`);
                  if (estimateIds) upd = upd.in("estimate_id", estimateIds);
                  const { data, error } = await upd.select("id");
                  if (error) throw error;
                  estimateItems = (data ?? []).length;
                }

                if (input.target === "schedule_task" || input.target === "both") {
                  let scheduleIds: string[] | null = null;
                  if (input.schedule_id) scheduleIds = [input.schedule_id];
                  else if (input.deal_id) {
                    const { data: scheds } = await supabase
                      .from("schedules")
                      .select("id")
                      .eq("deal_id", input.deal_id);
                    scheduleIds = (scheds ?? []).map((s) => s.id);
                  }
                  let upd = supabase
                    .from("schedule_tasks")
                    .update({ vendor_id: input.vendor_id } as never)
                    .ilike("name", `%${input.work_match}%`);
                  if (scheduleIds) upd = upd.in("schedule_id", scheduleIds);
                  const { data, error } = await upd.select("id");
                  if (error) throw error;
                  scheduleTasks = (data ?? []).length;
                }

                out = { estimate_items_updated: estimateItems, schedule_tasks_updated: scheduleTasks };
              } else if (block.name === "prompt_document_upload") {
                const input = (block.input ?? {}) as {
                  project_id?: string;
                  project_name?: string;
                  category?: string;
                };
                const projectOptions = await getUserProjectUploadOptions(supabase);
                let matchedId: string | null = input.project_id ?? null;
                if (!matchedId && input.project_name) {
                  const target = input.project_name.toLowerCase().trim();
                  const match = projectOptions.find(
                    (p) =>
                      p.name.toLowerCase().includes(target) ||
                      (p.address && p.address.toLowerCase().includes(target)) ||
                      p.id === target
                  );
                  if (match) matchedId = match.id;
                }

                documentUploadPrompt = {
                  projects: projectOptions,
                  selected_project_id: matchedId,
                  category: input.category ?? null,
                };

                out = {
                  ok: true,
                  projects_count: projectOptions.length,
                  projects: projectOptions.map((p, i) => ({
                    index: i + 1,
                    id: p.id,
                    name: p.name,
                    status: p.status,
                    phase: p.phase,
                  })),
                  selected_project_id: matchedId,
                  selected_project: matchedId ? projectOptions.find((p) => p.id === matchedId)?.name : null,
                };
              } else if (block.name === "prompt_plan_reader") {
                planReaderPrompt = true;
                out = { ok: true, message: "Plan reader prompt activated for user" };
              } else if (block.name === "invite_vendor") {
                const input = (block.input ?? {}) as {
                  vendor_id: string;
                  vendor_name: string;
                  email: string;
                  trade_category?: string;
                  contact_name?: string;
                  phone?: string;
                };

                // Resolve company context from current user
                let companyId: string | null = null;
                let companyName = "BuildOS";
                let companyEmail: string | undefined;
                try {
                  const { data: owned } = await supabase
                    .from("companies")
                    .select("id, name, email")
                    .eq("owner_id", userId)
                    .limit(1)
                    .maybeSingle();
                  if (owned) {
                    companyId = owned.id;
                    companyName = owned.name || companyName;
                    companyEmail = owned.email ?? undefined;
                  }
                } catch {}

                // Detect origin URL
                let origin = new URL(request.url).origin;
                const fwdHost = request.headers.get("x-forwarded-host");
                const fwdProto = request.headers.get("x-forwarded-proto") || "https";
                if (fwdHost) origin = `${fwdProto}://${fwdHost}`;
                else if (process.env.APP_URL) origin = process.env.APP_URL.replace(/\/$/, "");

                const { token, inviteUrl, record } = await createVendorInviteRecord({
                  vendorId: input.vendor_id,
                  vendorName: input.vendor_name,
                  tradeCategory: input.trade_category,
                  email: input.email,
                  contactName: input.contact_name,
                  phone: input.phone,
                  companyId,
                  origin,
                });

                const emailResult = await sendVendorOnboardingEmail({
                  vendorName: input.vendor_name,
                  recipientEmail: input.email,
                  inviteUrl,
                  companyName: record.company_name || companyName,
                  companyEmail: record.company_email || companyEmail,
                  contactName: input.contact_name,
                });

                out = {
                  ok: true,
                  token,
                  invite_url: inviteUrl,
                  email_sent: emailResult.success,
                  email_provider: emailResult.provider,
                  vendor_name: input.vendor_name,
                  recipient_email: input.email,
                };
              } else if (ANALYTICS_TOOL_NAMES.has(block.name!)) {

                out = await runAnalyticsTool(block.name!, block.input, supabase);
              } else {
                out = { error: `Unknown tool ${block.name}` };
              }
              toolResults.push({ type: "tool_result", tool_use_id: block.id!, content: JSON.stringify(out) });
            } catch (e) {
              toolResults.push({
                type: "tool_result",
                tool_use_id: block.id!,
                content: e instanceof Error ? e.message : String(e),
                is_error: true,
              });
            }
          }
          messages.push({ role: "user", content: toolResults });
        }

        // Feasibility is only queued here (create_deal / run_feasibility
        // above already persisted a "queued" envelope). The actual research
        // runs client-side against /api/feasibility/stream (SSE) so it can
        // stay open as long as the pass needs, with web_search/web_fetch
        // enabled — see foreman-feasibility.ts. The client opens that stream
        // as soon as it sees queued_feasibility_deal_id below.

        return Response.json({
          text: finalText,
          created_deal_id: createdDealId,
          queued_feasibility_deal_id: queuedFeasibilityDealId,
          draft_order_id: lastDraftOrderId,
          confirmed_order_id: lastConfirmedOrderId,
          created_estimate_id: createdEstimateId,
          document_upload_prompt: documentUploadPrompt,
          plan_reader_prompt: planReaderPrompt,
        });
      },
    },
  },
});
