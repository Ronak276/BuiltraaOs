import type { Tables } from "@/integrations/supabase/types";
/**
 * Finance data access — one read of everything the reports present for a deal.
 *
 * Nothing here computes a new number. Estimate figures come from
 * `deriveLineCosting` (the same maths the estimate's Cost Tracking uses) and
 * deal-level figures come from `computeUnderwriting` (the same call the
 * Underwriting tab and Deal Financials make), so a report can never disagree
 * with the page it links to.
 */
import { supabase } from "@/integrations/supabase/client";
import { computeUnderwriting, type Underwriting } from "@/lib/underwriting-model";
import { STRATEGY_PRESETS, readOverrides } from "@/lib/use-deal-underwriting";
import { monthsBetween } from "@/lib/deal-budget";
import {
  deriveLineCosting,
  rollupCosting,
  type BillsIndex,
  type CostingItem,
  type LineCosting,
} from "@/lib/estimate-costing";
import type { HoldingActualsRecord } from "@/lib/holding-costs.functions";
import type { FinancingActualsRecord } from "@/lib/financing-docs.functions";

export type FundingRow = {
  id: string;
  deal_id: string;
  mode: string;
  days_to_fund: number;
  notes: string | null;
};

export type LoanRow = {
  id: string;
  funding_id: string;
  lender_name: string | null;
  label: string;
  budget_total: number;
  budget_lines: { label: string; amount: number }[];
  holdback_amount: number;
  draw_cadence: string | null;
  reimbursement_pct: number;
  days_to_fund: number;
  status: string;
};

export type DrawRow = {
  id: string;
  funding_id: string;
  loan_id: string | null;
  draw_number: number;
  description: string | null;
  trigger_label: string | null;
  amount_requested: number;
  amount_approved: number | null;
  amount_funded: number | null;
  date_expected: string | null;
  date_requested: string | null;
  date_submitted: string | null;
  funding_notice_reference: string | null;
  date_funded: string | null;
  status: string;
  note: string | null;
  schedule_task_id: string | null;
};

export type EstimateLine = {
  id: string;
  estimateId: string;
  category: string;
  description: string;
  vendorId: string | null;
  isSoft: boolean;
  costing: LineCosting;
};

export type BillRow = {
  id: string;
  item_id: string | null;
  vendor_name: string | null;
  vendor_id: string | null;
  reference: string | null;
  amount: number;
  bill_date: string | null;
  status: string | null;
  document_storage_path: string | null;
  document_file_name: string | null;
};

export type TaskRow = {
  id: string;
  schedule_id: string;
  name: string;
  phase: string | null;
  task_type: string;
  start_date: string | null;
  end_date: string | null;
  amount: number | null;
  vendor_id: string | null;
  cost_code: string | null;
  status?: string | null;
};

export type VendorRow = { id: string; name: string; category: string | null; notes: string | null; payment_terms: string | null; deposit_pct: number | null; net_days: number | null };

export type DealFinance = {
  deal: {
    id: string;
    address: string | null;
    city: string | null;
    state: string | null;
    status: string | null;
    lifecycle: string | null;
    projectId: string | null;
    arv: number | null;
  };
  uw: Underwriting;
  estimate: { id: string; name: string } | null;
  lines: EstimateLine[];
  bills: BillRow[];
  schedule: { id: string; title: string | null } | null;
  tasks: TaskRow[];
  vendors: Record<string, VendorRow>;
  funding: FundingRow | null;
  loans: LoanRow[];
  draws: DrawRow[];
  payments?: Pick<Tables<"project_payments">, "id" | "direction" | "amount" | "payment_date" | "reference" | "funding_draw_id" | "receipt_source">[];
  /** Estimate cost-tracking roll-up — same figures as the estimate page. */
  roll: ReturnType<typeof rollupCosting>;
};

