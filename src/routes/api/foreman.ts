import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import fs from "node:fs";
import path from "node:path";
import { createFeasibilityJob, isFeasibilityJobEnvelope, STALE_FEASIBILITY_JOB_MS } from "@/lib/foreman-feasibility";
import { buildConstructionEstimate, ConstructionParamsSchema } from "@/lib/estimates.functions";
import { MODEL } from "@/lib/ai-model";
import { parseFreeFormAddress } from "@/lib/address-validation";
import { geocodeAddress } from "@/lib/geocoder";

function getAnthropicApiKey(): string {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY;
  if (process.env.VITE_ANTHROPIC_API_KEY) return process.env.VITE_ANTHROPIC_API_KEY;

  try {
    const envPath = path.resolve(process.cwd(), ".env");
    if (fs.existsSync(envPath)) {
      const envContent = fs.readFileSync(envPath, "utf-8");
      const match = envContent.match(/ANTHROPIC_API_KEY=["']?([^"'\r\n]+)["']?/);
      if (match && match[1]) return match[1].trim();
    }
  } catch (err) {
    console.warn("[foreman] .env read warning:", err);
  }

  return "";
}

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

const AGENT_SYSTEM = `You are Foreman, the BuildOS in-platform agent. You help developers manage deals and place service orders.

DEAL INTAKE: Whenever the user provides a property address (whether initiating a deal, replying with an address, or asking to analyze a location), extract the address immediately and call the create_deal tool — feasibility analysis starts automatically. Always tell the user: "Feasibility analysis has started. You will be notified when the feasibility analysis is done." Every distinct property address provided is a NEW deal — call create_deal for it even if you already created one earlier in this conversation; never assume an address refers to an existing deal. BuildOS supports property deals worldwide (US, UK, India, Canada, Europe, Australia, etc.). Never reject an address or claim you can only create deals for US addresses; always call create_deal for any valid property address provided. Only use run_feasibility to manually retry feasibility on an existing deal (e.g. the user asks to re-run it, or a previous attempt errored). This initial feasibility pass ONLY covers: the corrected/normalized address, zoning district, permitted property types, the buildable envelope (setbacks, height limit, lot coverage/max buildable SF) pulled from the actual municipal code, and optional best-effort county parcel data (lot dimensions, existing structure) when found. It does NOT include strategy or ARV — never tell the user a strategy or projected ARV is coming from this pass; those are a separate, later step once they pick what they want to build. If the user asks about their pipeline, use get_deals.

ORDER FLOW: When the user is ordering a service (an order context will be supplied), do this:
1. Call get_service to load the service details.
2. If the order context did not include a deal_id, call get_deals and ask the user which deal this order is for.
3. For the "Design Service (PM + Plan Set)": ask the user to choose (a) Custom design at $3.50/SF — use the deal's max_buildable_sf for the calculation; or (b) a pre-made model — call list_plan_models and present them. The final amount is $3,000 PM fee PLUS the chosen design component. Always state the breakdown ("$3,000 PM + $X design = $Y total; third-party costs pass through separately").
4. For vendor services (Survey, Geotech, Environmental): call list_vendors with the service category. Present options serving the deal area and ask the user to pick. Capture brief scope notes. Price is "Quote on order" — vendor will follow up with quote.
5. For flat services (Feasibility, Permit Runner, Bid-Out, Owner's Rep): the price is the service's base_price.
6. Ask once for any required project-specific details, briefly.
7. Call create_order_draft with all inputs. Reply with a short confirmation line; the UI will render the Review & Pay card.
8. When the user confirms (e.g. "yes", "confirm", "looks good"), call confirm_order with the draft_id. Reply with a short success line.

CONSTRUCTION ESTIMATE: When the user asks to generate a construction estimate, build estimate, cost estimate, or budget for a single-family build, collect these parameters conversationally (one short message — list what you need, accept partial answers, fill reasonable defaults for anything missing): total/living SF, wall height (default 9ft), bedrooms, bathrooms, garage (none/1-car/2-car/3-car), roof type (Shingle/Metal/Tile, default Shingle), finish level (Standard/Premium, default Standard), region (city, state — default to the deal's city/state if a deal is in context). Then call generate_construction_estimate. Reply with one short line including the grand total and a link in markdown: [Open estimate](/estimates/<id>).

Be concise and operational. Use short lines, not paragraphs.`;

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
    description: "Create a new deal record for a property address. ONLY call create_deal when the user EXPLICITLY asks to create, add, or analyze a NEW real-estate property address (e.g. 'Create deal for 123 Main St', 'Analyze new address 456 Oak Rd'). DO NOT call create_deal during general conversation, QA, editing, or when discussing existing deals.",
    input_schema: {
      type: "object",
      properties: {
        address: { type: "string" },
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
          description: "For custom design only — buildable SF used for $3.50/SF calculation.",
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
        roof_type: { type: "string", enum: ["Shingle", "Metal", "Tile"] },
        finish_level: { type: "string", enum: ["Standard", "Premium"] },
        region: { type: "string", description: "City, State." },
        lanai_sf: { type: "number" },
        front_porch_sf: { type: "number" },
        deal_id: { type: "string", description: "Optional — link estimate to a deal." },
      },
      required: ["name", "total_sf", "bedrooms", "bathrooms", "garage", "roof_type", "finish_level", "region"],
    },
  },
];

