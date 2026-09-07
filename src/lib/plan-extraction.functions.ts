import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MODEL } from "@/lib/ai-model";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

/** Minimum model confidence before a value is trusted enough to auto-fill the questionnaire. */
export const PLAN_CONFIDENCE_THRESHOLD = 0.9;

const num = { type: ["number", "null"] } as const;
const str = { type: ["string", "null"] } as const;

const TAKEOFF_TOOL = {
  name: "emit_plan_takeoff",
  description:
    "Emit the quantities and construction attributes read off the uploaded plan set. Every field is nullable — return null when the plan set does not clearly show it.",
  input_schema: {
    type: "object",
    properties: {
      living_sf: { ...num, description: "Heated/cooled living area in SF." },
      total_sf: { ...num, description: "Total area under roof in SF (living + garage + covered areas)." },
      lot_size_sf: { ...num, description: "Lot size in SF, usually from the survey sheet." },
      wall_height_ft: { ...num, description: "Typical exterior wall / plate height in feet." },
      exterior_wall_lf: { ...num, description: "Total exterior wall length (perimeter) in linear feet." },
      interior_wall_lf: { ...num, description: "Total interior partition wall length in linear feet." },
      elevations: {
        type: "array",
        description: "Elevation views present in the set (e.g. 'Front', 'Rear', 'Left', 'Right') with any noted height.",
        items: { type: "string" },
      },
      foundation_type: { ...str, description: "One of: slab, stem_wall, raised." },
      framing_type: { ...str, description: "One of: lumber, metal." },
      exterior_construction: { ...str, description: "One of: frame, block." },
      lanai_sf: num,
      front_porch_sf: num,
      bedrooms: num,
      bathrooms: num,
      windows_count: { ...num, description: "Exterior windows." },
      exterior_doors_count: { ...num, description: "Exterior swing doors, excluding sliding glass doors." },
      sliding_glass_doors_count: num,
      interior_doors_count: num,
      interior_closets_count: num,
      ceiling_fans_count: { ...num, description: "From the electrical sheet, if present." },
      chandeliers_count: num,
      light_fixtures_count: num,
      bathtubs_count: num,
      showers_count: num,
      toilets_count: num,
      flooring_sf: { ...num, description: "Total finished floor area, assuming one flooring material throughout." },
      flooring_material: { ...str, description: "Single flooring material assumed throughout the home." },
      roof_type: { ...str, description: "One of: Shingle, Tile, Metal." },
      garage: { ...str, description: "One of: none, 1-car, 2-car, 3-car." },
      field_confidence: {
        type: "object",
        description:
          "Confidence 0-1 for EVERY field you returned a non-null value for, keyed by the exact field name. Only use >= 0.9 when the plan set states or dimensions it clearly.",
        additionalProperties: { type: "number" },
      },
      sheets_seen: {
        type: "array",
        description: "Short list of the plan sheets you could read (e.g. 'Floor plan', 'Electrical', 'Survey').",
        items: { type: "string" },
      },
      notes: { ...str, description: "One short sentence on the overall completeness of the set." },
    },
    required: ["field_confidence"],
  },
} as const;

const SYSTEM = `You are Foreman, a construction takeoff reader for BuildOS.

You are given a residential plan set (PDF sheets and/or images: floor plans, elevations, foundation plan, electrical plan, survey).
Read ONLY what the uploaded documents show. Never browse the web. Never infer a number from typical practice — if the sheet does not
show it, return null for that field and omit it from field_confidence.

Rules:
- Count fixtures, doors, windows, fans and lights from the plan symbols and schedules, not from assumptions.
- Assume ONE flooring material throughout the home; report the finished floor area as flooring_sf.
- Lot size comes from the survey sheet only.
- Report an honest confidence per field. Use >= 0.9 only when the sheet states or clearly dimensions the value; a partial or
  ambiguous read must be below 0.9 so the platform falls back to its template value.
- You MUST call emit_plan_takeoff exactly once.`;

const FileInput = z.object({
  path: z.string().min(1),
  name: z.string().min(1),
  mime: z.string().min(1),
});

const ExtractInput = z.object({
  files: z.array(FileInput).min(1).max(8),
});

export type PlanTakeoffValue = string | number | boolean | null | string[] | Record<string, number> | undefined;

export type PlanTakeoff = {
  [key: string]: PlanTakeoffValue;
  field_confidence?: Record<string, number>;
  sheets_seen?: string[];
  notes?: string | null;
};

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"]);

