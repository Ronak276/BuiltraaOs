import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { MODEL } from "@/lib/ai-model";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

const SCHEDULE_TOOL = {
  name: "emit_schedule",
  description:
    "Emit a phased single-family-home construction schedule with build, material_order, inspection, and milestone tasks.",
  input_schema: {
    type: "object",
    properties: {
      tasks: {
        type: "array",
        items: {
          type: "object",
          properties: {
            phase: { type: "string", description: "Phase label, e.g. SITE PREP" },
            name: { type: "string", description: "Short task name" },
            task_type: {
              type: "string",
              enum: ["build", "material_order", "inspection", "milestone"],
            },
            duration_days: { type: "number" },
            depends_on_name: {
              type: ["string", "null"],
              description: "Name of the predecessor task this depends on, or null",
            },
          },
          required: ["phase", "name", "task_type", "duration_days", "depends_on_name"],
        },
      },
      property_summary: {
        type: "string",
        description:
          "One or two sentences describing the property this schedule was built for (type, units, square footage, stories, key structural notes).",
      },
    },
    required: ["tasks", "property_summary"],
  },
} as const;

const SYSTEM_PROMPT = `You are the Hivesta Construction scheduling engine. Produce a comprehensive, realistic residential construction schedule spanning from RAW LAND to CERTIFICATE OF OCCUPANCY (CO).

You must emit FOUR task types:
- "build": Construction activities on site.
- "material_order": Procurement tasks for long-lead items (e.g. trusses, framing lumber, windows, doors, mechanical equipment) placed AHEAD of the work that needs them.
- "inspection": Municipal or engineering inspections gating the next phase.
- "milestone": Phased draw requests (Mobilization Draw, Foundation Complete Draw, Dry-In Draw, Drywall Complete Draw, Final Closeout Draw) and the Certificate of Occupancy (CO) Issued marker.

Standard Phased Sequence:
1. PRE-CONSTRUCTION & PERMITTING: Survey & Geotech, Builder's Risk Insurance, Permit Plan Review & Issuance, Mobilization Draw Request (milestone).
2. SITE PREP (Raw Land to Pad): Raw land clearing & tree grubbing, silt fence & erosion control, house pad dirt fill & compaction, compaction test (inspection).
3. FOUNDATION: Footing excavation, underground plumbing rough-in & inspection, slab formwork & pour, curing, foundation & slab inspection, Foundation Complete Draw Request (milestone).
4. FRAMING: Material order for trusses & lumber (material_order ~10-14 days before hanging), exterior/interior framing, tie beams, truss erection, roof sheathing, framing & tie-down inspection.
5. DRY-IN & ROOFING: Material order for windows & exterior doors (material_order ~14 days before install), peel-and-stick underlayment, window & door install, dry-in & flashing inspection, Dry-In Milestone Draw Request (milestone).
6. MEP ROUGH-IN: Plumbing top-out, electrical rough, HVAC ductwork & equipment rough, rough combo inspection.
7. INSULATION & DRYWALL: Batt/spray foam insulation, insulation inspection, drywall hang, tape & sand, Drywall Complete Draw Request (milestone).
8. INTERIOR FINISHES: Trim & interior doors, primer & paint, cabinets & countertops, tile & flooring, plumbing & electrical trim-out.
9. EXTERIOR & FLATWORK: Roof shingle/metal installation, exterior siding/stucco & paint, concrete driveway/walkway flatwork, final grading & sod.
10. CLOSEOUT & CO: Final MEP inspections, final building inspection, Certificate of Occupancy (CO) Issued (milestone), Final Closeout Draw Request (milestone).

Rules:
- Long-lead material_order tasks must START earlier than the build task they supply.
- Use depends_on_name to chain tasks chronologically.
- Typical SFR runs ~5-8 months. You MUST call emit_schedule.`;

type ModelTask = {
  phase: string;
  name: string;
  task_type: "build" | "material_order" | "inspection" | "milestone";
  duration_days: number;
  depends_on_name: string | null;
};

type ScheduledTask = ModelTask & {
  start_date: string; // YYYY-MM-DD
  end_date: string;   // YYYY-MM-DD
  sort_order: number;
  depends_on_index: number | null;
};

function isWeekend(d: Date): boolean {
  const day = d.getUTCDay();
  return day === 0 || day === 6;
}