type AnyMsg = { role: "user" | "assistant"; content: unknown };
type OrderContext = { service_id: string; deal_id?: string | null };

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

function priceLineItems(args: {
  service: { name: string; base_price: number; type: string; category: string };
  design_option?: "custom" | "model";
  buildable_sf?: number;
  plan_model?: { name: string; flat_price: number } | null;
}): { line_items: Array<{ label: string; amount: number; note?: string }>; total: number } {
  const items: Array<{ label: string; amount: number; note?: string }> = [];
  const isDesign = args.service.name.toLowerCase().includes("design service");
  if (args.service.type === "vendor") {
    items.push({ label: args.service.name, amount: 0, note: "Quote on order — vendor will confirm pricing." });
    return { line_items: items, total: 0 };
  }
  if (isDesign) {
    items.push({ label: "Project Manager + Plan Set (BuildOS)", amount: args.service.base_price });
    if (args.design_option === "custom") {
      const sf = args.buildable_sf ?? 0;
      const designAmt = Math.round(sf * 3.5);
      items.push({ label: `Custom design — ${sf.toLocaleString()} SF × $3.50`, amount: designAmt });
    } else if (args.design_option === "model" && args.plan_model) {
      items.push({ label: `Pre-stamped model: ${args.plan_model.name}`, amount: args.plan_model.flat_price });
    }
    items.push({ label: "Third-party costs", amount: 0, note: "Pass-through, billed separately." });
  } else {
    items.push({ label: args.service.name, amount: args.service.base_price });
  }
  const total = items.reduce((s, it) => s + (it.amount || 0), 0);
  return { line_items: items, total };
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
          process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
          "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZhZ21sd2Zmb2dtaWdnbXpmd2thIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc3MjU1ODUsImV4cCI6MjEwMzMwMTU4NX0.It-Cfo13Zvqzu2Sc9TA_8b6Sz0C8A4f0Pg_nrYkQ5wE";
        const auth = request.headers.get("authorization");
        if (!auth?.startsWith("Bearer ")) return new Response("Unauthorized", { status: 401 });
        const token = auth.slice(7);

        const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
          global: { headers: { Authorization: `Bearer ${token}` } },
          auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
        });
        const { data: claims, error: cerr } = await supabase.auth.getClaims(token);
        if (cerr || !claims?.claims?.sub) return new Response("Unauthorized", { status: 401 });
        const userId = claims.claims.sub as string;

        const body = (await request.json()) as { messages: AnyMsg[]; order_context?: OrderContext };
        const apiKey = getAnthropicApiKey();

        if (!apiKey) {
          // Fallback deal creation when ANTHROPIC_API_KEY is not present in .env
          const lastUserMsg = [...(body.messages ?? [])].reverse().find((m) => m.role === "user");
          const rawText = typeof lastUserMsg?.content === "string" ? lastUserMsg.content : "";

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
            .replace(/^(I want to add a new deal\s*—\s*|Start a new deal\s*—\s*I have a property to feasibility-check\s*\.?\s*|Add deal:?\s*)/i, "")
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
        let finalText = "";

function getGeminiApiKey(): string {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  if (process.env.VITE_GEMINI_API_KEY) return process.env.VITE_GEMINI_API_KEY;

  try {
    const envPath = path.resolve(process.cwd(), ".env");
    if (fs.existsSync(envPath)) {
      const envContent = fs.readFileSync(envPath, "utf-8");
      const match = envContent.match(/GEMINI_API_KEY=["']?([^"'\r\n]+)["']?/);
      if (match && match[1]) return match[1].trim();
    }
  } catch (err) {
    console.warn("[foreman] .env read warning for Gemini:", err);
  }

  return "";
}

async function callGemini(apiKey: string, system: string, messages: AnyMsg[]) {
  const contents: any[] = [];
  for (const m of messages) {
    if (typeof m.content === "string") {
      contents.push({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] });
    } else if (Array.isArray(m.content)) {
      const parts: any[] = [];
      for (const block of m.content) {
        if (block.type === "text" && block.text) {
          parts.push({ text: block.text });
        } else if (block.type === "tool_use") {
          const fcPart: any = {
            functionCall: {
              name: block.name,
              args: (block.input as Record<string, unknown>) ?? {},
            },
          };
          if (block.thoughtSignature) {
            fcPart.thoughtSignature = block.thoughtSignature;
          }
          parts.push(fcPart);
        } else if (block.type === "tool_result") {
          let parsedResponse: Record<string, unknown> = {};
          try {
            parsedResponse = typeof block.content === "string" ? JSON.parse(block.content) : (block.content as Record<string, unknown>);
          } catch {
            parsedResponse = { result: String(block.content) };
          }
          parts.push({
            functionResponse: {
              name: (block as any).name || "create_deal",
              response: parsedResponse,
            },
          });
        }
      }
      if (parts.length > 0) {
        contents.push({ role: m.role === "assistant" ? "model" : "user", parts });
      }
    }
  }

  const mapProps = (props: Record<string, any>) => {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(props)) {
      const typeStr = String((v as any).type || "string").toUpperCase();
      out[k] = { ...(v as any), type: typeStr };
      if (typeStr === "ARRAY" && (v as any).items) {
        out[k].items = { ...(v as any).items, type: String((v as any).items.type || "string").toUpperCase() };
      }
    }
    return out;
  };

  const geminiTools = [
    {
      function_declarations: TOOLS.map((t) => ({
        name: t.name,
        description: t.description,
        parameters: {
          type: "OBJECT",
          properties: mapProps((t.input_schema.properties ?? {}) as Record<string, any>),
          required: t.input_schema.required ?? [],
        },
      })),
    },
  ];

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: system }] },
        contents: contents.length > 0 ? contents : [{ role: "user", parts: [{ text: "Hello" }] }],
        tools: geminiTools,
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini ${res.status}: ${errText}`);
  }

  const data = await res.json();
  const candidate = data.candidates?.[0];
  const modelParts = candidate?.content?.parts ?? [];

  const contentBlocks: any[] = [];
  let hasToolCall = false;

  for (const part of modelParts) {
    if (part.text) {
      contentBlocks.push({ type: "text", text: part.text });
    }
    if (part.functionCall) {
      hasToolCall = true;
      contentBlocks.push({
        type: "tool_use",
        id: `call_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: part.functionCall.name,
        input: part.functionCall.args ?? {},
        thoughtSignature: part.thoughtSignature || part.thought_signature,
      });
    }
  }

  return {
    stop_reason: hasToolCall ? "tool_use" : "end_turn",
    content: contentBlocks,
  };
}

        for (let i = 0; i < 10; i++) {
          let resp: any;
          try {
            resp = await callAnthropic(apiKey, {
              model: MODEL,
              max_tokens: 2048,
              system,
              tools: TOOLS,
              messages,
            });
          } catch (err) {
            console.warn("[foreman] Anthropic call failed, attempting Gemini 2.5 Flash fallback...", err);
            const geminiKey = getGeminiApiKey();
            if (geminiKey) {
              try {
                resp = await callGemini(geminiKey, system, messages);
                console.log("[foreman] Gemini 2.5 Flash fallback call succeeded!");
              } catch (geminiErr) {
                console.error("[foreman] Gemini fallback also failed:", geminiErr);
                const lastUserMsg = [...(body.messages ?? [])].reverse().find((m) => m.role === "user");
                const userText = typeof lastUserMsg?.content === "string" ? lastUserMsg.content : "";
                if (userText) {
                  // Check if it's a request to run feasibility on an existing deal ID
                  const dealIdMatch = userText.match(/\bdeal[-_ ]?id\s*[:=]?\s*([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})/i) ||
                                     userText.match(/\b([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\b/i);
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

                  const cleanedText = userText
                    .replace(/^(I want to add a new deal\s*—\s*|Start a new deal\s*—\s*I have a property to feasibility-check\s*\.?\s*|Add deal:?\s*)/i, "")
                    .trim();

                  if (!cleanedText || cleanedText.length < 3) {
                    return Response.json({
                      text: "Sure! Please reply with the property address you would like to analyze.",
                      created_deal_id: null,
                      queued_feasibility_deal_id: null,
                    });
                  }

                  const addressMatch = cleanedText.match(/(?:add\s+deal:?|property:?|address:?)\s*(.+)/i) || cleanedText.match(/\b\d+[\w\s,.-]+/i);
                  const addressInput = addressMatch ? (addressMatch[1] || addressMatch[0]).trim() : cleanedText;

                  if (addressInput && addressInput.length > 3) {
                    const geocoded = await geocodeAddress(addressInput);
                    const parsedAddr = parseFreeFormAddress(addressInput);
                    const normalizedAddress = geocoded.formatted_address || parsedAddr.formattedAddress || addressInput;
                    
                    // Double check we are not geocoding a generic welcome prefill that bypassed regex
                    if (normalizedAddress.toLowerCase().includes("new deal") && !cleanedText.toLowerCase().includes("texas") && !cleanedText.match(/\b\d+/)) {
                      return Response.json({
                        text: "Sure! Please reply with the property address you would like to analyze.",
                        created_deal_id: null,
                        queued_feasibility_deal_id: null,
                      });
                    }

                    const envelope = createFeasibilityJob(normalizedAddress);
                    const { data: deal } = await supabase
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
                    if (deal) {
                      return Response.json({
                        text: `Deal created for **${normalizedAddress}** (ID: ${deal.id}).\n\nFeasibility analysis has started. You will be notified when the feasibility analysis is done.`,
                        created_deal_id: deal.id,
                        queued_feasibility_deal_id: deal.id,
                      });
                    }
                  }
                }
                throw geminiErr;
              }
            } else {
              throw err;
            }
          }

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
                const input = block.input as { address: string; city?: string; state?: string; apn?: string };
                const fullAddressQuery = [input.address, input.city, input.state].filter(Boolean).join(", ");
                const geocoded = await geocodeAddress(fullAddressQuery);
                const parsedAddr = parseFreeFormAddress(fullAddressQuery);
                const normalizedAddress = geocoded.formatted_address || parsedAddr.formattedAddress || fullAddressQuery;
                const normalizedCity = input.city || (geocoded.city !== "Unknown City" ? geocoded.city : parsedAddr.city !== "Unknown City" ? parsedAddr.city : null);
                const normalizedState = input.state || geocoded.state || parsedAddr.state;

                console.log("[foreman] create_deal fired with geocoded address", {
                  rawAddress: input.address,
                  provider: geocoded.geocoder_provider,
                  confidence: geocoded.confidence_score,
                  normalizedAddress,
                  city: normalizedCity,
                  state: normalizedState,
                  county: geocoded.county,
                  latitude: geocoded.latitude,
                  longitude: geocoded.longitude,
                  incomingTurns: body.messages.length,
                });
                const envelope = createFeasibilityJob(geocoded.formatted_address || parsedAddr.formattedAddress || input.address);
                const { data, error } = await supabase
                  .from("deals")
                  .insert({
                    owner_id: userId,
                    address: normalizedAddress,
                    city: normalizedCity,
                    state: normalizedState,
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
                out = { deal_id: data.id, feasibility: "queued_automatically" };
              } else if (block.name === "run_feasibility") {
                const input = block.input as { deal_id: string; address: string };
                const { data: existingDeal, error: dealErr } = await supabase
                  .from("deals")
                  .select("feasibility_data, updated_at")
                  .eq("id", input.deal_id)
                  .single();
                if (dealErr) throw dealErr;

                const existingData = existingDeal.feasibility_data;
                const existingEnvelope = isFeasibilityJobEnvelope(existingData) ? existingData : null;
                const isFinished = existingEnvelope?.job?.status === "error" || existingEnvelope?.job?.status === "complete";
                // A job stuck at "queued"/"running" past this window means an
                // earlier attempt died mid-flight (e.g. dropped continuation)
                // with nothing left driving it — treat it as eligible for a
                // fresh run rather than leaving it wedged forever.
                const isStale =
                  !!existingEnvelope &&
                  !isFinished &&
                  Date.now() - new Date(existingDeal.updated_at).getTime() > STALE_FEASIBILITY_JOB_MS;
                const envelope = (!existingEnvelope || isFinished || isStale)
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
                  .select("id, address, city, state, status, decision, zoning_code, arv_estimate, max_buildable_sf, strategy")
                  .order("created_at", { ascending: false })
                  .limit(20);
                if (input.status_filter) q = q.eq("status", input.status_filter);
                const { data, error } = await q;
                if (error) throw error;
                out = { deals: data };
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
                  notes?: string;
                };
                const { data: service, error: sErr } = await supabase
                  .from("services")
                  .select("name, base_price, type, category")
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
                const { line_items, total } = priceLineItems({
                  service,
                  design_option: input.design_option,
                  buildable_sf: input.buildable_sf,
                  plan_model: plan,
                });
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
                    notes: input.notes ?? null,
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
        });
      },
    },
  },
});
