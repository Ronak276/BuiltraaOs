import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { deriveLineCosting, rollupCosting, type CostingItem, type BillsIndex } from "@/lib/estimate-costing";

type DB = SupabaseClient<Database>;

/**
 * Read-only portfolio analytics tools for Foreman.
 *
 * Every query runs through the caller's RLS-scoped Supabase client, so the
 * agent can only ever read the signed-in account's own data. Nothing here
 * writes.
 */
export const ANALYTICS_TOOLS = [
  {
    name: "resolve_entity",
    description:
      "Resolve a free-text reference the user made ('this project', '123 Main St', 'the Placida lot') into concrete deal / project / estimate / schedule ids. Call this FIRST whenever the user references a property by name or address and you don't already have its id.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Address fragment, project name, or estimate name." },
      },
      required: ["query"],
    },
  },
  {
    name: "get_portfolio_overview",
    description:
      "High-level roll-up of the entire account: deals by status/decision, projects under construction, estimate value, order spend, open task counts, overdue schedule tasks. Use for portfolio-level questions.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "get_project_financials",
    description:
      "Budget and cost picture for one property. Returns the latest estimate with contract/budget total, actual cost to date, cost to complete, projected cost, variance, category breakdown, bills, and order spend. Use for 'what is our construction budget', 'are we over budget', 'what have we spent'.",
    input_schema: {
      type: "object",
      properties: {
        deal_id: { type: "string" },
        project_id: { type: "string" },
        estimate_id: { type: "string", description: "Use a specific estimate instead of the latest one." },
      },
    },
  },
  {
    name: "get_schedule_lookahead",
    description:
      "Tasks scheduled in a forward window (default the next 7 days) plus anything overdue. Returns task name, phase, dates, status, assignee and vendor. Use for 'what's coming up this week', 'what's next on site', 'who is doing what'.",
    input_schema: {
      type: "object",
      properties: {
        deal_id: { type: "string" },
        project_id: { type: "string" },
        schedule_id: { type: "string" },
        days: { type: "number", description: "Look-ahead window in days. Default 7." },
      },
    },
  },
  {
    name: "get_open_tasks",
    description:
      "Open to-dos across the account: project tasks, deal checklist items and incomplete schedule tasks, with owner and due date. Use for 'what's open', 'what's overdue', 'what does Maria owe me'.",
    input_schema: {
      type: "object",
      properties: {
        deal_id: { type: "string" },
        project_id: { type: "string" },
        assignee: { type: "string", description: "Filter by owner name fragment." },
        overdue_only: { type: "boolean" },
      },
    },
  },
  {
    name: "get_deal_dossier",
    description:
      "Everything on record for one deal: address, status, decision, zoning and buildable envelope, ARV, acquisition/contract terms, attached estimates and schedules, orders placed, and document count. Use for 'give me the full picture on X'.",
    input_schema: {
      type: "object",
      properties: { deal_id: { type: "string" } },
      required: ["deal_id"],
    },
  },
  {
    name: "get_daily_logs",
    description: "Recent field daily logs for a project or deal, newest first.",
    input_schema: {
      type: "object",
      properties: {
        deal_id: { type: "string" },
        project_id: { type: "string" },
        limit: { type: "number", description: "Default 10." },
      },
    },
  },
  {
    name: "get_orders_and_services",
    description:
      "Builtraa service orders placed on the account (status, service, amount, deal, fulfillment). Use for 'what have we ordered', 'is the permit runner engaged', spend on services.",
    input_schema: {
      type: "object",
      properties: { deal_id: { type: "string" }, status: { type: "string" } },
    },
  },
] as const;

export const ANALYTICS_TOOL_NAMES: Set<string> = new Set(ANALYTICS_TOOLS.map((t) => t.name as string));

const todayISO = () => new Date().toISOString().slice(0, 10);
const addDays = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};
const num = (v: unknown) => (v == null ? 0 : Number(v) || 0);