function nextWorkday(iso: string): string {
  const d = new Date(iso + "T00:00:00Z");
  while (isWeekend(d)) {
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return d.toISOString().slice(0, 10);
}

function addWorkdays(iso: string, days: number): string {
  const d = new Date(iso + "T00:00:00Z");
  if (days === 0) return nextWorkday(iso);
  const step = days > 0 ? 1 : -1;
  let remaining = Math.abs(days);
  while (remaining > 0) {
    d.setUTCDate(d.getUTCDate() + step);
    if (!isWeekend(d)) {
      remaining--;
    }
  }
  return d.toISOString().slice(0, 10);
}

function addDays(iso: string, days: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function getFallbackConstructionScheduleTasks(): ModelTask[] {
  return [
    // PRE-CONSTRUCTION & PERMITTING
    { phase: "PRE-CONSTRUCTION", name: "Boundary Survey & Soil Borings", task_type: "build", duration_days: 4, depends_on_name: null },
    { phase: "PRE-CONSTRUCTION", name: "Builder's Risk Insurance Placement", task_type: "build", duration_days: 2, depends_on_name: "Boundary Survey & Soil Borings" },
    { phase: "PRE-CONSTRUCTION", name: "Building Permit Plan Review & Issuance", task_type: "build", duration_days: 10, depends_on_name: "Builder's Risk Insurance Placement" },
    { phase: "PRE-CONSTRUCTION", name: "Mobilization & Deposit Draw Request", task_type: "milestone", duration_days: 1, depends_on_name: "Building Permit Plan Review & Issuance" },

    // SITE PREP (Raw land to pad)
    { phase: "SITE PREP", name: "Raw Land Clearing & Tree Grubbing", task_type: "build", duration_days: 4, depends_on_name: "Mobilization & Deposit Draw Request" },
    { phase: "SITE PREP", name: "Silt Fence & Erosion Control Installation", task_type: "build", duration_days: 2, depends_on_name: "Raw Land Clearing & Tree Grubbing" },
    { phase: "SITE PREP", name: "Dirt Fill Import & House Pad Compaction", task_type: "build", duration_days: 5, depends_on_name: "Silt Fence & Erosion Control Installation" },
    { phase: "SITE PREP", name: "Compaction Test & Soil Bearing Inspection", task_type: "inspection", duration_days: 1, depends_on_name: "Dirt Fill Import & House Pad Compaction" },

    // FOUNDATION
    { phase: "FOUNDATION", name: "Footing Excavation & Trenching", task_type: "build", duration_days: 3, depends_on_name: "Compaction Test & Soil Bearing Inspection" },
    { phase: "FOUNDATION", name: "Under-Slab Plumbing Groundwork", task_type: "build", duration_days: 4, depends_on_name: "Footing Excavation & Trenching" },
    { phase: "FOUNDATION", name: "Under-Slab Plumbing Inspection", task_type: "inspection", duration_days: 1, depends_on_name: "Under-Slab Plumbing Groundwork" },
    { phase: "FOUNDATION", name: "Monolithic Concrete Slab Pour & Cure", task_type: "build", duration_days: 5, depends_on_name: "Under-Slab Plumbing Inspection" },
    { phase: "FOUNDATION", name: "Foundation & Slab Inspection", task_type: "inspection", duration_days: 1, depends_on_name: "Monolithic Concrete Slab Pour & Cure" },
    { phase: "FOUNDATION", name: "Foundation Milestone Draw Request", task_type: "milestone", duration_days: 1, depends_on_name: "Foundation & Slab Inspection" },

    // FRAMING
    { phase: "FRAMING", name: "Material Order: Trusses & Framing Lumber", task_type: "material_order", duration_days: 12, depends_on_name: "Exterior & Interior Wall Framing" },
    { phase: "FRAMING", name: "Exterior & Interior Wall Framing", task_type: "build", duration_days: 8, depends_on_name: "Foundation Milestone Draw Request" },
    { phase: "FRAMING", name: "Wall Sheathing, Lintels & Strapping", task_type: "build", duration_days: 4, depends_on_name: "Exterior & Interior Wall Framing" },
    { phase: "FRAMING", name: "Truss Delivery & Crane Erection", task_type: "build", duration_days: 3, depends_on_name: "Wall Sheathing, Lintels & Strapping" },
    { phase: "FRAMING", name: "Roof Deck Sheathing & Tie-Downs", task_type: "build", duration_days: 4, depends_on_name: "Truss Delivery & Crane Erection" },
    { phase: "FRAMING", name: "Framing & Roof Tie-Down Inspection", task_type: "inspection", duration_days: 1, depends_on_name: "Roof Deck Sheathing & Tie-Downs" },

    // DRY-IN
    { phase: "DRY-IN", name: "Material Order: Windows & Exterior Doors", task_type: "material_order", duration_days: 14, depends_on_name: "Window & Exterior Door Installation" },
    { phase: "DRY-IN", name: "Roof Peel-and-Stick Underlayment Dry-In", task_type: "build", duration_days: 3, depends_on_name: "Framing & Roof Tie-Down Inspection" },
    { phase: "DRY-IN", name: "Window & Door Buck Installation", task_type: "build", duration_days: 3, depends_on_name: "Roof Peel-and-Stick Underlayment Dry-In" },
    { phase: "DRY-IN", name: "Window & Exterior Door Installation", task_type: "build", duration_days: 3, depends_on_name: "Window & Door Buck Installation" },
    { phase: "DRY-IN", name: "Dry-In & Flashing Inspection", task_type: "inspection", duration_days: 1, depends_on_name: "Window & Exterior Door Installation" },
    { phase: "DRY-IN", name: "Dry-In Milestone Draw Request", task_type: "milestone", duration_days: 1, depends_on_name: "Dry-In & Flashing Inspection" },

    // MEP ROUGH-IN
    { phase: "MEP ROUGH-IN", name: "Plumbing Top-Out Supply & Waste Lines", task_type: "build", duration_days: 5, depends_on_name: "Dry-In Milestone Draw Request" },
    { phase: "MEP ROUGH-IN", name: "HVAC Ductwork & Equipment Rough", task_type: "build", duration_days: 5, depends_on_name: "Dry-In Milestone Draw Request" },
    { phase: "MEP ROUGH-IN", name: "Electrical Wiring & Panel Rough", task_type: "build", duration_days: 6, depends_on_name: "Plumbing Top-Out Supply & Waste Lines" },
    { phase: "MEP ROUGH-IN", name: "Rough MEP Combo Inspection", task_type: "inspection", duration_days: 1, depends_on_name: "Electrical Wiring & Panel Rough" },

    // INSULATION & DRYWALL
    { phase: "INSULATION & DRYWALL", name: "Batt & Spray Foam Insulation", task_type: "build", duration_days: 3, depends_on_name: "Rough MEP Combo Inspection" },
    { phase: "INSULATION & DRYWALL", name: "Insulation & Air Barrier Inspection", task_type: "inspection", duration_days: 1, depends_on_name: "Batt & Spray Foam Insulation" },
    { phase: "INSULATION & DRYWALL", name: "Drywall Hang, Tape, Mud & Sand", task_type: "build", duration_days: 8, depends_on_name: "Insulation & Air Barrier Inspection" },
    { phase: "INSULATION & DRYWALL", name: "Drywall Milestone Draw Request", task_type: "milestone", duration_days: 1, depends_on_name: "Drywall Hang, Tape, Mud & Sand" },

    // INTERIOR FINISHES
    { phase: "INTERIOR FINISHES", name: "Interior Trim, Baseboards & Doors", task_type: "build", duration_days: 5, depends_on_name: "Drywall Milestone Draw Request" },
    { phase: "INTERIOR FINISHES", name: "Interior Primer & Wall Paint", task_type: "build", duration_days: 4, depends_on_name: "Interior Trim, Baseboards & Doors" },
    { phase: "INTERIOR FINISHES", name: "Cabinetry & Countertop Installation", task_type: "build", duration_days: 5, depends_on_name: "Interior Primer & Wall Paint" },
    { phase: "INTERIOR FINISHES", name: "Tile & Hardwood Flooring", task_type: "build", duration_days: 6, depends_on_name: "Cabinetry & Countertop Installation" },
    { phase: "INTERIOR FINISHES", name: "Plumbing & Electrical Fixture Trim", task_type: "build", duration_days: 4, depends_on_name: "Tile & Hardwood Flooring" },

    // EXTERIOR & FINAL
    { phase: "EXTERIOR & FINAL", name: "Roof Shingles / Metal Installation", task_type: "build", duration_days: 4, depends_on_name: "Dry-In & Flashing Inspection" },
    { phase: "EXTERIOR & FINAL", name: "Exterior Siding / Stucco & Paint", task_type: "build", duration_days: 8, depends_on_name: "Window & Exterior Door Installation" },
    { phase: "EXTERIOR & FINAL", name: "Driveway & Walkway Concrete Flatwork", task_type: "build", duration_days: 4, depends_on_name: "Exterior Siding / Stucco & Paint" },
    { phase: "EXTERIOR & FINAL", name: "Final Grading & Sod Landscaping", task_type: "build", duration_days: 3, depends_on_name: "Driveway & Walkway Concrete Flatwork" },

    // CLOSEOUT & CERTIFICATE OF OCCUPANCY
    { phase: "CLOSEOUT", name: "HVAC & Electrical Commissioning", task_type: "build", duration_days: 2, depends_on_name: "Plumbing & Electrical Fixture Trim" },
    { phase: "CLOSEOUT", name: "Final MEP Inspection", task_type: "inspection", duration_days: 1, depends_on_name: "HVAC & Electrical Commissioning" },
    { phase: "CLOSEOUT", name: "Final Building Inspection", task_type: "inspection", duration_days: 1, depends_on_name: "Final MEP Inspection" },
    { phase: "CLOSEOUT", name: "Certificate of Occupancy (CO) Issued", task_type: "milestone", duration_days: 1, depends_on_name: "Final Building Inspection" },
    { phase: "CLOSEOUT", name: "Final Closeout Draw Request", task_type: "milestone", duration_days: 1, depends_on_name: "Certificate of Occupancy (CO) Issued" },
  ];
}

/**
 * Compute concrete start/end dates from model tasks.
 *
 * - build / inspection / milestone: starts the day AFTER its dependency ends
 *   (or on the schedule start_date when no dependency).
 * - material_order: must start AHEAD of the build task it supplies — we
 *   back-schedule it so it ENDS the day before the dependent build starts
 *   (using its own duration_days as the lead time). If it has no dependency,
 *   it starts on day 0.
 *
 * Tasks are processed in two passes so that a material_order referencing a
 * later build task can be resolved once that build task has a start date.
 */
export function computeTaskDates(
  modelTasks: ModelTask[],
  startDate: string,
): ScheduledTask[] {
  const nameIndex = new Map<string, number>();
  modelTasks.forEach((t, i) => nameIndex.set(t.name, i));

  const out: (ScheduledTask | null)[] = modelTasks.map(() => null);

  // helper to compute one task once its dependency (if any) is resolved
  const tryPlace = (i: number): boolean => {
    if (out[i]) return true;
    const t = modelTasks[i];
    const dur = Math.max(1, Math.round(Number(t.duration_days) || 1));
    const depIdx = t.depends_on_name ? (nameIndex.get(t.depends_on_name) ?? null) : null;

    let start: string;
    let end: string;

    if (depIdx === null) {
      // No dependency — anchor to schedule start on a valid workday
      start = nextWorkday(startDate);
      end = addWorkdays(start, dur - 1);
    } else {
      const dep = out[depIdx];
      if (!dep) return false; // need dep first
      if (t.task_type === "material_order") {
        // Back-schedule on working days: end the workday BEFORE dep starts
        end = addWorkdays(dep.start_date, -1);
        start = addWorkdays(end, -(dur - 1));
      } else {
        // Sequential — start the workday after dep ends
        start = nextWorkday(addDays(dep.end_date, 1));
        end = addWorkdays(start, dur - 1);
      }
    }

    out[i] = {
      ...t,
      duration_days: dur,
      start_date: start,
      end_date: end,
      sort_order: 0,
      depends_on_index: depIdx,
    };
    return true;
  };

  // Iterate until all placed (handles forward refs from material_order tasks)
  let safety = modelTasks.length * 4;
  while (out.some((t) => t === null) && safety-- > 0) {
    for (let i = 0; i < modelTasks.length; i++) tryPlace(i);
  }
  // Anything still unresolved (cycles / bad refs) — anchor to start_date on valid workday
  for (let i = 0; i < modelTasks.length; i++) {
    if (!out[i]) {
      const t = modelTasks[i];
      const dur = Math.max(1, Math.round(Number(t.duration_days) || 1));
      const sDate = nextWorkday(startDate);
      out[i] = {
        ...t,
        duration_days: dur,
        start_date: sDate,
        end_date: addWorkdays(sDate, dur - 1),
        sort_order: 0,
        depends_on_index: null,
      };
    }
  }

  // Sort by start_date, then by original order for stability
  const placed = out as ScheduledTask[];
  const order = placed
    .map((t, i) => ({ i, t }))
    .sort((a, b) =>
      a.t.start_date === b.t.start_date ? a.i - b.i : a.t.start_date < b.t.start_date ? -1 : 1,
    );
  order.forEach((o, sort) => {
    placed[o.i].sort_order = sort;
  });

  return placed;
}

export const generateConstructionSchedule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        estimateId: z.string().uuid(),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        title: z.string().min(1).max(200).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { getClaudeApiKey } = await import("@/lib/ai-config.server");
    const apiKey = await getClaudeApiKey({ userId: context.userId });
    if (!apiKey) throw new Error("Missing Claude API key. Please configure it in Settings -> Integrations -> AI.");
    const { supabase, userId } = context;

    // Build a compact estimate scope for the model
    const { data: estimate, error: estErr } = await supabase
      .from("estimates")
      .select("id, name, deal_id, project_id, params")
      .eq("id", data.estimateId)
      .single();
    if (estErr || !estimate) throw new Error(estErr?.message ?? "Estimate not found");

    let dealAddress: string | null = null;
    if (estimate.deal_id) {
      const { data: deal } = await supabase
        .from("deals")
        .select("address, city, state")
        .eq("id", estimate.deal_id)
        .maybeSingle();
      if (deal?.address) {
        dealAddress = [deal.address, deal.city, deal.state].filter(Boolean).join(", ");
      }
    }

    const params = (estimate.params ?? {}) as Record<string, unknown>;
    const totalSf = params.total_sf ?? params.totalSf ?? "unknown";
    const region = params.region ?? "unknown";
    const strategy = params.strategy ?? "unknown";

    const { data: items } = await supabase
      .from("estimate_items")
      .select("category_name, description, quantity, unit")
      .eq("estimate_id", data.estimateId);

    const catSet = new Set<string>();
    for (const i of items ?? []) {
      if (i.category_name) catSet.add(String(i.category_name));
    }

    const userPrompt = `Project: ${estimate.name}
Property type: Single-Family Home (SFR)
Total SF: ${totalSf}
Region: ${region}
Strategy: ${strategy}
Scope categories in estimate:
${[...catSet].map((c) => `- ${c}`).join("\n") || "- (no categorized scope)"}

Start date: ${data.startDate}

Emit the full phased schedule now via emit_schedule. Keep task names short (<= 6 words). Include material_order tasks for trusses, windows, and other long-lead items, placed ahead of their dependent build tasks. Each major phase must end with the required inspection.`;

    let tasks: ModelTask[] = [];

    try {
      const startedAt = Date.now();
      const res = await fetch(ANTHROPIC_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
        },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: 8192,
          system: SYSTEM_PROMPT,
          tools: [SCHEDULE_TOOL],
          tool_choice: { type: "auto" },
          messages: [{ role: "user", content: userPrompt }],
        }),
      });

      if (!res.ok) {
        const errBody = await res.text();
        console.warn("[generateConstructionSchedule] Anthropic error", res.status, errBody.slice(0, 200));
        tasks = getFallbackConstructionScheduleTasks();
      } else {
        console.log("[generateConstructionSchedule] anthropic_ms", Date.now() - startedAt);
        const json = (await res.json()) as {
          stop_reason?: string;
          content: Array<{ type: string; name?: string; input?: unknown }>;
        };
        const emit = json.content?.find((b) => b.type === "tool_use" && b.name === "emit_schedule");
        const schema = z.object({
          tasks: z.array(
            z.object({
              phase: z.string(),
              name: z.string(),
              task_type: z.enum(["build", "material_order", "inspection", "milestone"]),
              duration_days: z.number(),
              depends_on_name: z.string().nullable().optional().transform((v) => v ?? null),
            }),
          ),
        });
        const safe = emit?.input ? schema.safeParse(emit.input) : null;
        if (safe?.success) {
          tasks = safe.data.tasks;
        } else {
          console.warn("[generateConstructionSchedule] tool input parsing failed, using fallback");
          tasks = getFallbackConstructionScheduleTasks();
        }
      }
    } catch (err) {
      console.warn("[generateConstructionSchedule] Error contacting AI provider, using fallback:", err);
      tasks = getFallbackConstructionScheduleTasks();
    }

    // Compute concrete dates
    const scheduled = computeTaskDates(tasks, data.startDate);

    // Create the schedule row
    const { data: scheduleRow, error: schedErr } = await supabase
      .from("schedules")
      .insert({
        owner_id: userId,
        title: data.title?.trim() || dealAddress || (estimate.name ? `${estimate.name} — Construction Schedule` : "Construction Schedule"),
        estimate_id: data.estimateId,
        deal_id: estimate.deal_id ?? null,
        project_id: estimate.project_id ?? null,
        schedule_type: "construction",
        start_date: data.startDate,
      } as never)
      .select("id")
      .single();
    if (schedErr || !scheduleRow) throw new Error(schedErr?.message ?? "Failed to create schedule");
    const scheduleId = (scheduleRow as { id: string }).id;

    // Insert tasks without depends_on first, then patch FK references using returned ids
    const insertRows = scheduled.map((t) => ({
      schedule_id: scheduleId,
      owner_id: userId,
      phase: t.phase,
      name: t.name,
      task_type: t.task_type,
      start_date: t.start_date,
      end_date: t.end_date,
      duration_days: t.duration_days,
      sort_order: t.sort_order,
      status: "Open",
    }));
    const { data: inserted, error: insErr } = await supabase
      .from("schedule_tasks")
      .insert(insertRows as never)
      .select("id, name, sort_order");
    if (insErr) throw new Error(insErr.message);

    // Map by sort_order (stable) so we can wire depends_on
    const idBySortOrder = new Map<number, string>();
    for (const r of (inserted ?? []) as Array<{ id: string; sort_order: number }>) {
      idBySortOrder.set(r.sort_order, r.id);
    }
    const updates: Array<PromiseLike<unknown>> = [];
    scheduled.forEach((t) => {
      if (t.depends_on_index === null) return;
      const depSortOrder = scheduled[t.depends_on_index]?.sort_order;
      const selfId = idBySortOrder.get(t.sort_order);
      const depId = depSortOrder !== undefined ? idBySortOrder.get(depSortOrder) : undefined;
      if (selfId && depId) {
        updates.push(
          supabase.from("schedule_tasks").update({ depends_on: depId } as never).eq("id", selfId).then((r) => r),
        );
      }
    });
    await Promise.all(updates);

    return { scheduleId, taskCount: scheduled.length };
  });

