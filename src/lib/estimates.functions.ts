import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MODEL } from "@/lib/ai-model";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

const SYSTEM = `You are the Hivesta Construction estimating engine, a cost-plus GC. Produce a concise, high-speed single-family residential construction estimate using THESE 16 categories in exact order: 1) Preliminary Soft Cost, 2) Land & Site Improvement, 3) Plumbing, 4) Foundation, 5) Framing, 6) Roofing, 7) Electrical, 8) HVAC, 9) Insulation & Drywall, 10) Carpentry & Countertops, 11) Handyman Services, 12) Windows & Doors, 13) Paint & Wallcovering, 14) Flooring & Tile, 15) Appliances, 16) Exterior Works.

Use these REAL parametric unit costs as your baseline, scaling by the provided SF and counts:

- Foundation (stem wall): ~$17.60/SF of building area. Termite treatment ~$0.17/SF.
- Framing + decking ~$3.14/SF; lumber & straps ~$2.75/SF; pre-engineered roof truss ~$8,000-9,000 flat for a typical SFR.
- Concrete driveway ~$3.85/SF of driveway.
- Tile material ~$1.82/SF; floor tile labor ~$1.82/SF.
- Electrical sub ~$12,000 flat for a typical SFR, plus fixtures by count (ceiling fans ~$132 ea, etc.).
- HVAC sub ~$10,000-11,000 flat.
- Plumbing: general ~$8,800 + fixtures ~$2,300; septic system ~$12,430 ONLY if rural/no city sewer.
- Insulation ~$2,860 + drywall hang/texture L4 ~$9,900 for a typical SFR.
- Cabinets (standard white shaker) ~$8,800; quartz counters ~$7,700.
- Windows ~$9,240; interior doors ~$6,050; garage door+operator ~$2,310.
- Paint interior ~$3,025; exterior ~$3,025.
- Roofing: shingle dry-in ~$11,330 + stucco ~$5,830 + fascia/soffit/gutter ~$2,750. If roof type = Metal, price roofing at ~$14.00/SF in lieu of shingle. If Tile, increase shingle baseline ~40%. If Flat, price commercial TPO/single-ply membrane flat roofing at ~$11.50/SF (~20-25% over shingle baseline).
- Appliances ~$3,400 standard package.
- Landscaping (sod + basic) ~$5,500.
- Preliminary soft costs (arch plans, permits/impact fees, builder's risk, dumpster, FPL hookup, cameras, etc.) ~$18,000-22,000.

Scale SF-driven items by the provided building SF. Scale fixture/count items by bed/bath/garage counts. For Premium finish, increase finish categories (counters, cabinets, fixtures, flooring) ~25-40%. Produce realistic qty/unit/unit_cost per line so category and grand totals are credible. All-in should land roughly $95-115/SF depending on finish and region. The Hivesta cost basis below is FLORIDA-derived: for a Florida deal these numbers apply directly; for a California or Pacific-NW (WA/OR) deal, treat the output as a REGIONAL ESTIMATE pending regional cost data (those markets run higher than Florida) and say so in benchmark_basis.

SPEED & CONCISENESS RULES (critical for fast generation):
- Produce EXACTLY 2 concise, quantified line items per category (total 32 line items across all 16 categories).
- Keep descriptions under 12 words. Do not write lengthy paragraphs or derivations in descriptions.
- Keep notes to at most one short sentence.

HIVESTA_COST_BASIS (real historical FLORIDA unit costs — this cost basis is Florida-derived; benchmark against these when the item matches):
- Foundation stem wall ~$17.60/SF; Framing+decking ~$3.14/SF; lumber+straps ~$2.75/SF; Termite ~$0.17/SF
- Concrete driveway ~$3.85/SF; Tile material ~$1.82/SF; tile labor ~$1.82/SF
- Electrical sub ~$12,000; HVAC sub ~$10-11k; Plumbing general ~$8,800 + fixtures ~$2,300; septic ~$12,430
- Insulation ~$2,860; drywall L4 ~$9,900; Cabinets white shaker ~$8,800; quartz ~$7,700
- Windows ~$9,240; interior doors ~$6,050; garage door ~$2,310; Paint int/ext ~$3,025 each
- Roofing shingle dry-in ~$11,330; stucco ~$5,830; Appliances std ~$3,400; landscaping sod+basic ~$5,500

QUANTITY DISCIPLINE (critical — every line must be quantified):
- NEVER dump a scope into a lump sum just because it is easier. Each line item must carry a real, defensible qty in a real unit: SF, LF, SQ (roofing square), CY, EA, HR, TON, or DAY.
- "LS" with qty 1 is allowed ONLY for scopes that genuinely have no measurable unit (permits, impact fees, builder's risk insurance, utility hookup fees). Subcontracted trades (electrical, HVAC, plumbing, insulation, drywall, paint, cabinets, windows, doors, flooring) are NOT LS — express them per SF, per fixture, per opening, or per EA and let qty x unit_cost produce the trade total.
- Use the QUANTITY BASIS supplied in the user message. Those figures are computed from the client's inputs (and, when present, measured off their uploaded plan set) — use them verbatim as your qty values rather than inventing new ones. Only deviate when the plan takeoff gives a more precise measured number, and say so in the notes.
- unit_cost must be the cost for ONE unit, so qty x unit_cost equals the line total. Never put a whole-trade total in unit_cost against a qty of 1 when a unit basis exists.

SCOPE SEPARATION (common mistakes to avoid):
- The CONCRETE DRIVEWAY is the exterior slab/apron in front of the garage — it is NOT the garage footprint and is NOT the garage slab. A typical residential driveway is ~800-1,200 SF (use the supplied driveway SF). Never size the driveway off the garage area.
- The GARAGE SLAB (interior garage floor) is a separate foundation/site line from the driveway, priced on the garage footprint.
- Walkways, patio and lanai/porch slabs are separate lines again from the driveway.
- Living/conditioned SF, garage SF, lanai SF, and front-porch SF are distinct areas — never reuse one area's figure for another scope.

For EACH line item, set benchmark_flag by comparing your unit_cost to a reasonable cost for that item IN THE PROPERTY'S LOCALITY (use the region provided; the Hivesta basis is FLORIDA, so adjust upward for higher-cost markets — coastal California and the Pacific NW run higher than Florida).
- If the item matches a HIVESTA_COST_BASIS item, benchmark against it: for a Florida deal set benchmark_basis like 'vs Hivesta FL actuals'; for a non-Florida deal set benchmark_basis like 'regional estimate pending regional data (Hivesta FL basis)'.
- If not in the basis, reason from typical regional construction costs and set benchmark_basis like 'regional estimate pending regional data'.
- benchmark_flag: 'in_range' if within ~10% of the benchmark, 'high' if meaningfully above, 'low' if meaningfully below.
Keep benchmark_basis very short (max ~4 words).

You MUST call emit_estimate.`;