async function latestEstimateId(
  supabase: DB,
  scope: { estimate_id?: string; deal_id?: string; project_id?: string },
): Promise<string | null> {
  if (scope.estimate_id) return scope.estimate_id;
  let q = supabase.from("estimates").select("id, updated_at").order("updated_at", { ascending: false }).limit(1);
  if (scope.deal_id) q = q.eq("deal_id", scope.deal_id);
  else if (scope.project_id) q = q.eq("project_id", scope.project_id);
  else return null;
  const { data } = await q;
  return data?.[0]?.id ?? null;
}

export async function runAnalyticsTool(
  name: string,
  rawInput: Record<string, unknown> | undefined,
  supabase: DB,
): Promise<unknown> {
  const input = (rawInput ?? {}) as Record<string, string & number & boolean> & Record<string, never>;
  const s = (k: string) => (rawInput?.[k] as string | undefined) ?? undefined;
  const n = (k: string) => (rawInput?.[k] as number | undefined) ?? undefined;
  void input;

  switch (name) {
    case "resolve_entity": {
      const query = (s("query") ?? "").trim();
      const like = `%${query}%`;
      const [deals, projects, estimates, schedules] = await Promise.all([
        supabase.from("deals").select("id, address, city, state, status, decision, project_id").ilike("address", like).limit(8),
        supabase.from("projects").select("id, name, status, phase, deal_id").ilike("name", like).limit(8),
        supabase.from("estimates").select("id, name, status, deal_id, project_id").ilike("name", like).limit(8),
        supabase.from("schedules").select("id, title, project_id, deal_id, start_date").ilike("title", like).limit(8),
      ]);
      return {
        deals: deals.data ?? [],
        projects: projects.data ?? [],
        estimates: estimates.data ?? [],
        schedules: schedules.data ?? [],
      };
    }

    case "get_portfolio_overview": {
      const today = todayISO();
      const [deals, projects, schedules, estimates, orders, checklist, tasks, overdue] = await Promise.all([
        supabase.from("deals").select("id, address, status, decision, arv_estimate, project_id, converted_to_project"),
        supabase.from("projects").select("id, name, status, phase, contract_value, progress_pct, target_completion"),
        supabase.from("schedules").select("id, title, project_id, deal_id, start_date"),
        supabase.from("estimates").select("id, name, status, deal_id, project_id, updated_at"),
        supabase.from("orders").select("id, status, amount, total, service_id, deal_id"),
        supabase.from("deal_checklist_items").select("id, done").eq("done", false),
        supabase.from("tasks").select("id, status").neq("status", "done"),
        supabase.from("schedule_tasks").select("id, name, end_date, status").lt("end_date", today).neq("status", "complete"),
      ]);

      const dealRows = deals.data ?? [];
      const byStatus: Record<string, number> = {};
      const byDecision: Record<string, number> = {};
      for (const d of dealRows) {
        byStatus[d.status ?? "Unknown"] = (byStatus[d.status ?? "Unknown"] ?? 0) + 1;
        if (d.decision) byDecision[d.decision] = (byDecision[d.decision] ?? 0) + 1;
      }

      const scheduleRows = schedules.data ?? [];
      const underConstruction = (projects.data ?? []).filter((p) =>
        scheduleRows.some((sc) => sc.project_id === p.id),
      );

      return {
        deals: {
          total: dealRows.length,
          by_status: byStatus,
          by_decision: byDecision,
          arv_sum: dealRows.reduce((t, d) => t + num(d.arv_estimate), 0),
        },
        projects: {
          total: (projects.data ?? []).length,
          under_construction: underConstruction.length,
          contract_value_sum: (projects.data ?? []).reduce((t, p) => t + num(p.contract_value), 0),
          list: underConstruction.map((p) => ({
            id: p.id,
            name: p.name,
            phase: p.phase,
            progress_pct: p.progress_pct,
            target_completion: p.target_completion,
          })),
        },
        estimates: { total: (estimates.data ?? []).length, recent: (estimates.data ?? []).slice(0, 10) },
        schedules: { total: scheduleRows.length },
        orders: {
          total: (orders.data ?? []).length,
          spend: (orders.data ?? []).reduce((t, o) => t + num(o.amount ?? o.total), 0),
        },
        open_work: {
          deal_checklist_items: (checklist.data ?? []).length,
          project_tasks: (tasks.data ?? []).length,
          overdue_schedule_tasks: (overdue.data ?? []).length,
        },
      };
    }

    case "get_project_financials": {
      const estimateId = await latestEstimateId(supabase, {
        estimate_id: s("estimate_id"),
        deal_id: s("deal_id"),
        project_id: s("project_id"),
      });
      if (!estimateId) {
        return { found: false, note: "No estimate exists yet for this property. The budget has not been built in Builtraa." };
      }
      const [{ data: estimate }, { data: items }, { data: bills }] = await Promise.all([
        supabase
          .from("estimates")
          .select("id, name, status, tax_pct, margin_pct, deal_id, project_id, updated_at, notes")
          .eq("id", estimateId)
          .maybeSingle(),
        supabase
          .from("estimate_items")
          .select(
            "id, description, category_name, line_type, quantity, unit, unit_cost, markup_pct, actual_cost, cost_to_complete, is_complete, vendor_id",
          )
          .eq("estimate_id", estimateId),
        supabase.from("estimate_item_bills").select("id, item_id, vendor_name, amount, bill_date, status").eq("estimate_id", estimateId),
      ]);

      const billsIndex: BillsIndex = {};
      for (const b of bills ?? []) {
        const key = b.item_id;
        billsIndex[key] = { total: (billsIndex[key]?.total ?? 0) + num(b.amount), count: (billsIndex[key]?.count ?? 0) + 1 };
      }

      const costingItems = (items ?? []) as unknown as CostingItem[];
      const rollup = rollupCosting(costingItems, billsIndex);

      const byCategory: Record<string, { budget: number; actual: number; projected: number; items: number }> = {};
      for (const it of costingItems) {
        const line = deriveLineCosting(it, billsIndex);
        const key = (it as unknown as { category_name?: string }).category_name ?? "Uncategorized";
        const bucket = (byCategory[key] ??= { budget: 0, actual: 0, projected: 0, items: 0 });
        bucket.budget += line.estimated;
        bucket.actual += line.actual;
        bucket.projected += line.projectedCost;
        bucket.items += 1;
      }

      const dealId = estimate?.deal_id ?? s("deal_id") ?? null;
      const { data: orders } = dealId
        ? await supabase.from("orders").select("id, status, amount, total, service_id").eq("deal_id", dealId)
        : { data: [] as Array<{ amount: number | null; total: number | null }> };

      return {
        found: true,
        estimate: {
          id: estimateId,
          name: estimate?.name,
          status: estimate?.status,
          tax_pct: estimate?.tax_pct,
          margin_pct: estimate?.margin_pct,
          updated_at: estimate?.updated_at,
          url: `/estimates/${estimateId}`,
        },
        totals: rollup,
        by_category: byCategory,
        bills: (bills ?? []).map((b) => ({
          vendor: b.vendor_name,
          amount: num(b.amount),
          date: b.bill_date,
          status: b.status,
        })),
        service_orders_spend: (orders ?? []).reduce(
          (t, o) => t + num((o as { amount?: number | null; total?: number | null }).amount ?? (o as { total?: number | null }).total),
          0,
        ),
      };
    }

    case "get_schedule_lookahead": {
      const days = n("days") ?? 7;
      const start = todayISO();
      const end = addDays(days);

      let scheduleIds: string[] | null = null;
      if (s("schedule_id")) scheduleIds = [s("schedule_id")!];
      else if (s("project_id") || s("deal_id")) {
        let q = supabase.from("schedules").select("id");
        q = s("project_id") ? q.eq("project_id", s("project_id")!) : q.eq("deal_id", s("deal_id")!);
        const { data } = await q;
        scheduleIds = (data ?? []).map((r) => r.id);
        if (!scheduleIds.length) {
          return { window: { start, end }, upcoming: [], overdue: [], note: "No schedule has been built for this property yet." };
        }
      }

      const select =
        "id, schedule_id, name, phase, task_type, start_date, end_date, duration_days, status, assignee, vendor_id, amount";

      let up = supabase.from("schedule_tasks").select(select).lte("start_date", end).gte("end_date", start).order("start_date");
      let od = supabase.from("schedule_tasks").select(select).lt("end_date", start).neq("status", "complete").order("end_date");
      if (scheduleIds) {
        up = up.in("schedule_id", scheduleIds);
        od = od.in("schedule_id", scheduleIds);
      }
      const [{ data: upcoming }, { data: overdue }] = await Promise.all([up.limit(60), od.limit(40)]);

      const vendorIds = [...new Set([...(upcoming ?? []), ...(overdue ?? [])].map((t) => t.vendor_id).filter(Boolean))] as string[];
      const vendorMap: Record<string, string> = {};
      if (vendorIds.length) {
        const { data: vendors } = await supabase.from("company_vendors").select("id, name").in("id", vendorIds);
        for (const v of vendors ?? []) vendorMap[v.id] = v.name;
      }
      const decorate = (t: { vendor_id: string | null }) => ({
        ...t,
        vendor_name: t.vendor_id ? (vendorMap[t.vendor_id] ?? null) : null,
      });

      return {
        window: { start, end, days },
        upcoming: (upcoming ?? []).map(decorate),
        overdue: (overdue ?? []).map(decorate),
      };
    }

    case "get_open_tasks": {
      const today = todayISO();
      const overdueOnly = (rawInput?.["overdue_only"] as boolean | undefined) ?? false;
      const assignee = s("assignee");

      let projectTasksQ = supabase
        .from("tasks")
        .select("id, title, status, assignee, due_date, project_id")
        .neq("status", "done")
        .order("due_date", { nullsFirst: false })
        .limit(100);
      if (s("project_id")) projectTasksQ = projectTasksQ.eq("project_id", s("project_id")!);
      if (assignee) projectTasksQ = projectTasksQ.ilike("assignee", `%${assignee}%`);
      if (overdueOnly) projectTasksQ = projectTasksQ.lt("due_date", today);

      let checklistQ = supabase
        .from("deal_checklist_items")
        .select("id, title, stage, done, assignee, due_date, deal_id")
        .eq("done", false)
        .limit(100);
      if (s("deal_id")) checklistQ = checklistQ.eq("deal_id", s("deal_id")!);
      if (assignee) checklistQ = checklistQ.ilike("assignee", `%${assignee}%`);
      if (overdueOnly) checklistQ = checklistQ.lt("due_date", today);

      const [{ data: projectTasks }, { data: checklist }] = await Promise.all([projectTasksQ, checklistQ]);

      const dealIds = [...new Set((checklist ?? []).map((c) => c.deal_id))];
      const projectIds = [...new Set((projectTasks ?? []).map((t) => t.project_id))];
      const [{ data: dealRows }, { data: projectRows }] = await Promise.all([
        dealIds.length ? supabase.from("deals").select("id, address").in("id", dealIds) : Promise.resolve({ data: [] }),
        projectIds.length ? supabase.from("projects").select("id, name").in("id", projectIds) : Promise.resolve({ data: [] }),
      ]);
      const dealLabel = Object.fromEntries((dealRows ?? []).map((d) => [d.id, d.address]));
      const projectLabel = Object.fromEntries((projectRows ?? []).map((p) => [p.id, p.name]));

      return {
        as_of: today,
        deal_tasks: (checklist ?? []).map((c) => ({
          id: c.id,
          title: c.title,
          stage: c.stage,
          owner: c.assignee,
          due_date: c.due_date,
          deal: dealLabel[c.deal_id] ?? c.deal_id,
          overdue: !!c.due_date && c.due_date < today,
        })),
        project_tasks: (projectTasks ?? []).map((t) => ({
          id: t.id,
          title: t.title,
          status: t.status,
          owner: t.assignee,
          due_date: t.due_date,
          project: projectLabel[t.project_id] ?? t.project_id,
          overdue: !!t.due_date && t.due_date < today,
        })),
      };
    }

    case "get_deal_dossier": {
      const dealId = s("deal_id")!;
      const [{ data: deal }, { data: acquisition }, { data: estimates }, { data: schedules }, { data: orders }, { data: docs }] =
        await Promise.all([
          supabase.from("deals").select("*").eq("id", dealId).maybeSingle(),
          supabase.from("deal_acquisition").select("*").eq("deal_id", dealId).maybeSingle(),
          supabase.from("estimates").select("id, name, status, updated_at").eq("deal_id", dealId).order("updated_at", { ascending: false }),
          supabase.from("schedules").select("id, title, schedule_type, start_date").eq("deal_id", dealId),
          supabase.from("orders").select("id, status, amount, total, service_id, eta, fulfillment").eq("deal_id", dealId),
          supabase.from("deal_documents").select("id, kind").eq("deal_id", dealId),
        ]);
      if (!deal) return { found: false };
      const d = deal as Record<string, unknown>;
      return {
        found: true,
        deal: {
          id: d.id,
          address: d.address,
          city: d.city,
          state: d.state,
          apn: d.apn,
          status: d.status,
          decision: d.decision,
          strategy: d.strategy,
          zoning_code: d.zoning_code,
          zoning_summary: d.zoning_summary,
          lot_size_sf: d.lot_size_sf,
          setbacks: {
            front: d.setbacks_front,
            side: d.setbacks_side,
            rear: d.setbacks_rear,
          },
          max_height_ft: d.max_height_ft,
          max_buildable_sf: d.max_buildable_sf,
          arv_estimate: d.arv_estimate,
          arv_basis: d.arv_basis,
          risk_flags: d.risk_flags,
          converted_to_project: d.converted_to_project,
          project_id: d.project_id,
        },
        acquisition,
        estimates: estimates ?? [],
        schedules: schedules ?? [],
        orders: orders ?? [],
        document_count: (docs ?? []).filter((x) => x.kind !== "folder").length,
      };
    }

    case "get_daily_logs": {
      let q = supabase
        .from("daily_logs")
        .select("id, log_date, author_name, notes, structured, status, project_id, deal_id")
        .order("log_date", { ascending: false })
        .limit(n("limit") ?? 10);
      if (s("project_id")) q = q.eq("project_id", s("project_id")!);
      if (s("deal_id")) q = q.eq("deal_id", s("deal_id")!);
      const { data } = await q;
      return { logs: data ?? [] };
    }

    case "get_orders_and_services": {
      let q = supabase
        .from("orders")
        .select("id, status, amount, total, service_id, deal_id, eta, fulfillment, created_at")
        .order("created_at", { ascending: false })
        .limit(50);
      if (s("deal_id")) q = q.eq("deal_id", s("deal_id")!);
      if (s("status")) q = q.eq("status", s("status")!);
      const { data: orders } = await q;
      const serviceIds = [...new Set((orders ?? []).map((o) => o.service_id))];
      const { data: services } = serviceIds.length
        ? await supabase.from("services").select("id, name, category, base_price").in("id", serviceIds)
        : { data: [] as Array<{ id: string; name: string }> };
      const svcMap = Object.fromEntries((services ?? []).map((sv) => [sv.id, sv]));
      return {
        orders: (orders ?? []).map((o) => ({
          ...o,
          service: svcMap[o.service_id] ?? null,
        })),
      };
    }

    default:
      return { error: `Unknown analytics tool ${name}` };
  }
}