/* =========================================================================
   Guided schedule builder (Foreman chat flow)
   Builds a schedule from plan documents and/or answered project questions,
   optionally tied to an existing deal or estimate.
   ========================================================================= */

type AnySupabase = {
  from: (table: string) => any;
};

async function persistSchedule(
  supabase: AnySupabase,
  userId: string,
  meta: {
    title: string;
    startDate: string;
    dealId: string | null;
    estimateId: string | null;
    projectId: string | null;
  },
  scheduled: ScheduledTask[],
): Promise<string> {
  const { data: scheduleRow, error: schedErr } = await supabase
    .from("schedules")
    .insert({
      owner_id: userId,
      title: meta.title,
      estimate_id: meta.estimateId,
      deal_id: meta.dealId,
      project_id: meta.projectId,
      schedule_type: "construction",
      start_date: meta.startDate,
    })
    .select("id")
    .single();
  if (schedErr || !scheduleRow) throw new Error(schedErr?.message ?? "Failed to create schedule");
  const scheduleId = (scheduleRow as { id: string }).id;

  const insertRows = scheduled.map((t) => ({
    schedule_id: scheduleId,
    owner_id: userId,
    phase: t.phase,
    name: t.name,
    task_type: t.task_type,
    start_date: t.start_date,
    end_date: t.end_date,
    duration_days: t.duration_days,
    sort_order: t.sort_order,
    status: "Open",
  }));
  const { data: inserted, error: insErr } = await supabase
    .from("schedule_tasks")
    .insert(insertRows)
    .select("id, name, sort_order");
  if (insErr) throw new Error(insErr.message);

  const idBySortOrder = new Map<number, string>();
  for (const r of (inserted ?? []) as Array<{ id: string; sort_order: number }>) {
    idBySortOrder.set(r.sort_order, r.id);
  }
  const updates: Array<PromiseLike<unknown>> = [];
  scheduled.forEach((t) => {
    if (t.depends_on_index === null) return;
    const depSortOrder = scheduled[t.depends_on_index]?.sort_order;
    const selfId = idBySortOrder.get(t.sort_order);
    const depId = depSortOrder !== undefined ? idBySortOrder.get(depSortOrder) : undefined;
    if (selfId && depId) {
      updates.push(
        supabase.from("schedule_tasks").update({ depends_on: depId }).eq("id", selfId).then((r: unknown) => r),
      );
    }
  });
  await Promise.all(updates);

  return scheduleId;
}