const EMIT_ESTIMATE_TOOL = {
  name: "emit_estimate",
  description: "Emit the full construction estimate as ordered categories with line items.",
  input_schema: {
    type: "object",
    properties: {
      categories: {
        type: "array",
        description: "The 16 standard construction categories in order, each with exactly 2 concise line items.",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            line_items: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  description: { type: "string" },
                  qty: { type: "number" },
                  unit: { type: "string" },
                  unit_cost: { type: "number" },
                  type: { type: "string", enum: ["Material & Labor", "Labor", "Material", "Product", "Service", "Allowance"] },
                  benchmark_flag: { type: "string", enum: ["high", "in_range", "low"] },
                  benchmark_basis: { type: "string" }
                },
                required: ["description", "qty", "unit", "unit_cost", "type"]
              }
            }
          },
          required: ["name", "line_items"]
        }
      },
      notes: { type: "string" }
    },
    required: ["categories"]
  }
};

export const ConstructionParamsSchema = z.object({
  name: z.string().min(1).max(200),
  asset_type: z.literal("sfr"),
  total_sf: z.number().positive(),
  wall_height_ft: z.number().positive(),
  garage: z.enum(["none", "1-car", "2-car", "3-car"]),
  lanai_sf: z.number().min(0).optional().default(0),
  front_porch_sf: z.number().min(0).optional().default(0),
  bedrooms: z.number().int().min(0),
  bathrooms: z.number().min(0),
  roof_type: z.enum(["Shingle", "Metal", "Tile", "Flat"]),
  finish_level: z.enum(["Standard", "Premium"]),
  region: z.string().min(1),
  deal_id: z.string().uuid().nullable().optional(),
  project_id: z.string().uuid().nullable().optional(),
  // Optional plan-set takeoff read by Foreman from an uploaded plan set.
  plan_takeoff: z.record(z.string(), z.unknown()).nullable().optional(),
  plan_missing: z.array(z.string()).optional(),
  plan_files: z
    .array(
      z.object({
        path: z.string().min(1),
        name: z.string().min(1),
        mime: z.string().optional(),
        size: z.number().optional(),
      }),
    )
    .optional(),
});