export const dealLabel = (d: DealFinance["deal"]) =>
  [d.address, [d.city, d.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ") || "Untitled deal";

export async function loadDealFinance(dealId: string): Promise<DealFinance> {
  const { data: deal, error } = await supabase
    .from("deals")
    .select(
      "id, address, city, state, status, lifecycle, project_id, arv_estimate, strategy, max_buildable_sf, feasibility_data",
    )
    .eq("id", dealId)
    .maybeSingle();
  if (error) throw error;
  if (!deal) throw new Error("Deal not found");

  const [{ data: acq }, { data: estData }, { data: schedData }, { data: vendorRows }, { data: funding }] =
    await Promise.all([
      supabase
        .from("deal_acquisition")
        .select(
          "purchase_price, status, actual_close_date, settlement_allocations, settlement_extracted_at, settlement_doc_type",
        )
        .eq("deal_id", dealId)
        .maybeSingle(),
      supabase
        .from("estimates")
        .select("id, name, params, draw_schedule")
        .or(`deal_id.eq.${dealId}${deal.project_id ? `,project_id.eq.${deal.project_id}` : ""}`)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("schedules")
        .select("id, title, start_date")
        .or(`deal_id.eq.${dealId}${deal.project_id ? `,project_id.eq.${deal.project_id}` : ""}`)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase.from("company_vendors").select("id, name, category, notes, payment_terms, deposit_pct, net_days"),
      supabase
        .from("project_funding")
        .select("id, deal_id, mode, days_to_fund, notes")
        .eq("deal_id", dealId)
        .maybeSingle(),
    ]);

  const est = estData;
  const sched = schedData;

  // Estimate lines + bills
  let lines: EstimateLine[] = [];
  let bills: BillRow[] = [];
  let hard = 0;
  let soft = 0;
  let items: CostingItem[] = [];
  let billsIndex: BillsIndex = {};
  if (est?.id) {
    const [{ data: rawItems }, { data: rawBills }] = await Promise.all([
      supabase
        .from("estimate_items")
        .select(
          "id, category_name, category, description, quantity, unit_cost, markup_pct, vendor_id, actual_cost, cost_to_complete, is_complete",
        )
        .eq("estimate_id", est.id)
        .order("sort_order"),
      supabase
        .from("estimate_item_bills")
        .select("id, item_id, vendor_name, vendor_id, reference, amount, bill_date, status, document_storage_path, document_file_name")
        .eq("estimate_id", est.id),
    ]);
    bills = ((rawBills ?? []) as unknown as BillRow[]).map((b) => ({ ...b, amount: Number(b.amount) || 0 }));

    for (const b of bills) {
      if (!b.item_id) continue;
      const st = String(b.status || "").toLowerCase();
      if (st === "void") continue;
      const cur = billsIndex[b.item_id] ?? { total: 0, count: 0 };
      billsIndex[b.item_id] = { total: cur.total + b.amount, count: cur.count + 1 };
    }
    items = (rawItems ?? []) as unknown as CostingItem[];
    lines = (rawItems ?? []).map((it) => {
      const category = String(it.category_name ?? it.category ?? "Uncategorized");
      const base = (Number(it.quantity) || 0) * (Number(it.unit_cost) || 0);
      const withMarkup = base * (1 + (Number(it.markup_pct) || 0) / 100);
      const isSoft = /soft|permit|design|engineer|architect|fee/i.test(category);
      if (isSoft) soft += withMarkup;
      else hard += withMarkup;
      return {
        id: it.id as string,
        estimateId: est.id as string,
        category,
        description: String(it.description ?? ""),
        vendorId: (it.vendor_id as string | null) ?? null,
        isSoft,
        costing: deriveLineCosting(it as CostingItem, billsIndex),
      };
    });
  }

  // Schedule tasks
  let tasks: TaskRow[] = [];
  let scheduleMonths: number | null = null;
  if (sched?.id) {
    const [{ data: rawTasks }, { data: assigneesSetting }] = await Promise.all([
      supabase
        .from("schedule_tasks")
        .select("id, schedule_id, name, phase, task_type, start_date, end_date, amount, cost_code")
        .eq("schedule_id", sched.id)
        .order("start_date"),
      (supabase as any)
        .from("app_settings")
        .select("value")
        .eq("key", `schedule_task_assignees:${sched.id}`)
        .maybeSingle(),
    ]);

    let serverMap: Record<string, { vendor_id?: string | null }> = {};
    if (assigneesSetting?.value) {
      if (typeof assigneesSetting.value === "string") {
        try {
          serverMap = JSON.parse(assigneesSetting.value);
        } catch {}
      } else if (typeof assigneesSetting.value === "object") {
        serverMap = assigneesSetting.value as Record<string, { vendor_id?: string | null }>;
      }
    }
    const assigneesMap = serverMap;

    tasks = ((rawTasks ?? []) as unknown as TaskRow[]).map((t: any) => ({
      ...t,
      amount: t.amount == null ? null : Number(t.amount),
      vendor_id: t.assignee_kind === "vendor" ? t.assignee_member_id : (assigneesMap[t.id]?.vendor_id ?? null),
    }));
    const starts = tasks.map((t) => t.start_date).filter(Boolean).sort() as string[];
    const ends = tasks.map((t) => t.end_date).filter(Boolean).sort() as string[];
    scheduleMonths = monthsBetween(starts[0] ?? (sched.start_date as string | null), ends[ends.length - 1] ?? null);
  }

  // Funding records
  let loans: LoanRow[] = [];
  let draws: DrawRow[] = [];
  if (funding?.id) {
    const [{ data: rawLoans }, { data: rawDraws }] = await Promise.all([
      supabase.from("funding_loans").select("*").eq("funding_id", funding.id).order("created_at"),
      supabase.from("funding_draws").select("*").eq("funding_id", funding.id).order("draw_number"),
    ]);
    loans = ((rawLoans ?? []) as unknown as LoanRow[]).map((l) => ({
      ...l,
      budget_total: Number(l.budget_total) || 0,
      holdback_amount: Number(l.holdback_amount) || 0,
      reimbursement_pct: Number(l.reimbursement_pct) || 100,
      budget_lines: Array.isArray(l.budget_lines) ? l.budget_lines : [],
    }));
    draws = ((rawDraws ?? []) as unknown as DrawRow[]).map((d) => ({
      ...d,
      amount_requested: Number(d.amount_requested) || 0,
      amount_approved: d.amount_approved == null ? null : Number(d.amount_approved),
      amount_funded: d.amount_funded == null ? null : Number(d.amount_funded),
    }));
  }

  // Fallback draws from estimate.draw_schedule or schedule tasks if no funding_draws saved yet
  if (draws.length === 0) {
    const estDraws = Array.isArray((est as any)?.draw_schedule?.draws) ? (est as any).draw_schedule.draws : [];
    if (estDraws.length > 0) {
      draws = estDraws.map((ed: any, idx: number) => ({
        id: ed.id || `est-draw-${idx + 1}`,
        funding_id: funding?.id || "",
        loan_id: null,
        draw_number: Number(ed.number) || idx + 1,
        description: ed.name || ed.description || `Draw #${idx + 1}`,
        trigger_label: ed.milestone || ed.name || null,
        amount_requested: Number(ed.amount) || 0,
        amount_approved: Number(ed.amount) || null,
        amount_funded: null,
        date_expected: ed.due_date || ed.date || null,
        date_requested: null,
        date_submitted: null,
        funding_notice_reference: null,
        date_funded: null,
        status: (ed.status as string) || "future",
        note: ed.description ?? null,
        schedule_task_id: null,
      }));
    } else {
      const drawTasks = tasks.filter((t) => t.task_type === "draw_request" && (t.amount ?? 0) > 0);
      if (drawTasks.length > 0) {
        draws = drawTasks.map((t, idx) => ({
          id: t.id,
          funding_id: funding?.id || "",
          loan_id: null,
          draw_number: idx + 1,
          description: t.name,
          trigger_label: t.phase || t.name,
          amount_requested: Number(t.amount) || 0,
          amount_approved: Number(t.amount) || null,
          amount_funded: null,
          date_expected: t.start_date || null,
          date_requested: null,
          date_submitted: null,
          funding_notice_reference: null,
          date_funded: null,
          status: (t.status || "").toLowerCase() === "complete" ? "funded" : "future",
          note: null,
          schedule_task_id: t.id,
        }));
      }
    }
  }

  // Underwriting — identical inputs to the deal page hook.
  const fd = (deal.feasibility_data ?? {}) as Record<string, unknown>;
  const overrides = readOverrides(deal.feasibility_data);
  const preset = STRATEGY_PRESETS.find((p) => p.id === String(deal.strategy ?? "")) ?? STRATEGY_PRESETS[0];
  const envelope = (fd.max_buildable_envelope ?? {}) as Record<string, unknown>;
  const envelopeSf = Number(deal.max_buildable_sf) || Number(envelope.max_buildable_sf) || 0;
  const rawArv =
    Number(deal.arv_estimate) ||
    Number((fd.financials as any)?.arv) ||
    Number((fd.underwriting as any)?.arv) ||
    Number((fd as any)?.arv) ||
    0;
  const arv = Math.round(rawArv * preset.arvMult);
  const alloc = (acq?.settlement_allocations ?? null) as Record<string, number> | null;
  const settlementVerified = !!acq?.settlement_extracted_at && !!alloc;
  const params = (est?.params ?? {}) as Record<string, unknown>;
  const resolvedLand =
    Number(acq?.purchase_price) ||
    Number((fd.financials as any)?.purchase_price) ||
    Number((fd as any)?.purchase_price) ||
    Number(overrides.land_cost) ||
    Number((overrides as any).land) ||
    0;

  const uw = computeUnderwriting({
    envelopeSf,
    estimateSf: Number(params.total_sf) || 0,
    estimateHardCost: Math.round(hard),
    presetHardPerSf: preset.hardPerSf,
    presetSoftPct: preset.softPct,
    landCost: resolvedLand,
    arv,
    scheduleMonths,
    overrides,
    actuals: settlementVerified
      ? {
          land: Number(alloc?.land_purchase) || null,
          acqFee:
            (Number(alloc?.acquisition_fee) || 0) +
              (Number(alloc?.commissions) || 0) +
              (Number(alloc?.other) || 0) || null,
          taxes: Number(alloc?.taxes) || null,
          lenderFees: Number(alloc?.lender_fees) || null,
          source: (acq?.settlement_doc_type ?? "alta") as string,
          closingDate: acq?.actual_close_date ?? null,
        }
      : null,
    holdingActuals: (fd.holding_actuals as HoldingActualsRecord | null | undefined) ?? null,
    financingActuals: (fd.financing_actuals as FinancingActualsRecord | null | undefined) ?? null,
  });

  const normalizedLifecycle =
    (deal.lifecycle as string | null) || (deal.project_id ? "construction" : "pipeline");

  // Resolve complete vendor records carrying payment terms and deposit policy
  let resolvedVendors: VendorRow[] = ((vendorRows ?? []) as VendorRow[]).slice();
  if (resolvedVendors.length === 0) {
    try {
      const { data: vTable } = await supabase.from("vendors").select("id, name, category, notes:blurb");
      if (vTable && vTable.length > 0) {
        resolvedVendors = vTable.map((v: any) => ({
          id: v.id,
          name: v.name,
          category: v.category || null,
          notes: v.notes || null,
          payment_terms: null,
          deposit_pct: null,
          net_days: null,
        }));
      }
    } catch {}
  }

  // Hydrate with app_settings extended records (where terms and deposit policy are stored)
  try {
    const { data: sdata } = await (supabase as any)
      .from("app_settings")
      .select("key, value")
      .like("key", "vendor_compliance:%");
    if (sdata && Array.isArray(sdata)) {
      const complianceMap: Record<string, any> = {};
      for (const row of sdata) {
        try {
          const parsed = JSON.parse(row.value);
          const vId = row.key.replace("vendor_compliance:", "");
          complianceMap[vId] = parsed;
          if (parsed.vendor_id) complianceMap[parsed.vendor_id] = parsed;
        } catch {}
      }

      // Merge existing
      resolvedVendors = resolvedVendors.map((v) => {
        const c = complianceMap[v.id];
        if (!c) return v;
        return {
          ...v,
          name: c.name || c.vendor_name || v.name,
          category: c.category || c.trade_category || v.category,
          payment_terms: c.payment_terms !== undefined ? c.payment_terms : v.payment_terms,
          deposit_pct: c.deposit_pct !== undefined ? c.deposit_pct : v.deposit_pct,
          net_days: c.net_days !== undefined ? c.net_days : v.net_days,
        };
      });

      // Add any compliance entries not already present in resolvedVendors
      const existingIds = new Set(resolvedVendors.map((v) => v.id));
      for (const [vId, c] of Object.entries(complianceMap)) {
        if (!existingIds.has(vId) && c) {
          resolvedVendors.push({
            id: vId,
            name: c.name || c.vendor_name || "Vendor",
            category: c.category || c.trade_category || null,
            notes: c.notes || null,
            payment_terms: c.payment_terms || null,
            deposit_pct: c.deposit_pct !== undefined ? c.deposit_pct : null,
            net_days: c.net_days !== undefined ? c.net_days : null,
          });
          existingIds.add(vId);
        }
      }
    }
  } catch (err) {
    console.warn("[deal-facts] Vendor terms hydration notice:", err);
  }

  const linkedProjectId = deal.project_id ?? (await supabase.from("projects").select("id")
    .or(`deal_id.eq.${dealId},source_deal_id.eq.${dealId}`).order("created_at").limit(1).maybeSingle()).data?.id;
  const payments: NonNullable<DealFinance["payments"]> = [];
  if (linkedProjectId) {
    for (let start = 0; ; start += 500) {
      const { data, error } = await supabase.from("project_payments")
        .select("id,direction,amount,payment_date,reference,funding_draw_id,receipt_source")
        .eq("project_id", linkedProjectId).is("void_reason", null).eq("approval_status", "posted")
        .order("id").range(start, start + 499);
      if (error) throw new Error(error.message);
      payments.push(...data);
      if (data.length < 500) break;
    }
  }

  return {
    deal: {
      id: deal.id as string,
      address: deal.address as string | null,
      city: deal.city as string | null,
      state: deal.state as string | null,
      status: deal.status as string | null,
      lifecycle: normalizedLifecycle,
      projectId: (deal.project_id as string | null) ?? null,
      arv: rawArv > 0 ? rawArv : null,
    },
    uw,
    estimate: est ? { id: est.id as string, name: est.name as string } : null,
    lines,
    bills,
    schedule: sched ? { id: sched.id as string, title: (sched.title as string | null) ?? null } : null,
    tasks,
    vendors: Object.fromEntries(resolvedVendors.map((v) => [v.id, v])),
    funding: (funding as FundingRow | null),
    loans,
    draws,
    payments,
    roll: rollupCosting(items, billsIndex),
  };
}

/** Soft-cost total from the estimate lines (unchanged figures, just summed). */
export const softTotal = (lines: EstimateLine[]) =>
  lines.filter((l) => l.isSoft).reduce((s, l) => s + l.costing.estimated, 0);