function toBase64(buf: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) {
    binary += String.fromCharCode(...buf.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export const extractPlanSet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => ExtractInput.parse(input))
  .handler(async ({ data, context }) => {
    const { getClaudeApiKey } = await import("@/lib/ai-config.server");
    const apiKey = await getClaudeApiKey({ userId: context.userId });
    if (!apiKey) throw new Error("Missing Claude API key. Please configure it in Settings -> Integrations -> AI.");

    const content: Array<Record<string, unknown>> = [];
    for (const f of data.files) {
      const { data: blob, error } = await context.supabase.storage.from("estimate-files").download(f.path);
      if (error || !blob) throw new Error(`Could not read ${f.name}: ${error?.message ?? "missing file"}`);
      const b64 = toBase64(new Uint8Array(await blob.arrayBuffer()));
      const mime = f.mime || (f.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/png");
      if (IMAGE_TYPES.has(mime)) {
        content.push({
          type: "image",
          source: { type: "base64", media_type: mime === "image/jpg" ? "image/jpeg" : mime, data: b64 },
        });
      } else {
        content.push({
          type: "document",
          source: { type: "base64", media_type: "application/pdf", data: b64 },
        });
      }
      content.push({ type: "text", text: `Sheet source: ${f.name}` });
    }
    content.push({
      type: "text",
      text: "Perform the takeoff on this plan set and call emit_plan_takeoff. Return null for anything the set does not clearly show.",
    });

    const res = await fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 4096,
        system: SYSTEM,
        tools: [TAKEOFF_TOOL],
        tool_choice: { type: "tool", name: TAKEOFF_TOOL.name },
        messages: [{ role: "user", content }],
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      console.error("[extractPlanSet] Anthropic error", res.status, body.slice(0, 500));
      throw new Error(`Plan analysis failed (${res.status}). Try again or continue without the plan set.`);
    }
    const json = (await res.json()) as {
      stop_reason?: string;
      content: Array<{ type: string; name?: string; input?: unknown }>;
    };
    const emit = json.content.find((b) => b.type === "tool_use" && b.name === TAKEOFF_TOOL.name);
    if (!emit?.input) {
      console.error("[extractPlanSet] no tool call", json.stop_reason);
      throw new Error("Foreman could not read this plan set. You can still generate the template estimate.");
    }
    return { takeoff: emit.input as PlanTakeoff };
  });

/** Field labels used in the UI and in the "couldn't extract" message. */
export const PLAN_FIELD_LABELS: Record<string, string> = {
  living_sf: "Living square feet",
  total_sf: "Total square feet",
  lot_size_sf: "Lot size (survey)",
  wall_height_ft: "Wall height",
  exterior_wall_lf: "Exterior wall length",
  interior_wall_lf: "Interior wall length",
  elevations: "Elevations",
  foundation_type: "Foundation type",
  framing_type: "Framing type",
  exterior_construction: "Exterior construction",
  lanai_sf: "Lanai area",
  front_porch_sf: "Front porch area",
  bedrooms: "Bedrooms",
  bathrooms: "Bathrooms",
  windows_count: "Windows",
  exterior_doors_count: "Exterior doors",
  sliding_glass_doors_count: "Sliding glass doors",
  interior_doors_count: "Interior doors",
  interior_closets_count: "Interior closets",
  ceiling_fans_count: "Ceiling fans",
  chandeliers_count: "Chandeliers",
  light_fixtures_count: "Light fixtures",
  bathtubs_count: "Bathtubs",
  showers_count: "Showers",
  toilets_count: "Toilets",
  flooring_sf: "Flooring square feet",
  flooring_material: "Flooring material",
  roof_type: "Roof type",
  garage: "Garage",
};

/** Split a takeoff into confidently-read values and everything Foreman could not confirm. */
export function splitTakeoff(takeoff: PlanTakeoff) {
  const conf = takeoff.field_confidence ?? {};
  const confident: Record<string, PlanTakeoffValue> = {};
  const missing: string[] = [];
  for (const key of Object.keys(PLAN_FIELD_LABELS)) {
    const value = takeoff[key];
    const empty = value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0);
    if (!empty && (conf[key] ?? 0) >= PLAN_CONFIDENCE_THRESHOLD) confident[key] = value;
    else missing.push(PLAN_FIELD_LABELS[key]);
  }
  return { confident, missing };
}