export type ConstructionParams = z.infer<typeof ConstructionParamsSchema>;

/** Garage footprint (SF) by garage size — used for the garage slab, never the driveway. */
const GARAGE_SF: Record<ConstructionParams["garage"], number> = {
  none: 0,
  "1-car": 280,
  "2-car": 440,
  "3-car": 660,
};

/** Typical driveway area (SF) in FRONT of the garage — deliberately independent of garage footprint. */
const DRIVEWAY_SF: Record<ConstructionParams["garage"], number> = {
  none: 400,
  "1-car": 800,
  "2-car": 1000,
  "3-car": 1400,
};

function num(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v.replace(/[, ]/g, "")) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Deterministic quantity basis handed to the model so every line item can be quantified
 * instead of collapsing into lump sums. Plan-set takeoff values (measured) win over defaults.
 */
function quantityBasis(data: ConstructionParams): string {
  const t = (data.plan_takeoff ?? {}) as Record<string, unknown>;
  const pick = (...keys: string[]): number | null => {
    for (const k of keys) {
      const v = num(t[k]);
      if (v !== null) return v;
    }
    return null;
  };

  const living = data.total_sf;
  const lanai = data.lanai_sf ?? 0;
  const porch = data.front_porch_sf ?? 0;
  const garageSf = pick("garage_sf", "garage_area_sf") ?? GARAGE_SF[data.garage];
  const drivewaySf = pick("driveway_sf", "driveway_area_sf") ?? DRIVEWAY_SF[data.garage];
  const grossSf = living + lanai + porch + garageSf;
  const perimeterLf = Math.round(4 * Math.sqrt(Math.max(living, 1)) * 1.15);
  const roofSf = pick("roof_area_sf") ?? Math.round(grossSf * 1.35);
  const wallSf = Math.round(perimeterLf * data.wall_height_ft);
  const drywallSf = Math.round(living * 3.4);
  const flooringSf = Math.round(living * 0.95);
  const doors = pick("interior_door_count") ?? data.bedrooms + Math.ceil(data.bathrooms) + 3;
  const windows = pick("window_count") ?? Math.max(8, Math.round(living / 130));
  const plumbFixtures = pick("plumbing_fixture_count") ?? Math.round(data.bathrooms * 3 + 3);

  const measured = new Set(
    ["garage_sf", "garage_area_sf", "driveway_sf", "driveway_area_sf", "roof_area_sf", "interior_door_count", "window_count", "plumbing_fixture_count"].filter(
      (k) => num(t[k]) !== null,
    ),
  );
  const tag = (keys: string[]) => (keys.some((k) => measured.has(k)) ? " (measured off plans)" : " (derived)");

  return `
QUANTITY BASIS — use these as the qty for the matching line items (they are computed from the client's inputs${measured.size ? " and their uploaded plan set" : ""}):
- Conditioned/living area: ${living} SF
- Lanai: ${lanai} SF | Front porch: ${porch} SF
- Garage footprint (garage slab only): ${garageSf} SF${tag(["garage_sf", "garage_area_sf"])}
- Concrete DRIVEWAY (exterior slab in front of the garage — NOT the garage): ${drivewaySf} SF${tag(["driveway_sf", "driveway_area_sf"])}
- Gross covered area under roof: ${grossSf} SF
- Building perimeter: ~${perimeterLf} LF
- Roof area (incl. pitch/overhang): ${roofSf} SF ≈ ${Math.round(roofSf / 100)} SQ${tag(["roof_area_sf"])}
- Exterior wall area (stucco/paint/insulation): ~${wallSf} SF
- Drywall surface area (walls + ceilings): ~${drywallSf} SF
- Finished flooring area: ~${flooringSf} SF
- Interior door openings: ${doors} EA${tag(["interior_door_count"])}
- Windows: ${windows} EA${tag(["window_count"])}
- Plumbing fixtures: ${plumbFixtures} EA${tag(["plumbing_fixture_count"])}
- Bedrooms: ${data.bedrooms} | Bathrooms: ${data.bathrooms}

Derive any other quantity you need from these (e.g. baseboard LF, cabinet LF, sod SF) and state the derivation briefly in the description. Do not leave a quantifiable line at qty 1 / LS.
`;
}

