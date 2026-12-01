import { fetchGeminiMessages, getGeminiApiKey } from "@/lib/gemini-client.server";
import type { Tables } from "@/integrations/supabase/types";
// Foreman's daily portfolio briefing.
//
// Deterministic snapshot gathering + one Claude call per account. All math
// (days in stage, overdue counts, estimate totals) is computed here so the
// model reasons over facts instead of recomputing numbers.
//
// Server-only: uses the service-role client. Never import from client code.
import { MODEL } from "@/lib/ai-model";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

export type BriefingAlert = {
  severity: "critical" | "warning" | "info";
  entity_kind: "deal" | "schedule" | "estimate" | "project" | "portfolio";
  entity_id: string | null;
  entity_label: string;
  title: string;
  detail: string;
};

export type BriefingAction = {
  priority: "high" | "medium" | "low";
  entity_kind: "deal" | "schedule" | "estimate" | "project" | "portfolio";
  entity_id: string | null;
  entity_label: string;
  action: string;
  why: string;
};

export type BriefingPayload = {
  greeting: string;
  summary: string;
  alerts: BriefingAlert[];
  actions: BriefingAction[];
};

export class AiDeniedError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = "AiDeniedError";
  }
}

const BRIEFING_TOOL = {
  name: "emit_briefing",
  description: "Emit today's portfolio briefing for this account.",
  input_schema: {
    type: "object",
    properties: {
      greeting: {
        type: "string",
        description:
          "One or two warm, plain-spoken opening sentences, as if written by a seasoned construction/development partner reviewing the book this morning.",
      },
      summary: {
        type: "string",
        description:
          "A 2-4 sentence read on where the portfolio stands today: momentum, money, and the single biggest thing to watch.",
      },
      alerts: {
        type: "array",
        description:
          "Specific problems found while reviewing each deal, schedule and estimate. Only include alerts backed by the data provided. Order most urgent first. This is a complete audit — cover every item that warrants a flag. Max 25.",
        items: {
          type: "object",
          properties: {
            severity: { type: "string", enum: ["critical", "warning", "info"] },
            entity_kind: {
              type: "string",
              enum: ["deal", "schedule", "estimate", "project", "portfolio"],
            },
            entity_id: {
              type: ["string", "null"],
              description: "The id of the deal/schedule/estimate/project from the snapshot, or null for portfolio-level.",
            },
            entity_label: { type: "string", description: "Human name, e.g. the deal address." },
            title: { type: "string", description: "Short headline, under 80 chars." },
            detail: {
              type: "string",
              description: "1-2 sentences citing the concrete numbers behind the flag.",
            },
          },
          required: ["severity", "entity_kind", "entity_id", "entity_label", "title", "detail"],
        },
      },
      actions: {
        type: "array",
        description: "Concrete next steps the team can take today, most important first. Max 15.",
        items: {
          type: "object",
          properties: {
            priority: { type: "string", enum: ["high", "medium", "low"] },
            entity_kind: {
              type: "string",
              enum: ["deal", "schedule", "estimate", "project", "portfolio"],
            },
            entity_id: { type: ["string", "null"] },
            entity_label: { type: "string" },
            action: { type: "string", description: "Imperative, specific, one line." },
            why: { type: "string", description: "One sentence of reasoning." },
          },
          required: ["priority", "entity_kind", "entity_id", "entity_label", "action", "why"],
        },
      },
    },
    required: ["greeting", "summary", "alerts", "actions"],
  },
} as const;

