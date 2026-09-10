import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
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

const SYSTEM_PROMPT = `You are the Hivesta Construction scheduling engine. Produce a realistic single-family-home construction schedule following this proven sequence and including THREE task types: build tasks, material_order tasks (placed AHEAD of the work that needs them), and inspection tasks (gating the next phase). Also emit milestone markers.

Sequence (phases): SITE PREP (lot clearing, silt fence, dirt fill, house pad, compact test→INSPECTION), FOUNDATION (block/slab prep, slab pour + healing, slab INSPECTION + compact test, bond beam INSPECTION), FRAMING (blocks/lintels, MATERIAL ORDER: trusses/lumber/straps placed ~1-2 weeks before truss hanging, truss placement, trusses hanging, roof sheathing, tie-down + roof sheathing INSPECTION), DRY-IN (window buck install, buck INSPECTION, MATERIAL ORDER: windows, dry-in, roof underlayment), MEP ROUGH-IN (plumbing rough, electrical rough, mechanical rough, each followed by its INSPECTION), then INSULATION/DRYWALL, INTERIOR FINISHES, EXTERIOR/FINAL, and CLOSEOUT (final inspections, CO).

Rules: material_order tasks must START earlier than the build task they supply (long-lead items like trusses and windows ordered ahead). Each major phase ends with the required inspection before the next begins. Set realistic duration_days per task. Use depends_on_name to chain tasks. Typical SFR runs ~5-7 months. You MUST call emit_schedule.`;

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