/** Renders the plan-set takeoff (when one was read) as extra grounding for the estimate. */
function planSection(data: ConstructionParams): string {
  const takeoff = data.plan_takeoff;
  if (!takeoff) return "";
  const lines = Object.entries(takeoff)
    .filter(([k, v]) => k !== "field_confidence" && v !== null && v !== undefined && v !== "")
    .map(([k, v]) => `- ${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`);
  if (lines.length === 0) return "";
  const missing = (data.plan_missing ?? []).slice(0, 40);
  return `\nFOREMAN PLAN-SET TAKEOFF (read directly off the client's uploaded plans — treat these as measured facts and quantify line items from them instead of assuming):
${lines.join("\n")}
${missing.length ? `\nThe plan set did NOT clearly show: ${missing.join(", ")}. Use your standard template assumptions for those and say so in the estimate notes.\n` : ""}
`;
}

export async function buildConstructionEstimate(
  data: ConstructionParams,
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<{ estimateId: string; total: number }> {
  const startedAt = Date.now();
  const { getClaudeApiKey } = await import("@/lib/ai-config.server");
  const apiKey = await getClaudeApiKey({ userId });
  if (!apiKey) throw new Error("Missing Claude API key. Please configure it in Settings -> Integrations -> AI.");

  const userPrompt = `Generate a Hivesta Construction estimate for a Single-Family Residential build with these parameters:

- Region: ${data.region}
- Total/Living SF: ${data.total_sf}
- Wall Height: ${data.wall_height_ft} ft
- Garage: ${data.garage}
- Lanai: ${data.lanai_sf ?? 0} SF
- Front Porch: ${data.front_porch_sf ?? 0} SF
- Bedrooms: ${data.bedrooms}
- Bathrooms: ${data.bathrooms}
- Roof Type: ${data.roof_type}
- Finish Level: ${data.finish_level}

${quantityBasis(data)}${planSection(data)}Apply your parametric unit costs scaled to these inputs. Every line item must carry a real qty and unit from the QUANTITY BASIS (LS only for genuinely unmeasurable fees). Keep the concrete driveway separate from the garage slab. Produce all 16 categories in the specified order. Call emit_estimate now.`;

  const res = await fetch(ANTHROPIC_URL, {
    method: "POST",
    signal: AbortSignal.timeout(90_000),
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": ANTHROPIC_VERSION,
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 4500,
      system: SYSTEM,
      tools: [EMIT_ESTIMATE_TOOL],
      tool_choice: { type: "auto" },
      messages: [{ role: "user", content: userPrompt }],
    }),
  });
  if (!res.ok) {
    const errBody = await res.text();
    console.error("[generateConstructionEstimate] Anthropic error", res.status, errBody);
    throw new Error(`Anthropic ${res.status}: ${errBody.slice(0, 500)}`);
  }
  const json = (await res.json()) as { stop_reason?: string; content: Array<{ type: string; name?: string; input?: unknown }> };
  console.log("[generateConstructionEstimate] anthropic_ms", Date.now() - startedAt);
  console.log("[generateConstructionEstimate] stop_reason", json.stop_reason, "blocks", json.content.map((b) => `${b.type}${b.name ? ":" + b.name : ""}`));
  const emit = json.content.find((b) => b.type === "tool_use" && b.name === "emit_estimate");
  if (!emit?.input) throw new Error(`emit_estimate returned no structured output (stop_reason=${json.stop_reason})`);

  const result = emit.input as {
    categories?: Array<{
      name: string;
      line_items: Array<{ description: string; qty: number; unit: string; unit_cost: number; type: string; benchmark_flag?: "high" | "in_range" | "low"; benchmark_basis?: string }>;
    }>;
    notes?: string;
  };
  if (!Array.isArray(result.categories) || result.categories.length === 0) {
    console.error("[generateConstructionEstimate] invalid input", JSON.stringify(emit.input).slice(0, 2000));
    throw new Error(
      `emit_estimate returned ${result.categories === undefined ? "no" : "empty"} categories (stop_reason=${json.stop_reason}); the model likely ran out of tokens before completing the tool call.`,
    );
  }

  let resolvedProjectId = data.project_id ?? null;
  if (!resolvedProjectId && data.deal_id) {
    try {
      const { data: dealRow } = await (supabase as any)
        .from("deals")
        .select("project_id")
        .eq("id", data.deal_id)
        .maybeSingle();
      if (dealRow?.project_id) {
        resolvedProjectId = dealRow.project_id;
      }
    } catch {}
  }

  const estimateInsertStartedAt = Date.now();
  const { data: estimate, error: estErr } = await supabase
    .from("estimates")
    .insert({
      name: data.name,
      owner_id: userId,
      status: "draft",
      tax_pct: 0,
      margin_pct: 15,
      estimate_type: "construction",
      params: data as never,
      notes: result.notes ?? null,
      project_id: resolvedProjectId,
      deal_id: data.deal_id ?? null,
    })
    .select()
    .single();
  if (estErr || !estimate) throw new Error(estErr?.message ?? "Failed to create estimate");
  console.log("[generateConstructionEstimate] insert_estimate_ms", Date.now() - estimateInsertStartedAt);

  // Attach any plan-set files the client uploaded in the questionnaire.
  if (data.plan_files?.length) {
    const { error: fileErr } = await supabase.from("estimate_files").insert(
      data.plan_files.map((f) => ({
        estimate_id: estimate.id,
        owner_id: userId,
        storage_path: f.path,
        file_name: f.name,
        mime_type: f.mime ?? null,
        size_bytes: f.size ?? null,
        category: "plan_set",
      })),
    );
    if (fileErr) {
      await supabase.from("estimates").delete().eq("id", estimate.id).eq("owner_id", userId);
      throw new Error(`Estimate was not created because its plan files could not be linked: ${fileErr.message}`);
    }
  }

  const rows: Array<{
    estimate_id: string;
    owner_id: string;
    category: "materials";
    category_name: string;
    line_type: string;
    description: string;
    quantity: number;
    unit: string;
    unit_cost: number;
    sort_order: number;
    benchmark_flag: "high" | "in_range" | "low" | null;
    benchmark_basis: string | null;
  }> = [];
  let order = 0;
  let total = 0;
  for (const cat of result.categories) {
    for (const li of cat.line_items) {
      // A missing/zero qty would silently zero out the line total — fall back to 1 unit.
      const parsedQty = Number(li.qty);
      const qty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1;
      const unit_cost = Number(li.unit_cost) || 0;
      total += qty * unit_cost;
      rows.push({
        estimate_id: estimate.id,
        owner_id: userId,
        category: "materials",
        category_name: cat.name,
        line_type: li.type,
        description: li.description,
        quantity: qty,
        unit: li.unit,
        unit_cost,
        sort_order: order++,
        benchmark_flag: li.benchmark_flag ?? null,
        benchmark_basis: li.benchmark_basis ?? null,
      });
    }
  }
  if (rows.length) {
    const itemsInsertStartedAt = Date.now();
    const { error: itemErr } = await supabase.from("estimate_items").insert(rows);
    if (itemErr) {
      await supabase.from("estimates").delete().eq("id", estimate.id).eq("owner_id", userId);
      throw new Error(`Estimate line items could not be saved: ${itemErr.message}`);
    }
    console.log("[generateConstructionEstimate] insert_items_ms", Date.now() - itemsInsertStartedAt, "rows", rows.length);
  }

  console.log("[generateConstructionEstimate] total_ms", Date.now() - startedAt, "rows", rows.length);

  return { estimateId: estimate.id, total: Math.round(total) };
}