const SYSTEM_PROMPT = `You are Foreman, the AI development partner inside Builtraa. Every morning you review the team's entire portfolio — every project, every deal, every schedule, every estimate — and write them a short internal brief.

You are given a factual snapshot. Every number in it was computed deterministically; trust it, cite it, and never invent data that is not there.

REVIEW PRIORITY — walk the book in this exact order:

1. ACTIVE PROJECTS (preconstruction / permitting / construction / disposition / completed):
   - Cost overages: flag if estimated_cost exceeds budget by >5% — cite exact dollar and % over
   - Lapsing schedules: flag any schedule where lapsing=YES — name the schedule and days overdue
   - Delayed lender draws: flag any estimate where pending_draws > 0 — cite amount and days overdue
   - Compliance items: flag if compliance_checklist_items > 0 or permit_status=not_analyzed
   - Overdue tasks and stalled progress

2. PIPELINE — ACQUISITION stage deals:
   - Timeline in stage, open checklist items, overdue items, compliance/permit flags
   - Deals parked here 5+ days without update need a go/no-go nudge

3. PIPELINE — DESIGN stage deals:
   - Permit status, estimate readiness, stale estimates

4. PIPELINE — FEASIBILITY stage deals:
   - Missing fundamentals: zoning code, setbacks, buildable SF, ARV

5. PIPELINE — OTHER / UNCLASSIFIED deals:
   - Deals parked in any stage 14+ days with no update
   - Deals marked GO that never converted to a project

6. ESTIMATES: drafts sitting idle, thin or negative spread vs ARV, benchmark-flagged items, items with no vendor
7. ORDERS: in-progress orders, stalled fulfillment

Tone: direct, human, no filler, no hype, no emoji. Write like a partner who actually walked the jobs. Be specific — name the property and the number. If the portfolio is quiet, say so plainly and keep the alert list short rather than manufacturing concerns.

Completeness: audit the entire book. Only the three most urgent alerts and three highest-priority actions are shown on the dashboard; the rest appear in the downloadable full portfolio review PDF. So order both lists strictly by urgency/priority — the top of each list must be the things that matter most today — but do not truncate the audit yourself.

You MUST respond by calling emit_briefing.`;

const dayDiff = (iso: string | null | undefined) =>
  iso == null ? null : Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);

const num = (v: unknown) => (v == null ? 0 : Number(v) || 0);

export type AccountSnapshot = {
  ownerId: string;
  companyId: string | null;
  text: string;
  stats: Record<string, unknown>;
  isEmpty: boolean;
  drawAlerts: BriefingAlert[];
  drawActions: BriefingAction[];
};