const planFileSchema = z.object({
  name: z.string().min(1).max(300),
  mediaType: z.string().min(3).max(100),
  dataBase64: z.string().min(10).max(150_000_000),
});

export const generateScheduleFromBrief = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        title: z.string().min(1).max(200).optional(),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        dealId: z.string().uuid().nullable().optional(),
        estimateId: z.string().uuid().nullable().optional(),
        address: z.string().max(300).nullable().optional(),
        /** Answered project questions: label -> answer */
        answers: z.record(z.string(), z.string()).default({}),
        planFiles: z.array(planFileSchema).max(3).default([]),
        existingDocumentIds: z.array(z.string().uuid()).optional().default([]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { getClaudeApiKey } = await import("@/lib/ai-config.server");
    const apiKey = await getClaudeApiKey({ userId: context.userId });
    if (!apiKey) throw new Error("Missing Claude API key. Please configure it in Settings -> Integrations -> AI.");
    const { supabase, userId } = context;

    let dealId = data.dealId ?? null;
    let estimateId = data.estimateId ?? null;
    let projectId: string | null = null;
    let contextLines: string[] = [];

    // Load any existing documents directly from deal storage without client needing to re-upload
    if (data.existingDocumentIds && data.existingDocumentIds.length > 0) {
      try {
        const { data: docs } = await supabase
          .from("deal_documents")
          .select("id, name, storage_path, mime_type")
          .in("id", data.existingDocumentIds);
        for (const doc of docs ?? []) {
          if (doc.storage_path && data.planFiles.length < 3) {
            const { data: fileBlob, error: downloadErr } = await supabase.storage
              .from("deal-files")
              .download(doc.storage_path);
            if (!downloadErr && fileBlob) {
              const buffer = Buffer.from(await fileBlob.arrayBuffer());
              const base64 = buffer.toString("base64");
              const mimeType =
                doc.mime_type ||
                (doc.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/png");
              if (base64.length <= 150_000_000) {
                data.planFiles.push({
                  name: doc.name,
                  mediaType: mimeType,
                  dataBase64: base64,
                });
              }
            }
          }
        }
      } catch (err) {
        console.warn("[generateScheduleFromBrief] Could not load existing stored document:", err);
      }
    }

    if (estimateId) {
      const { data: est } = await supabase
        .from("estimates")
        .select("id, name, deal_id, project_id, params")
        .eq("id", estimateId)
        .maybeSingle();
      if (est) {
        dealId = dealId ?? est.deal_id ?? null;
        projectId = est.project_id ?? null;
        const params = (est.params ?? {}) as Record<string, unknown>;
        contextLines.push(`Linked estimate: ${est.name}`);
        if (params.total_sf) contextLines.push(`Estimate total SF: ${String(params.total_sf)}`);
        if (params.region) contextLines.push(`Region: ${String(params.region)}`);
        if (params.strategy) contextLines.push(`Strategy: ${String(params.strategy)}`);
      }

      // Fetch estimate items for detailed scope, costs and CSI categories
      const { data: items } = await (supabase as any)
        .from("estimate_items")
        .select("category_name, description, quantity, unit, cost")
        .eq("estimate_id", estimateId)
        .limit(60);
      if (items && items.length > 0) {
        const catSet = new Set<string>();
        const sampleScope: string[] = [];
        for (const it of (items as any[])) {
          if (it.category_name) catSet.add(String(it.category_name));
          if (sampleScope.length < 15 && it.description) {
            sampleScope.push(`  - ${it.description}${it.cost ? ` ($${it.cost})` : ""}`);
          }
        }
        if (catSet.size > 0) {
          contextLines.push(`Estimate Scope Categories: ${[...catSet].join(", ")}`);
        }
        if (sampleScope.length > 0) {
          contextLines.push(`Key Estimate Line Items:\n${sampleScope.join("\n")}`);
        }
      }
    }

    if (dealId) {
      const { data: deal } = await supabase
        .from("deals")
        .select("id, address, city, state, max_buildable_sf, zoning_code, lot_size_sf, strategy, decision")
        .eq("id", dealId)
        .maybeSingle();
      if (deal) {
        contextLines.push(
          `Linked deal: ${[deal.address, deal.city, deal.state].filter(Boolean).join(", ")}`,
        );
        if (deal.zoning_code) contextLines.push(`Zoning: ${deal.zoning_code}`);
        if (deal.max_buildable_sf) contextLines.push(`Max buildable SF: ${deal.max_buildable_sf}`);
        if (deal.lot_size_sf) contextLines.push(`Lot size: ${deal.lot_size_sf} SF`);
        if (deal.strategy) contextLines.push(`Strategy: ${deal.strategy}`);
        if (deal.decision) contextLines.push(`Feasibility decision: ${deal.decision}`);
      }

      // Pull any prior daily logs or conversation notes for this deal ONLY
      const { data: dealLogs } = await (supabase as any)
        .from("daily_logs")
        .select("summary, notes")
        .eq("deal_id", dealId)
        .order("created_at", { ascending: false })
        .limit(3);
      if (dealLogs && dealLogs.length > 0) {
        const logNotes = (dealLogs as any[]).map((l: any) => l.summary || l.notes).filter(Boolean);
        if (logNotes.length > 0) {
          contextLines.push(`Prior Deal Notes & History:\n${logNotes.map((n: string) => `  - ${n}`).join("\n")}`);
        }
      }
    }
    if (data.address) contextLines.push(`Address: ${data.address}`);

    // Every schedule belongs to a project — find the one for this deal/estimate
    // or stand a new one up so construction work always has a home.
    if (!projectId) {
      if (dealId) {
        const { data: byDeal } = await supabase
          .from("projects")
          .select("id")
          .eq("deal_id", dealId)
          .limit(1)
          .maybeSingle();
        projectId = byDeal?.id ?? null;
      }
      if (!projectId && estimateId) {
        const { data: byEst } = await supabase
          .from("projects")
          .select("id")
          .eq("estimate_id", estimateId)
          .limit(1)
          .maybeSingle();
        projectId = byEst?.id ?? null;
      }
      if (!projectId) {
        const { data: createdProject, error: projErr } = await supabase
          .from("projects")
          .insert({
            owner_id: userId,
            name: data.address ?? data.title ?? "New project",
            deal_id: dealId,
            source_deal_id: dealId,
            estimate_id: estimateId,
            current_phase: "Pre-Construction",
            converted_from_deal: Boolean(dealId),
          })
          .select("id")
          .single();
        if (projErr) throw new Error(projErr.message);
        projectId = createdProject.id;
      }
      if (projectId && dealId) {
        await supabase
          .from("deals")
          .update({ project_id: projectId, converted_to_project: true })
          .eq("id", dealId);
      }
      if (projectId && estimateId) {
        await supabase.from("estimates").update({ project_id: projectId }).eq("id", estimateId);
      }
    }

    const answerLines = Object.entries(data.answers)
      .filter(([, v]) => v && v.trim())
      .map(([k, v]) => `- ${k}: ${v}`);

    const hasPlans = data.planFiles.length > 0;

    const userBlocks: Array<Record<string, unknown>> = [];
    for (const f of data.planFiles) {
      // Anthropic Claude accepts PDF documents up to 32 MB (~42M base64 chars)
      if (f.dataBase64.length <= 42_000_000) {
        if (f.mediaType === "application/pdf") {
          userBlocks.push({
            type: "document",
            source: { type: "base64", media_type: "application/pdf", data: f.dataBase64 },
          });
        } else if (f.mediaType.startsWith("image/")) {
          userBlocks.push({
            type: "image",
            source: { type: "base64", media_type: f.mediaType, data: f.dataBase64 },
          });
        }
      }
    }

    userBlocks.push({
      type: "text",
      text: `${hasPlans ? `The attached construction plan set(s) (${data.planFiles.map((f) => f.name).join(", ")}) are the primary source. Read them and extract high-level property details: property type, units, total square footage, stories, foundation type, wall framing, roof structure, and long-lead items.\n\n` : ""}${contextLines.length ? `Project context:\n${contextLines.join("\n")}\n\n` : ""}${answerLines.length ? `Answers the builder gave:\n${answerLines.join("\n")}\n\n` : ""}Start date: ${data.startDate}

Emit the full phased construction schedule from RAW LAND TO CERTIFICATE OF OCCUPANCY (CO) via emit_schedule.
Requirements:
1. Complete lifecycle: Pre-construction & Insurance, Site Prep & Raw Land Clearing, Foundation, Framing, Dry-in, MEP Roughs, Insulation/Drywall, Finishes, Exterior Flatwork, and Final CO.
2. Include material_order tasks for long-lead procurement (trusses, framing lumber, windows, exterior doors) scheduled ahead of installation.
3. Every major phase must end with the required inspection gating subsequent work.
4. Include milestone tasks for phased bank draw requests (Mobilization Draw, Foundation Draw, Dry-in Draw, Drywall Draw, Final Closeout Draw) and Certificate of Occupancy (CO) Issued.
5. Keep task names short (<= 6 words). Scale durations to square footage and complexity. Fill property_summary with a concise property overview.`,
    });

    let tasks: ModelTask[] = [];
    let propertySummary = "Single-family residential construction project.";

    try {
      const res = await fetch(ANTHROPIC_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
        },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: 8192,
          system: SYSTEM_PROMPT,
          tools: [SCHEDULE_TOOL],
          tool_choice: { type: "auto" },
          messages: [{ role: "user", content: userBlocks }],
        }),
      });

      if (!res.ok) {
        const errBody = await res.text();
        console.warn("[generateScheduleFromBrief] Anthropic unavailable (status " + res.status + "), activating standard residential schedule fallback:", errBody.slice(0, 200));
        tasks = getFallbackConstructionScheduleTasks();
        propertySummary = "Single-family home build schedule generated from standard residential construction sequence.";
      } else {
        const json = (await res.json()) as {
          stop_reason?: string;
          content: Array<{ type: string; name?: string; input?: unknown }>;
        };
        const emit = json.content?.find((b) => b.type === "tool_use" && b.name === "emit_schedule");
        const schema = z.object({
          property_summary: z.string().optional().default(""),
          tasks: z.array(
            z.object({
              phase: z.string(),
              name: z.string(),
              task_type: z.enum(["build", "material_order", "inspection", "milestone"]),
              duration_days: z.number(),
              depends_on_name: z.string().nullable().optional().transform((v) => v ?? null),
            }),
          ),
        });
        const safe = emit?.input ? schema.safeParse(emit.input) : null;
        if (safe?.success) {
          tasks = safe.data.tasks;
          propertySummary = safe.data.property_summary || propertySummary;
        } else {
          console.warn("[generateScheduleFromBrief] Malformed LLM tool_use output, using standard residential schedule fallback.");
          tasks = getFallbackConstructionScheduleTasks();
        }
      }
    } catch (err) {
      console.warn("[generateScheduleFromBrief] Error contacting AI provider, using standard residential schedule fallback:", err);
      tasks = getFallbackConstructionScheduleTasks();
    }

    const scheduled = computeTaskDates(tasks, data.startDate);
    const title =
      data.title?.trim() ||
      data.address?.trim() ||
      "Construction Schedule";

    const scheduleId = await persistSchedule(
      supabase as unknown as AnySupabase,
      userId,
      { title, startDate: data.startDate, dealId, estimateId, projectId },
      scheduled,
    );

    return {
      scheduleId,
      taskCount: scheduled.length,
      propertySummary,
    };
  });