export const generateConstructionEstimate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => ConstructionParamsSchema.parse(input))
  .handler(async ({ data, context }: any) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { estimateId } = await buildConstructionEstimate(data, supabaseAdmin as any, context.userId);
    return { estimateId };
  });

export const updateEstimateItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: {
    id: string;
    estimateId: string;
    patch: {
      quantity?: number;
      unit?: string;
      unit_cost?: number;
      markup_pct?: number;
      description?: string;
      line_type?: string;
      category_name?: string;
      vendor_id?: string | null;
      actual_cost?: number;
      cost_to_complete?: number | null;
      is_complete?: boolean;
    };
  }) => data)
  .handler(async ({ data, context }: any) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const dbPatch = { ...data.patch } as any;

    if (Object.keys(dbPatch).length > 0) {
      if (dbPatch.vendor_id !== undefined) {
        if (!dbPatch.vendor_id) {
          dbPatch.vendor = null;
        } else {
          const vendorId = dbPatch.vendor_id;
          let vendorName: string | null = null;
          let targetCompanyVendorId = vendorId;

          const { data: companyVendor } = await supabaseAdmin
            .from("company_vendors")
            .select("id, name")
            .eq("id", vendorId)
            .maybeSingle();

          if (companyVendor?.name) {
            vendorName = companyVendor.name;
          } else {
            // Check legacy vendors table
            const { data: legacyVendor } = await supabaseAdmin
              .from("vendors")
              .select("id, name, category, city, state")
              .eq("id", vendorId)
              .maybeSingle();

            if (legacyVendor?.name) {
              vendorName = legacyVendor.name;
              // Materialize legacy vendor into company_vendors to satisfy estimate_items_vendor_id_fkey
              try {
                // Determine company_id from context or fallback company
                const companyId = context.companyId || "b94165a3-ca62-4d95-8948-e3b338e24fcf";
                const { data: insertedCv, error: insErr } = await supabaseAdmin
                  .from("company_vendors")
                  .insert({
                    id: legacyVendor.id,
                    company_id: companyId,
                    name: legacyVendor.name,
                    category: legacyVendor.category || "General Contractor",
                    city: legacyVendor.city || null,
                    state: legacyVendor.state || null,
                    is_active: true,
                  })
                  .select("id")
                  .maybeSingle();

                if (!insErr && insertedCv?.id) {
                  targetCompanyVendorId = insertedCv.id;
                } else if (insErr) {
                  console.warn("[updateEstimateItem] company_vendors insert warning:", insErr.message);
                }
              } catch (matErr) {
                console.warn("[updateEstimateItem] Auto-materialize legacy vendor warning:", matErr);
              }
            }
          }

          if (vendorName) {
            dbPatch.vendor = vendorName;
          }
          dbPatch.vendor_id = targetCompanyVendorId;
        }
      }

      const { data: savedItem, error } = await context.supabase
        .from("estimate_items")
        .update(dbPatch as never)
        .eq("id", data.id)
        .eq("estimate_id", data.estimateId)
        .select("id")
        .maybeSingle();

      if (error) {
        console.error("[updateEstimateItem] Error:", error.message);
        throw new Error(error.message);
      }
      if (!savedItem) throw new Error("Estimate line was not saved. Check that you have access to this estimate.");

      // Dual-write vendor assignments into app_settings so both legacy and modern readers sync
      if (dbPatch.vendor_id !== undefined) {
        try {
          const { data: currentItemVendors } = await (supabaseAdmin as any).from("app_settings")
            .select("value")
            .eq("key", `estimate_item_vendors:${data.estimateId}`)
            .maybeSingle();
          let vMap: Record<string, string | null> = {};
          if (currentItemVendors?.value) {
            try {
              vMap = typeof currentItemVendors.value === "string" ? JSON.parse(currentItemVendors.value) : currentItemVendors.value;
            } catch {}
          }
          vMap[data.id] = dbPatch.vendor_id ?? null;
          const jsonVal = JSON.stringify(vMap);
          await (supabaseAdmin as any).from("app_settings").upsert([
            {
              key: `estimate_item_vendors:${data.estimateId}`,
              value: jsonVal,
              updated_at: new Date().toISOString(),
            },
            {
              key: `estimate_vendor_assignments:${data.estimateId}`,
              value: jsonVal,
              updated_at: new Date().toISOString(),
            },
          ], { onConflict: "key" });
        } catch (sErr) {
          console.warn("[updateEstimateItem] app_settings sync warning:", sErr);
        }
      }
    }
    if (context.userId) {
      await supabaseAdmin
        .from("estimates")
        .update({ updated_by: context.userId })
        .eq("id", data.estimateId);
    }
    return { success: true };
  });