function addDays(iso: string, days: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function getFallbackConstructionScheduleTasks(): ModelTask[] {
  return [
    // SITE PREP
    { phase: "SITE PREP", name: "Lot Clearing & Staking", task_type: "build", duration_days: 3, depends_on_name: null },
    { phase: "SITE PREP", name: "Silt Fence & Erosion Control", task_type: "build", duration_days: 2, depends_on_name: "Lot Clearing & Staking" },
    { phase: "SITE PREP", name: "Dirt Fill & House Pad Prep", task_type: "build", duration_days: 4, depends_on_name: "Silt Fence & Erosion Control" },
    { phase: "SITE PREP", name: "Compaction Test Inspection", task_type: "inspection", duration_days: 1, depends_on_name: "Dirt Fill & House Pad Prep" },

    // FOUNDATION
    { phase: "FOUNDATION", name: "Footing Dig & Trenching", task_type: "build", duration_days: 3, depends_on_name: "Compaction Test Inspection" },
    { phase: "FOUNDATION", name: "Rebar & In-Slab Plumbing Rough", task_type: "build", duration_days: 4, depends_on_name: "Footing Dig & Trenching" },
    { phase: "FOUNDATION", name: "Under-Slab Plumbing Inspection", task_type: "inspection", duration_days: 1, depends_on_name: "Rebar & In-Slab Plumbing Rough" },
    { phase: "FOUNDATION", name: "Monolithic Slab Pour & Cure", task_type: "build", duration_days: 5, depends_on_name: "Under-Slab Plumbing Inspection" },
    { phase: "FOUNDATION", name: "Slab & Foundation Inspection", task_type: "inspection", duration_days: 1, depends_on_name: "Monolithic Slab Pour & Cure" },

    // FRAMING
    { phase: "FRAMING", name: "Material Order: Trusses & Framing Lumber", task_type: "material_order", duration_days: 10, depends_on_name: "Exterior & Interior Wall Framing" },
    { phase: "FRAMING", name: "Exterior & Interior Wall Framing", task_type: "build", duration_days: 7, depends_on_name: "Slab & Foundation Inspection" },
    { phase: "FRAMING", name: "Wall Sheathing & Strapping", task_type: "build", duration_days: 4, depends_on_name: "Exterior & Interior Wall Framing" },
    { phase: "FRAMING", name: "Truss Delivery & Crane Placement", task_type: "build", duration_days: 3, depends_on_name: "Wall Sheathing & Strapping" },
    { phase: "FRAMING", name: "Roof Sheathing & Tie-Downs", task_type: "build", duration_days: 4, depends_on_name: "Truss Delivery & Crane Placement" },
    { phase: "FRAMING", name: "Framing & Tie-Down Inspection", task_type: "inspection", duration_days: 1, depends_on_name: "Roof Sheathing & Tie-Downs" },

    // DRY-IN
    { phase: "DRY-IN", name: "Material Order: Windows & Exterior Doors", task_type: "material_order", duration_days: 14, depends_on_name: "Window & Door Installation" },
    { phase: "DRY-IN", name: "Roof Underlayment & Drip Edge", task_type: "build", duration_days: 3, depends_on_name: "Framing & Tie-Down Inspection" },
    { phase: "DRY-IN", name: "Window & Door Buck Installation", task_type: "build", duration_days: 3, depends_on_name: "Roof Underlayment & Drip Edge" },
    { phase: "DRY-IN", name: "Window & Door Installation", task_type: "build", duration_days: 3, depends_on_name: "Window & Door Buck Installation" },
    { phase: "DRY-IN", name: "Dry-In & Flashing Inspection", task_type: "inspection", duration_days: 1, depends_on_name: "Window & Door Installation" },

    // MEP ROUGH-IN
    { phase: "MEP ROUGH-IN", name: "Plumbing Top-Out Rough", task_type: "build", duration_days: 5, depends_on_name: "Dry-In & Flashing Inspection" },
    { phase: "MEP ROUGH-IN", name: "HVAC Ductwork & Equipment Rough", task_type: "build", duration_days: 5, depends_on_name: "Dry-In & Flashing Inspection" },
    { phase: "MEP ROUGH-IN", name: "Electrical Wiring & Panel Rough", task_type: "build", duration_days: 6, depends_on_name: "Plumbing Top-Out Rough" },
    { phase: "MEP ROUGH-IN", name: "Rough MEP Combo Inspection", task_type: "inspection", duration_days: 1, depends_on_name: "Electrical Wiring & Panel Rough" },

    // INSULATION & DRYWALL
    { phase: "INSULATION & DRYWALL", name: "Batt & Spray Foam Insulation", task_type: "build", duration_days: 3, depends_on_name: "Rough MEP Combo Inspection" },
    { phase: "INSULATION & DRYWALL", name: "Insulation & Air Barrier Inspection", task_type: "inspection", duration_days: 1, depends_on_name: "Batt & Spray Foam Insulation" },
    { phase: "INSULATION & DRYWALL", name: "Drywall Hang, Tape & Sand", task_type: "build", duration_days: 8, depends_on_name: "Insulation & Air Barrier Inspection" },

    // INTERIOR FINISHES
    { phase: "INTERIOR FINISHES", name: "Interior Trim, Baseboards & Doors", task_type: "build", duration_days: 5, depends_on_name: "Drywall Hang, Tape & Sand" },
    { phase: "INTERIOR FINISHES", name: "Interior Primer & Wall Paint", task_type: "build", duration_days: 4, depends_on_name: "Interior Trim, Baseboards & Doors" },
    { phase: "INTERIOR FINISHES", name: "Cabinetry & Countertop Installation", task_type: "build", duration_days: 5, depends_on_name: "Interior Primer & Wall Paint" },
    { phase: "INTERIOR FINISHES", name: "Tile & Hardwood Flooring", task_type: "build", duration_days: 6, depends_on_name: "Cabinetry & Countertop Installation" },
    { phase: "INTERIOR FINISHES", name: "Plumbing & Electrical Fixture Trim", task_type: "build", duration_days: 4, depends_on_name: "Tile & Hardwood Flooring" },

    // EXTERIOR & FINAL
    { phase: "EXTERIOR & FINAL", name: "Roof Shingles / Tile Installation", task_type: "build", duration_days: 4, depends_on_name: "Roof Underlayment & Drip Edge" },
    { phase: "EXTERIOR & FINAL", name: "Exterior Siding / Stucco & Paint", task_type: "build", duration_days: 8, depends_on_name: "Window & Door Installation" },
    { phase: "EXTERIOR & FINAL", name: "Driveway & Sidewalk Concrete Flatwork", task_type: "build", duration_days: 4, depends_on_name: "Exterior Siding / Stucco & Paint" },
    { phase: "EXTERIOR & FINAL", name: "Final Grading & Landscaping", task_type: "build", duration_days: 3, depends_on_name: "Driveway & Sidewalk Concrete Flatwork" },

    // CLOSEOUT
    { phase: "CLOSEOUT", name: "HVAC & Electrical Commissioning", task_type: "build", duration_days: 2, depends_on_name: "Plumbing & Electrical Fixture Trim" },
    { phase: "CLOSEOUT", name: "Final MEP Inspection", task_type: "inspection", duration_days: 1, depends_on_name: "HVAC & Electrical Commissioning" },
    { phase: "CLOSEOUT", name: "Final Building Inspection & CO Issued", task_type: "milestone", duration_days: 1, depends_on_name: "Final MEP Inspection" },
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
      // No dependency — anchor to schedule start
      start = startDate;
      end = addDays(start, dur - 1);
    } else {
      const dep = out[depIdx];
      if (!dep) return false; // need dep first
      if (t.task_type === "material_order") {
        // Back-schedule: end the day BEFORE dep starts
        end = addDays(dep.start_date, -1);
        start = addDays(end, -(dur - 1));
      } else {
        // Sequential — start the day after dep ends
        start = addDays(dep.end_date, 1);
        end = addDays(start, dur - 1);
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
  // Anything still unresolved (cycles / bad refs) — anchor to start_date
  for (let i = 0; i < modelTasks.length; i++) {
    if (!out[i]) {
      const t = modelTasks[i];
      const dur = Math.max(1, Math.round(Number(t.duration_days) || 1));
      out[i] = {
        ...t,
        duration_days: dur,
        start_date: startDate,
        end_date: addDays(startDate, dur - 1),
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
          tool_choice: { type: "tool", name: SCHEDULE_TOOL.name },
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
        title: data.title ?? `${estimate.name} — Construction Schedule`,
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
  dataBase64: z.string().min(10).max(28_000_000),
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
      }
    }
    if (dealId) {
      const { data: deal } = await supabase
        .from("deals")
        .select("id, address, city, state, max_buildable_sf, zoning_code")
        .eq("id", dealId)
        .maybeSingle();
      if (deal) {
        contextLines.push(
          `Linked deal: ${[deal.address, deal.city, deal.state].filter(Boolean).join(", ")}`,
        );
        if (deal.zoning_code) contextLines.push(`Zoning: ${deal.zoning_code}`);
        if (deal.max_buildable_sf) contextLines.push(`Max buildable SF: ${deal.max_buildable_sf}`);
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

    userBlocks.push({
      type: "text",
      text: `${hasPlans ? `The attached construction plan set(s) (${data.planFiles.map((f) => f.name).join(", ")}) are the primary source. Read them and determine: property type (single-family, townhome, duplex, multifamily), number of units, total square footage, number of stories, foundation type, roof type, and anything else that drives sequencing.\n\n` : ""}${contextLines.length ? `Project context:\n${contextLines.join("\n")}\n\n` : ""}${answerLines.length ? `Answers the builder gave:\n${answerLines.join("\n")}\n\n` : ""}Start date: ${data.startDate}

Emit the full phased schedule now via emit_schedule, tailored to THIS property (scale durations to the square footage, unit count, and story count; include stair framing/finish tasks only if there is more than one story; match the roofing and foundation tasks to what the property actually uses). Keep task names short (<= 6 words). Include material_order tasks for long-lead items ahead of their dependent build tasks, and end each major phase with its required inspection. Also fill property_summary with what you determined about the property.`,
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
          tool_choice: { type: "tool", name: SCHEDULE_TOOL.name },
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
      (data.address ? `${data.address} — Construction Schedule` : "Construction Schedule");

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