export const getScheduleTaskComments = createServerFn({ method: "GET" })
  .validator((d: { taskId: string }) => d)
  .handler(async ({ data }) => {
    const { data: comments, error } = await (supabaseAdmin as any)
      .from("schedule_task_comments")
      .select("*")
      .eq("task_id", data.taskId)
      .order("created_at", { ascending: true });
    if (error) {
      console.error("[getScheduleTaskComments] Error fetching comments:", error);
      throw new Error(error.message);
    }
    return (comments ?? []) as Array<{
      id: string;
      owner_id: string;
      task_id: string;
      author_id: string;
      author_name: string | null;
      body: string;
      mentioned_email: string | null;
      created_at: string;
    }>;
  });

export const postScheduleTaskComment = createServerFn({ method: "POST" })
  .validator(
    (d: {
      taskId: string;
      body: string;
      mentionedEmail?: string | null;
      authorId?: string | null;
      authorName?: string | null;
      ownerId?: string | null;
    }) => d,
  )
  .handler(async ({ data }) => {
    let ownerId = data.ownerId;
    if (!ownerId) {
      const { data: task } = await (supabaseAdmin as any)
        .from("schedule_tasks")
        .select("owner_id, schedule_id")
        .eq("id", data.taskId)
        .maybeSingle();
      ownerId = task?.owner_id;
      if (!ownerId && task?.schedule_id) {
        const { data: sched } = await (supabaseAdmin as any)
          .from("schedules")
          .select("owner_id")
          .eq("id", task.schedule_id)
          .maybeSingle();
        ownerId = sched?.owner_id;
      }
    }

    const authorId = data.authorId || ownerId;
    if (!authorId || !ownerId) {
      throw new Error("Unable to resolve author or owner for task comment.");
    }

    const { data: inserted, error } = await (supabaseAdmin as any)
      .from("schedule_task_comments")
      .insert({
        task_id: data.taskId,
        owner_id: ownerId,
        author_id: authorId,
        author_name: data.authorName || "Team Member",
        body: data.body.trim(),
        mentioned_email: data.mentionedEmail || null,
      })
      .select()
      .single();

    if (error) {
      console.error("[postScheduleTaskComment] Error posting comment:", error);
      throw new Error(error.message);
    }

    return inserted;
  });