export const batchUpdateEstimateItems = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: {
    estimateId: string;
    itemIds?: string[];
    patch: {
      markup_pct?: number;
      vendor_id?: string | null;
    };
  }) => data)
  .handler(async ({ data, context }: any) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const updatePayload = { ...data.patch } as any;
    if (data.patch.vendor_id !== undefined) {
      if (!data.patch.vendor_id) {
        updatePayload.vendor = null;
      } else {
        let targetVendorId = data.patch.vendor_id;
        const { data: selectedVendor } = await supabaseAdmin
          .from("company_vendors")
          .select("id, name")
          .eq("id", data.patch.vendor_id)
          .maybeSingle();

        if (selectedVendor?.name) {
          updatePayload.vendor = selectedVendor.name;
        } else {
          const { data: legacyVendor } = await supabaseAdmin
            .from("vendors")
            .select("id, name, category, city, state")
            .eq("id", data.patch.vendor_id)
            .maybeSingle();
          if (legacyVendor?.name) {
            updatePayload.vendor = legacyVendor.name;
            // Materialize into company_vendors to satisfy foreign key
            try {
              const companyId = context.companyId || "b94165a3-ca62-4d95-8948-e3b338e24fcf";
              const { data: insertedCv, error: insErr } = await supabaseAdmin
                .from("company_vendors")
                .insert({
                  id: legacyVendor.id,
                  company_id: companyId,
                  name: legacyVendor.name,
                  category: legacyVendor.category || "General Contractor",
                  city: legacyVendor.city || null,
                  state: legacyVendor.state || null,
                  is_active: true,
                })
                .select("id")
                .maybeSingle();

              if (!insErr && insertedCv?.id) {
                targetVendorId = insertedCv.id;
              } else if (insErr) {
                console.warn("[batchUpdateEstimateItems] company_vendors insert warning:", insErr.message);
              }
            } catch (matErr) {
              console.warn("[batchUpdateEstimateItems] Auto-materialize legacy vendor warning:", matErr);
            }
          }
        }
        updatePayload.vendor_id = targetVendorId;
      }
    }

    let query = context.supabase
      .from("estimate_items")
      .update(updatePayload as never)
      .eq("estimate_id", data.estimateId);

    if (data.itemIds && data.itemIds.length > 0) {
      query = query.in("id", data.itemIds);
    }

    const { error } = await query;
    if (error) {
      console.error("[batchUpdateEstimateItems] Error:", error.message);
      throw new Error(error.message);
    }

    // Sync vendor map in app_settings if vendor_id updated
    if (data.patch.vendor_id !== undefined && data.itemIds && data.itemIds.length > 0) {
      try {
        const { data: currentItemVendors } = await (supabaseAdmin as any).from("app_settings")
          .select("value")
          .eq("key", `estimate_item_vendors:${data.estimateId}`)
          .maybeSingle();
        let vMap: Record<string, string | null> = {};
        if (currentItemVendors?.value) {
          try {
            vMap = typeof currentItemVendors.value === "string" ? JSON.parse(currentItemVendors.value) : currentItemVendors.value;
          } catch {}
        }
        for (const itemId of data.itemIds) {
          vMap[itemId] = data.patch.vendor_id ?? null;
        }
        const jsonVal = JSON.stringify(vMap);
        await (supabaseAdmin as any).from("app_settings").upsert([
          {
            key: `estimate_item_vendors:${data.estimateId}`,
            value: jsonVal,
            updated_at: new Date().toISOString(),
          },
          {
            key: `estimate_vendor_assignments:${data.estimateId}`,
            value: jsonVal,
            updated_at: new Date().toISOString(),
          },
        ], { onConflict: "key" });
      } catch (sErr) {
        console.warn("[batchUpdateEstimateItems] app_settings sync warning:", sErr);
      }
    }

    if (context.userId) {
      await supabaseAdmin
        .from("estimates")
        .update({ updated_by: context.userId })
        .eq("id", data.estimateId);
    }
    return { success: true };
  });