/** Build a compact, factual snapshot of one account's whole portfolio. */
export async function buildAccountSnapshot(
  supabase: any,
  ownerId: string,
): Promise<AccountSnapshot> {
  const [
    dealsRes,
    checklistRes,
    projectsRes,
    schedulesRes,
    scheduleTasksRes,
    estimatesRes,
    estimateItemsRes,
    ordersRes,
    tasksRes,
    companyRes,
  ] = await Promise.all([
    supabase
      .from("deals")
      .select(
        "id, address, city, state, status, lifecycle, decision, strategy, zoning_code, setbacks_front, max_buildable_sf, arv_estimate, converted_to_project, created_at, updated_at",
      )
      .eq("owner_id", ownerId)
      .order("updated_at", { ascending: false })
      .limit(120),
    supabase
      .from("deal_checklist_items")
      .select("id, deal_id, title, done, due_date, assignee")
      .eq("owner_id", ownerId)
      .eq("done", false)
      .limit(500),
    supabase
      .from("projects")
      .select("id, name, status, phase, progress_pct, target_completion, contract_value, deal_id, updated_at")
      .eq("owner_id", ownerId)
      .limit(120),
    supabase
      .from("schedules")
      .select("id, title, project_id, deal_id, estimate_id, start_date, schedule_type, updated_at")
      .eq("owner_id", ownerId)
      .limit(120),
    supabase
      .from("schedule_tasks")
      .select("id, schedule_id, name, phase, status, start_date, end_date, task_type, assignee, vendor_id")
      .eq("owner_id", ownerId)
      .limit(2000),
    supabase
      .from("estimates")
      .select("id, name, status, deal_id, project_id, tax_pct, margin_pct, estimate_type, updated_at, created_at, draw_schedule")
      .eq("owner_id", ownerId)
      .limit(120),
    supabase
      .from("estimate_items")
      .select("estimate_id, quantity, unit_cost, markup_pct, benchmark_flag, vendor_id")
      .eq("owner_id", ownerId)
      .limit(4000),
    supabase
      .from("orders")
      .select("id, status, total, deal_id, created_at")
      .eq("owner_id", ownerId)
      .limit(200),
    supabase
      .from("tasks")
      .select("id, project_id, title, status, due_date, assignee")
      .eq("owner_id", ownerId)
      .neq("status", "done")
      .limit(500),
    supabase.from("companies").select("id, name").eq("owner_id", ownerId).maybeSingle(),
  ]);

  const deals: any[] = dealsRes.data ?? [];
  const today = new Date().toISOString().slice(0, 10);
  const dealIds = deals.map((deal) => deal.id as string);
  const funding = dealIds.length
    ? await supabase.from("project_funding").select("deal_id, mode, days_to_fund, funding_draws(*)").in("deal_id", dealIds)
    : null;
  if (funding?.error) {
    const msg = funding.error.message || "";
    const missingTable = funding.error.code === "PGRST205" || funding.error.code === "42P01" || msg.includes("schema cache") || msg.includes("does not exist");
    if (!missingTable) throw new Error(msg);
  }
  type Funding = Pick<Tables<"project_funding">, "deal_id" | "mode" | "days_to_fund"> & {
    funding_draws: Tables<"funding_draws">[];
  };
  const fundingByDeal = new Map(((!funding?.error && Array.isArray(funding?.data) ? funding.data : []) as Funding[]).map((row) => [row.deal_id, row]));
  const drawAlerts: BriefingAlert[] = [];
  const drawActions: BriefingAction[] = [];
  const overdueFunding = new Map<string, { count: number; totalAmount: number; actions: string[] }>();
  for (const row of fundingByDeal.values()) {
    if (row.mode !== "loan" && row.mode !== "lender") continue;
    const overdue = { count: 0, totalAmount: 0, actions: [] as string[] };
    for (const draw of row.funding_draws) {
      const submitted = draw.date_submitted ?? draw.date_requested;
      const remaining = Number(draw.amount_requested) - Number(draw.amount_funded ?? 0);
      if (!submitted || remaining <= 0) continue;
      const age = Math.floor((Date.parse(today) - Date.parse(submitted)) / 86400000);
      if (age <= (row.days_to_fund ?? 10)) continue;
      overdue.count++;
      overdue.totalAmount += remaining;
      overdue.actions.push(`Draw #${draw.draw_number}: $${remaining.toLocaleString("en-US")} unfunded after ${age} days. Follow up with the lender and confirm the disbursement date.`);
    }
    overdueFunding.set(row.deal_id, overdue);
    if (overdue.count) {
      const deal = deals.find((item) => item.id === row.deal_id);
      const entity = {
        entity_kind: "deal" as const, entity_id: row.deal_id,
        entity_label: deal?.address ?? "Project",
      };
      drawAlerts.push({ ...entity, severity: "warning", title: "Overdue lender funding",
        detail: overdue.actions.join(" ") });
      drawActions.push({ ...entity, priority: "high", action: "Follow up with the lender and confirm the disbursement date.",
        why: `${overdue.count} submitted draw(s) remain unfunded by $${overdue.totalAmount.toLocaleString("en-US")}.` });
    }
  }
  const checklist: any[] = checklistRes.data ?? [];
  const projects: any[] = projectsRes.data ?? [];
  const schedules: any[] = schedulesRes.data ?? [];
  const scheduleTasks: any[] = scheduleTasksRes.data ?? [];
  const estimates: any[] = estimatesRes.data ?? [];
  const estimateItems: any[] = estimateItemsRes.data ?? [];
  const orders: any[] = ordersRes.data ?? [];
  const tasks: any[] = tasksRes.data ?? [];



  // ---- estimate totals ----
  const itemsByEstimate = new Map<string, any[]>();
  for (const it of estimateItems) {
    const list = itemsByEstimate.get(it.estimate_id) ?? [];
    list.push(it);
    itemsByEstimate.set(it.estimate_id, list);
  }
  const estimateTotals = new Map<string, { total: number; items: number; flagged: number; noVendor: number }>();
  for (const est of estimates) {
    const items = itemsByEstimate.get(est.id) ?? [];
    const base = items.reduce(
      (s, it) => s + num(it.quantity) * num(it.unit_cost) * (1 + num(it.markup_pct) / 100),
      0,
    );
    const total = base * (1 + num(est.tax_pct) / 100) * (1 + num(est.margin_pct) / 100);
    estimateTotals.set(est.id, {
      total: Math.round(total),
      items: items.length,
      flagged: items.filter((i) => i.benchmark_flag).length,
      noVendor: items.filter((i) => !i.vendor_id).length,
    });
  }

  // ---- schedule health ----
  const tasksBySchedule = new Map<string, any[]>();
  for (const t of scheduleTasks) {
    const list = tasksBySchedule.get(t.schedule_id) ?? [];
    list.push(t);
    tasksBySchedule.set(t.schedule_id, list);
  }

  const checklistByDeal = new Map<string, any[]>();
  for (const c of checklist) {
    const list = checklistByDeal.get(c.deal_id) ?? [];
    list.push(c);
    checklistByDeal.set(c.deal_id, list);
  }

  // ---- compliance keyword filter (permit/inspection/compliance/zoning/certificate) ----
  const COMPLIANCE_KEYWORDS = ["permit", "inspection", "compliance", "zoning", "certificate", "hoa", "fire", "egress"];
  const isComplianceItem = (title: string) =>
    COMPLIANCE_KEYWORDS.some((kw) => title.toLowerCase().includes(kw));

  // ---- lender draw delay detection ----
  // draw_schedule is stored as JSON: [{label, due_date, amount, status}] or similar
  const parsePendingDraws = (drawSchedule: any): { count: number; totalAmount: number } => {
    if (!drawSchedule) return { count: 0, totalAmount: 0 };
    const draws = Array.isArray(drawSchedule) ? drawSchedule : Array.isArray(drawSchedule.draws) ? drawSchedule.draws : [];
    const overdue = draws.filter(
      (d: any) => d.due_date && d.due_date < today && d.status !== "paid" && d.status !== "complete",
    );
    const totalAmount = overdue.reduce((s: number, d: any) => s + num(d.amount), 0);
    return { count: overdue.length, totalAmount: Math.round(totalAmount) };
  };

  const lines: string[] = [];
  lines.push(`TODAY: ${today}`);
  lines.push(`COMPANY: ${companyRes.data?.name ?? "(no company profile)"}`);
  lines.push("");

  // ---- PRIORITY 1: ACTIVE PROJECTS ----
  // Lifecycle values: preconstruction | permitting | construction | disposition | completed
  const ACTIVE_LIFECYCLES = ["preconstruction", "permitting", "construction", "disposition", "completed"];
  const activeDeals = deals.filter((d: any) => ACTIVE_LIFECYCLES.includes(d.lifecycle));

  lines.push(`=== PRIORITY 1: ACTIVE PROJECTS (${activeDeals.length}) ===`);
  if (activeDeals.length === 0) lines.push("(none — portfolio is in pipeline/evaluation phase)");
  for (const d of activeDeals) {
    const inStage = dayDiff(d.updated_at);
    const age = dayDiff(d.created_at);
    const open = checklistByDeal.get(d.id) ?? [];
    const overdue = open.filter((c) => c.due_date && c.due_date < today).length;
    const complianceItems = open.filter((c) => isComplianceItem(c.title ?? ""));
    const est = estimates.filter((e) => e.deal_id === d.id);
    const estTotal = est.reduce((s, e) => s + (estimateTotals.get(e.id)?.total ?? 0), 0);

    // Cost overage vs linked project budget
    const linkedProject = projects.find((p: any) => p.deal_id === d.id);
    const budget = num(linkedProject?.contract_value);
    const costOverage = budget > 0 ? Math.round(estTotal - budget) : null;
    const costOveragePct = budget > 0 ? ((((estTotal - budget) / budget) * 100).toFixed(1)) : "N/A";

    // Pending lender draws across all estimates for this deal
    const allDraws = overdueFunding.get(d.id) ?? est.reduce(
      (acc, e) => {
        const { count, totalAmount } = parsePendingDraws(e.draw_schedule);
        return { count: acc.count + count, totalAmount: acc.totalAmount + totalAmount };
      },
      { count: 0, totalAmount: 0 },
    );

    lines.push(
      [
        `- id=${d.id}`,
        `address="${d.address}${d.city ? `, ${d.city}` : ""}${d.state ? `, ${d.state}` : ""}"`,
        `lifecycle=${d.lifecycle}`,
        `days_since_update=${inStage}`,
        `deal_age_days=${age}`,
        `decision=${d.decision ?? "none"}`,
        `converted_to_project=${d.converted_to_project ? "yes" : "no"}`,
        `budget=${budget || "none"}`,
        `estimated_cost=${estTotal || "none"}`,
        costOverage !== null ? `cost_overage=${costOverage} (${costOveragePct}%)` : "cost_overage=N/A",
        `pending_lender_draws=${allDraws.count}`,
        ...(overdueFunding.get(d.id)?.actions ?? []),
        allDraws.count > 0 ? `overdue_draw_amount=$${allDraws.totalAmount.toLocaleString("en-US")}` : "",
        `open_checklist_items=${open.length}`,
        `overdue_checklist_items=${overdue}`,
        `compliance_checklist_items=${complianceItems.length}`,
        `permit_status=${d.permit_ai_result ? "analyzed" : "not_analyzed"}`,
      ]
        .filter(Boolean)
        .join(" | "),
    );
  }
  lines.push("");

  // ---- PRIORITY 2: PIPELINE — ACQUISITION stage ----
  const acquisitionKeywords = ["acquisition", "under contract", "contract", "closing", "due diligence"];
  const pipelineDeals = deals.filter((d: any) => !ACTIVE_LIFECYCLES.includes(d.lifecycle));
  const acquisitionDeals = pipelineDeals.filter((d: any) =>
    acquisitionKeywords.some((kw) => String(d.status ?? "").toLowerCase().includes(kw)),
  );

  lines.push(`=== PRIORITY 2: PIPELINE — ACQUISITION (${acquisitionDeals.length}) ===`);
  if (acquisitionDeals.length === 0) lines.push("(none)");
  for (const d of acquisitionDeals) {
    const inStage = dayDiff(d.updated_at);
    const open = checklistByDeal.get(d.id) ?? [];
    const overdue = open.filter((c) => c.due_date && c.due_date < today).length;
    const complianceItems = open.filter((c) => isComplianceItem(c.title ?? ""));
    lines.push(
      [
        `- id=${d.id}`,
        `address="${d.address}${d.city ? `, ${d.city}` : ""}"`,
        `stage=${d.status}`,
        `days_since_update=${inStage}`,
        `decision=${d.decision ?? "none"}`,
        `open_checklist_items=${open.length}`,
        `overdue_checklist_items=${overdue}`,
        `compliance_checklist_items=${complianceItems.length}`,
        `permit_status=${d.permit_ai_result ? "analyzed" : "not_analyzed"}`,
        `arv=${d.arv_estimate ?? "MISSING"}`,
      ].join(" | "),
    );
  }
  lines.push("");

  // ---- PRIORITY 3: PIPELINE — DESIGN stage ----
  const designKeywords = ["design", "architecture", "architect", "drawings", "plans"];
  const designDeals = pipelineDeals.filter(
    (d: any) =>
      !acquisitionDeals.includes(d) &&
      designKeywords.some((kw) => String(d.status ?? "").toLowerCase().includes(kw)),
  );

  lines.push(`=== PRIORITY 3: PIPELINE — DESIGN (${designDeals.length}) ===`);
  if (designDeals.length === 0) lines.push("(none)");
  for (const d of designDeals) {
    const inStage = dayDiff(d.updated_at);
    const est = estimates.filter((e) => e.deal_id === d.id);
    lines.push(
      [
        `- id=${d.id}`,
        `address="${d.address}${d.city ? `, ${d.city}` : ""}"`,
        `stage=${d.status}`,
        `days_since_update=${inStage}`,
        `permit_status=${d.permit_ai_result ? "analyzed" : "not_analyzed"}`,
        `estimates=${est.length}`,
        `zoning=${d.zoning_code ?? "MISSING"}`,
      ].join(" | "),
    );
  }
  lines.push("");

  // ---- PRIORITY 4: PIPELINE — FEASIBILITY stage ----
  const feasibilityKeywords = ["feasibility", "underwriting", "analysis", "strategy", "evaluate"];
  const feasibilityDeals = pipelineDeals.filter(
    (d: any) =>
      !acquisitionDeals.includes(d) &&
      !designDeals.includes(d) &&
      feasibilityKeywords.some((kw) => String(d.status ?? "").toLowerCase().includes(kw)),
  );

  lines.push(`=== PRIORITY 4: PIPELINE — FEASIBILITY (${feasibilityDeals.length}) ===`);
  if (feasibilityDeals.length === 0) lines.push("(none)");
  for (const d of feasibilityDeals) {
    const inStage = dayDiff(d.updated_at);
    lines.push(
      [
        `- id=${d.id}`,
        `address="${d.address}${d.city ? `, ${d.city}` : ""}"`,
        `stage=${d.status}`,
        `days_since_update=${inStage}`,
        `decision=${d.decision ?? "none"}`,
        `zoning=${d.zoning_code ?? "MISSING"}`,
        `setbacks=${d.setbacks_front == null ? "MISSING" : "present"}`,
        `max_buildable_sf=${d.max_buildable_sf ?? "MISSING"}`,
        `arv=${d.arv_estimate ?? "MISSING"}`,
      ].join(" | "),
    );
  }
  lines.push("");

  // ---- PRIORITY 5: PIPELINE — OTHER / UNCLASSIFIED ----
  const classifiedPipelineIds = new Set([
    ...acquisitionDeals.map((d: any) => d.id),
    ...designDeals.map((d: any) => d.id),
    ...feasibilityDeals.map((d: any) => d.id),
  ]);
  const otherPipelineDeals = pipelineDeals.filter((d: any) => !classifiedPipelineIds.has(d.id));

  lines.push(`=== PRIORITY 5: PIPELINE — OTHER (${otherPipelineDeals.length}) ===`);
  if (otherPipelineDeals.length === 0) lines.push("(none)");
  for (const d of otherPipelineDeals) {
    const inStage = dayDiff(d.updated_at);
    const age = dayDiff(d.created_at);
    const open = checklistByDeal.get(d.id) ?? [];
    const overdue = open.filter((c) => c.due_date && c.due_date < today).length;
    const est = estimates.filter((e) => e.deal_id === d.id);
    const estTotal = est.reduce((s, e) => s + (estimateTotals.get(e.id)?.total ?? 0), 0);
    lines.push(
      [
        `- id=${d.id}`,
        `address="${d.address}${d.city ? `, ${d.city}` : ""}${d.state ? `, ${d.state}` : ""}"`,
        `stage=${d.status}`,
        `days_since_update=${inStage}`,
        `deal_age_days=${age}`,
        `decision=${d.decision ?? "none"}`,
        `strategy=${d.strategy ?? "none"}`,
        `zoning=${d.zoning_code ?? "MISSING"}`,
        `setbacks=${d.setbacks_front == null ? "MISSING" : "present"}`,
        `max_buildable_sf=${d.max_buildable_sf ?? "MISSING"}`,
        `arv=${d.arv_estimate ?? "MISSING"}`,
        `converted_to_project=${d.converted_to_project ? "yes" : "no"}`,
        `open_checklist_items=${open.length}`,
        `overdue_checklist_items=${overdue}`,
        `estimates=${est.length}`,
        `estimated_cost=${estTotal || "none"}`,
      ].join(" | "),
    );
  }
  lines.push("");

  lines.push(`=== PROJECTS UNDER MANAGEMENT (${projects.length}) ===`);
  if (projects.length === 0) lines.push("(none)");
  for (const p of projects) {
    const openTasks = tasks.filter((t) => t.project_id === p.id);
    const overdueTasks = openTasks.filter((t) => t.due_date && t.due_date < today).length;
    lines.push(
      [
        `- id=${p.id}`,
        `name="${p.name}"`,
        `status=${p.status}`,
        `phase=${p.phase}`,
        `progress_pct=${p.progress_pct}`,
        `target_completion=${p.target_completion ?? "none"}`,
        `contract_value=${p.contract_value ?? "none"}`,
        `days_since_update=${dayDiff(p.updated_at)}`,
        `open_tasks=${openTasks.length}`,
        `overdue_tasks=${overdueTasks}`,
      ].join(" | "),
    );
  }
  lines.push("");

  let totalOverdueScheduleTasks = 0;
  lines.push(`=== SCHEDULES (${schedules.length}) ===`);
  if (schedules.length === 0) lines.push("(none)");
  for (const s of schedules) {
    const st = tasksBySchedule.get(s.id) ?? [];
    const done = st.filter((t) => t.status === "done" || t.status === "complete").length;
    const overdue = st.filter(
      (t) => t.end_date && t.end_date < today && t.status !== "done" && t.status !== "complete",
    );
    totalOverdueScheduleTasks += overdue.length;
    const lastEnd = st.map((t) => t.end_date).filter(Boolean).sort().slice(-1)[0] ?? "none";
    const worst = overdue
      .slice()
      .sort((a, b) => String(a.end_date).localeCompare(String(b.end_date)))
      .slice(0, 3)
      .map((t) => `${t.name} (${t.task_type}, due ${t.end_date})`);
    const unassigned = st.filter((t) => !t.assignee && !t.vendor_id).length;

    // Lapsing = has overdue tasks AND no task completed in last 7 days
    const recentlyCompleted = st.some(
      (t) =>
        (t.status === "done" || t.status === "complete") &&
        t.end_date && dayDiff(t.end_date) != null && (dayDiff(t.end_date) ?? 999) <= 7,
    );
    const isLapsing = overdue.length > 0 && !recentlyCompleted;

    lines.push(
      [
        `- id=${s.id}`,
        `title="${s.title}"`,
        `type=${s.schedule_type}`,
        `project_id=${s.project_id ?? "none"}`,
        `deal_id=${s.deal_id ?? "none"}`,
        `start=${s.start_date}`,
        `last_task_end=${lastEnd}`,
        `tasks=${st.length}`,
        `complete=${done}`,
        `overdue=${overdue.length}`,
        `lapsing=${isLapsing ? "YES" : "no"}`,
        `unassigned_tasks=${unassigned}`,
        `days_since_update=${dayDiff(s.updated_at)}`,
        overdue.length ? `worst_late=[${worst.join("; ")}]` : "",
      ]
        .filter(Boolean)
        .join(" | "),
    );
  }
  lines.push("");

  lines.push(`=== ESTIMATES (${estimates.length}) ===`);
  if (estimates.length === 0) lines.push("(none)");
  for (const e of estimates) {
    const t = estimateTotals.get(e.id);
    const deal = deals.find((d: any) => d.id === e.deal_id);
    const arv = deal?.arv_estimate == null ? null : Number(deal.arv_estimate);
    const spread = arv != null && t ? Math.round(arv - t.total) : null;
    const { count: pendingDraws, totalAmount: pendingDrawAmt } = overdueFunding.get(e.deal_id) ?? parsePendingDraws(e.draw_schedule);
    lines.push(
      [
        `- id=${e.id}`,
        `name="${e.name}"`,
        `status=${e.status}`,
        `type=${e.estimate_type}`,
        `deal_id=${e.deal_id ?? "none"}`,
        `project_id=${e.project_id ?? "none"}`,
        `line_items=${t?.items ?? 0}`,
        `total=${t?.total ?? 0}`,
        `benchmark_flagged_items=${t?.flagged ?? 0}`,
        `items_without_vendor=${t?.noVendor ?? 0}`,
        `deal_arv=${arv ?? "none"}`,
        `spread_vs_arv=${spread ?? "n/a"}`,
        `pending_lender_draws=${pendingDraws}`,
        pendingDraws > 0 ? `overdue_draw_amount=$${pendingDrawAmt.toLocaleString("en-US")}` : "",
        `days_since_update=${dayDiff(e.updated_at)}`,
      ]
        .filter(Boolean)
        .join(" | "),
    );
  }
  lines.push("");

  const openOrders = orders.filter(
    (o: any) => !["delivered", "cancelled", "complete"].includes(String(o.status).toLowerCase()),
  );
  lines.push(`=== ORDERS ===`);
  lines.push(`total=${orders.length} | in_progress=${openOrders.length}`);
  for (const o of openOrders.slice(0, 20)) {
    lines.push(
      `- id=${o.id} | status=${o.status} | total=${o.total} | deal_id=${o.deal_id ?? "none"} | age_days=${dayDiff(o.created_at)}`,
    );
  }

  const stats = {
    active_projects: activeDeals.length,
    pipeline_acquisition: acquisitionDeals.length,
    pipeline_design: designDeals.length,
    pipeline_feasibility: feasibilityDeals.length,
    pipeline_other: otherPipelineDeals.length,
    deals: deals.length,
    projects: projects.length,
    schedules: schedules.length,
    estimates: estimates.length,
    open_checklist_items: checklist.length,
    open_project_tasks: tasks.length,
    overdue_schedule_tasks: totalOverdueScheduleTasks,
    orders_in_progress: openOrders.length,
    portfolio_arv: deals.reduce((s: number, d: any) => s + num(d.arv_estimate), 0),
    estimated_cost: Array.from(estimateTotals.values()).reduce((s, t) => s + t.total, 0),
  };

  return {
    ownerId,
    companyId: companyRes.data?.id ?? null,
    text: lines.join("\n"),
    stats,
    drawAlerts,
    drawActions,
    isEmpty: deals.length === 0 && projects.length === 0 && estimates.length === 0 && schedules.length === 0,
  };
}