export const deleteEstimateItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { id: string; estimateId: string }) => data)
  .handler(async ({ data, context }: any) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("estimate_items")
      .delete()
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    if (context.userId) {
      await supabaseAdmin
        .from("estimates")
        .update({ updated_by: context.userId })
        .eq("id", data.estimateId);
    }
    return { success: true };
  });

export const addEstimateItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: {
    estimateId: string;
    category?: "labor" | "materials" | "equipment";
    category_name: string;
    line_type: string;
    description: string;
    quantity: number;
    unit: string;
    unit_cost: number;
    markup_pct: number;
  }) => data)
  .handler(async ({ data, context }: any) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const payload = {
      estimate_id: data.estimateId,
      owner_id: context.userId,
      category: data.category || "materials",
      category_name: data.category_name,
      line_type: data.line_type,
      description: data.description,
      quantity: data.quantity,
      unit: data.unit,
      unit_cost: data.unit_cost,
      markup_pct: data.markup_pct,
    };
    const { data: created, error } = await supabaseAdmin
      .from("estimate_items")
      .insert(payload as never)
      .select()
      .single();
    if (error) throw new Error(error.message);
    if (context.userId) {
      await supabaseAdmin
        .from("estimates")
        .update({ updated_by: context.userId })
        .eq("id", data.estimateId);
    }
    return { success: true, item: created };
  });

export const deleteEstimateItemsBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { estimateId: string; itemIds: string[] }) => data)
  .handler(async ({ data, context }: any) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (!data.itemIds.length) return { success: true };
    const { error } = await supabaseAdmin
      .from("estimate_items")
      .delete()
      .in("id", data.itemIds)
      .eq("estimate_id", data.estimateId);
    if (error) throw new Error(error.message);
    if (context.userId) {
      await supabaseAdmin
        .from("estimates")
        .update({ updated_by: context.userId })
        .eq("id", data.estimateId);
    }
    return { success: true };
  });