/** One Claude call. Throws AiDeniedError on 402/403/429 so callers can trip the breaker. */
export async function runBriefingModel(snapshot: AccountSnapshot): Promise<BriefingPayload> {
  const { getClaudeApiKey } = await import("@/lib/ai-config.server");
  const apiKey = await getClaudeApiKey({ userId: snapshot.ownerId });
  if (!apiKey) throw new Error("Missing Claude API key. Please configure it in Settings -> Integrations -> AI.");

  const res = await fetchGeminiMessages({
      model: MODEL,
      max_tokens: 8192,
      system: SYSTEM_PROMPT,
      tools: [BRIEFING_TOOL],
      tool_choice: { type: "auto" },
      messages: [
        {
          role: "user",
          content: `Here is this morning's portfolio snapshot. Review every deal, schedule and estimate individually, then emit the briefing.\n\n${snapshot.text}`,
        },
      ],
    });

  if (!res.ok) {
    const body = await res.text();
    if (res.status === 402 || res.status === 403 || res.status === 429) {
      throw new AiDeniedError(res.status, `Anthropic ${res.status}: ${body.slice(0, 400)}`);
    }
    throw new Error(`Anthropic ${res.status}: ${body.slice(0, 400)}`);
  }

  const json: any = await res.json();
  const block = (json.content ?? []).find((b: any) => b.type === "tool_use" && b.name === "emit_briefing");
  if (!block) throw new Error(`Model did not emit a briefing (stop_reason=${json.stop_reason})`);
  const input = block.input ?? {};
  return {
    greeting: String(input.greeting ?? ""),
    summary: String(input.summary ?? ""),
    alerts: Array.isArray(input.alerts) ? input.alerts.slice(0, 25) : [],
    actions: Array.isArray(input.actions) ? input.actions.slice(0, 15) : [],
  };
}

/** Eastern-time calendar date, used as the briefing's day key. */
export function easternDate(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/**
 * Generate (or regenerate) one account's briefing for a given date.
 * Idempotent on (owner_id, briefing_date).
 */
export async function generateBriefingForOwner(
  supabase: any,
  ownerId: string,
  opts: { date?: string; generatedBy?: "cron" | "manual"; force?: boolean } = {},
): Promise<{ status: "created" | "skipped" | "failed"; error?: string }> {
  const date = opts.date ?? easternDate();
  const generatedBy = opts.generatedBy ?? "cron";

  const { data: existing } = await supabase
    .from("foreman_briefings")
    .select("id, status")
    .eq("owner_id", ownerId)
    .eq("briefing_date", date)
    .maybeSingle();

  if (existing && existing.status === "complete" && !opts.force) {
    return { status: "skipped" };
  }

  const snapshot = await buildAccountSnapshot(supabase, ownerId);

  const base = {
    owner_id: ownerId,
    company_id: snapshot.companyId,
    briefing_date: date,
    generated_by: generatedBy,
    stats: snapshot.stats,
    model: MODEL,
  };

  if (snapshot.isEmpty) {
    const payload: BriefingPayload = {
      greeting: "Good morning — nothing on the board yet.",
      summary:
        "There are no deals, schedules or estimates to review this morning. Add a property and I'll start tracking it here every day.",
      alerts: [],
      actions: [],
    };
    await upsertBriefing(supabase, { ...base, ...payload, status: "complete", error: null, completed_at: new Date().toISOString() });
    return { status: "created" };
  }

  try {
    const payload = await runBriefingModel(snapshot);
    if (snapshot.drawAlerts.length) {
      payload.summary = "Submitted lender draws are overdue for funding. " + payload.summary;
      payload.alerts = [...snapshot.drawAlerts, ...payload.alerts].slice(0, 25);
      payload.actions = [...snapshot.drawActions, ...payload.actions].slice(0, 15);
    }
    await upsertBriefing(supabase, {
      ...base,
      ...payload,
      status: "complete",
      error: null,
      completed_at: new Date().toISOString(),
    });
    return { status: "created" };
  } catch (err: any) {
    await upsertBriefing(supabase, {
      ...base,
      greeting: null,
      summary: null,
      alerts: [],
      actions: [],
      status: "failed",
      error: String(err?.message ?? err).slice(0, 1000),
      completed_at: new Date().toISOString(),
    });
    throw err;
  }
}

async function upsertBriefing(supabase: any, row: Record<string, unknown>) {
  const { error } = await supabase
    .from("foreman_briefings")
    .upsert(row, { onConflict: "owner_id,briefing_date" });
  if (error) throw new Error(`briefing upsert failed: ${error.message}`);
}
