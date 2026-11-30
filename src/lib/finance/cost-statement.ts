/**
 * Project Cost Statement — the deal's Development Budget and the estimate's
 * Cost Tracking, presented side by side. Every figure is read from those two
 * places; the statement never adopts a changed budget on its own, it reports
 * the difference as a Finding row.
 */
import {
  COST_STATUS_LABEL,
  usd,
  type CostStatus,
  type FinanceReport,
  type ReportRow,
  type ReportSection,
} from "./types";
import { dealLabel, type DealFinance } from "./deal-facts";
import type { UwSource } from "@/lib/underwriting-model";

export const COST_CATEGORIES = [
  "Acquisition",
  "Holding",
  "Financing",
  "Construction (hard)",
  "Soft costs",
  "Contingency",
  "Disposition",
  "Unassigned",
] as const;
export type CostCategory = (typeof COST_CATEGORIES)[number];

const statusOf = (s: UwSource): CostStatus =>
  s === "verified" ? "verified" : s === "override" ? "pending" : "unsupported";

const variance = (baseline: number, projected: number) => {
  const v = projected - baseline;
  const label = v > 0 ? "Over" : v < 0 ? "Under" : "At budget";
  return { v, label };
};

type Line = {
  category: CostCategory;
  line: string;
  baseline: number;
  toDate: number;
  toComplete: number;
  status: CostStatus;
  sources: number;
  href?: string | null;
};

/** Every cost line for one deal, in the fixed category order. */
export function dealCostLines(f: DealFinance): Line[] {
  const uw = f.uw;
  const out: Line[] = [];
  const dealHref = `/deals/${f.deal.id}`;
  const estHref = f.estimate ? `/estimates/${f.estimate.id}` : dealHref;
  const settled = uw.settlementVerified;

  out.push({
    category: "Acquisition",
    line: "Land / purchase price",
    baseline: uw.land,
    toDate: settled ? uw.land : 0,
    toComplete: settled ? 0 : uw.land,
    status: statusOf(uw.sources.land),
    sources: settled ? 1 : 0,
    href: dealHref,
  });
  out.push({
    category: "Acquisition",
    line: "Acquisition costs (closing)",
    baseline: uw.acqFee,
    toDate: settled ? uw.acqFee : 0,
    toComplete: settled ? 0 : uw.acqFee,
    status: statusOf(uw.sources.acqFee),
    sources: settled ? 1 : 0,
    href: dealHref,
  });

  const hb = uw.holdingBreakdown;
  const holdingStatus = statusOf(uw.sources.holding);
  for (const [line, amount, src] of [
    ["Property taxes", hb.taxes, uw.sources.taxes],
    ["Insurance", hb.insurance, uw.sources.insurance],
    ["Utilities", hb.utilities, uw.sources.utilities],
    ["Builder's risk", hb.buildersRisk, uw.sources.buildersRisk],
  ] as const) {
    if (!amount) continue;
    out.push({
      category: "Holding",
      line,
      baseline: amount,
      toDate: src === "verified" ? amount : 0,
      toComplete: src === "verified" ? 0 : amount,
      status: statusOf(src),
      sources: src === "verified" ? 1 : 0,
      href: dealHref,
    });
  }
  if (!out.some((l) => l.category === "Holding") && uw.holding) {
    out.push({
      category: "Holding",
      line: "Holding costs",
      baseline: uw.holding,
      toDate: 0,
      toComplete: uw.holding,
      status: holdingStatus,
      sources: 0,
      href: dealHref,
    });
  }

  const fb = uw.financingBreakdown;
  const finStatus = statusOf(uw.sources.financing);
  for (const [line, amount] of [
    ["Interest — land", fb.landInterest],
    ["Interest — construction", fb.constructionInterest],
    ["Default interest", fb.defaultInterest],
    ["Origination / points", fb.originationFees],
    ["Extension fees", fb.extensionFees],
    ["Other lender fees", fb.otherLenderFees],
    ["Lender fees (verified)", fb.verifiedLenderFees],
  ] as const) {
    if (!amount) continue;
    const verified = line === "Lender fees (verified)";
    out.push({
      category: "Financing",
      line,
      baseline: amount,
      toDate: verified ? amount : 0,
      toComplete: verified ? 0 : amount,
      // Modelled interest and fee lines are never "verified" — only a figure
      // read off a lender document is.
      status: verified ? "verified" : finStatus === "verified" ? "pending" : finStatus,
      sources: verified ? 1 : 0,
      href: dealHref,
    });
  }

  // Construction and soft costs — straight from estimate cost tracking.
  const billCount = new Map<string, number>();
  for (const b of f.bills) if (b.item_id) billCount.set(b.item_id, (billCount.get(b.item_id) ?? 0) + 1);
  const grouped = new Map<string, Line>();
  for (const l of f.lines) {
    const category: CostCategory = l.isSoft ? "Soft costs" : "Construction (hard)";
    const key = `${category}|${l.category}`;
    const bills = billCount.get(l.id) ?? 0;
    const cur =
      grouped.get(key) ??
      ({
        category,
        line: l.category,
        baseline: 0,
        toDate: 0,
        toComplete: 0,
        status: "unsupported" as CostStatus,
        sources: 0,
        href: estHref,
      } satisfies Line);
    cur.baseline += l.costing.estimated;
    cur.toDate += l.costing.actual;
    cur.toComplete += l.costing.costToComplete;
    cur.sources += bills;
    grouped.set(key, cur);
  }
  for (const l of grouped.values()) {
    l.status = l.sources > 0 ? "verified" : l.toDate > 0 ? "pending" : "unsupported";
    out.push(l);
  }
  if (!f.lines.length && uw.hard) {
    out.push({
      category: "Construction (hard)",
      line: "Hard costs (modelled)",
      baseline: uw.hard,
      toDate: 0,
      toComplete: uw.hard,
      status: statusOf(uw.sources.hard),
      sources: 0,
      href: dealHref,
    });
    out.push({
      category: "Soft costs",
      line: "Soft costs (modelled)",
      baseline: uw.soft,
      toDate: 0,
      toComplete: uw.soft,
      status: statusOf(uw.sources.soft),
      sources: 0,
      href: dealHref,
    });
  }

  if (uw.contingency)
    out.push({
      category: "Contingency",
      line: "Hard-cost contingency",
      baseline: uw.contingency,
      toDate: 0,
      toComplete: uw.contingency,
      status: statusOf(uw.sources.contingency),
      sources: 0,
      href: dealHref,
    });
  if (uw.sales)
    out.push({
      category: "Disposition",
      line: "Sales & closing",
      baseline: uw.sales,
      toDate: 0,
      toComplete: uw.sales,
      status: statusOf(uw.sources.sales),
      sources: 0,
      href: dealHref,
    });

  return out;
}

const COLUMNS = [
  { key: "line", label: "Line" },
  { key: "baseline", label: "Baseline budget", money: true },
  { key: "toDate", label: "Cost to date", money: true },
  { key: "toComplete", label: "Cost to complete", money: true },
  { key: "projected", label: "Projected final", money: true },
  { key: "variance", label: "Variance" },
  { key: "status", label: "Status" },
  { key: "sources", label: "Sources" },
];

function statementSection(lines: Line[]): { section: ReportSection; totals: { baseline: number; toDate: number; toComplete: number; projected: number } } {
  const rows: ReportRow[] = [];
  const totals = { baseline: 0, toDate: 0, toComplete: 0, projected: 0 };
  for (const category of COST_CATEGORIES) {
    const group = lines.filter((l) => l.category === category);
    if (!group.length) continue;
    rows.push({ cells: { line: category, baseline: "", toDate: "", toComplete: "", projected: "", variance: "", status: "", sources: "" }, kind: "subtotal" });
    const sub = { baseline: 0, toDate: 0, toComplete: 0, projected: 0 };
    for (const l of group) {
      const projected = l.toDate + l.toComplete;
      const { v, label } = variance(l.baseline, projected);
      sub.baseline += l.baseline;
      sub.toDate += l.toDate;
      sub.toComplete += l.toComplete;
      sub.projected += projected;
      rows.push({
        cells: {
          line: l.line,
          baseline: l.baseline,
          toDate: l.toDate,
          toComplete: l.toComplete,
          projected,
          variance: `${usd(v)} · ${label}`,
          status: COST_STATUS_LABEL[l.status],
          sources: l.sources,
        },
        status: l.status,
        href: l.href ?? null,
        tags: { category },
      });
    }
    rows.push({
      cells: {
        line: `${category} subtotal`,
        baseline: sub.baseline,
        toDate: sub.toDate,
        toComplete: sub.toComplete,
        projected: sub.projected,
        variance: `${usd(sub.projected - sub.baseline)}`,
        status: "",
        sources: "",
      },
      kind: "subtotal",
    });
    totals.baseline += sub.baseline;
    totals.toDate += sub.toDate;
    totals.toComplete += sub.toComplete;
    totals.projected += sub.projected;
  }
  rows.push({
    cells: {
      line: "Project total",
      baseline: totals.baseline,
      toDate: totals.toDate,
      toComplete: totals.toComplete,
      projected: totals.projected,
      variance: `${usd(totals.projected - totals.baseline)}`,
      status: "",
      sources: "",
    },
    kind: "total",
  });
  return { section: { title: "Cost Statement", columns: COLUMNS, rows }, totals };
}

export function buildCostStatement(f: DealFinance, opts: { companyName: string }): FinanceReport {
  const lines = dealCostLines(f);
  const { section, totals } = statementSection(lines);
  const sections: ReportSection[] = [section];

  // Findings — a changed budget is reported, never adopted.
  const findings: ReportRow[] = [];
  if (f.estimate && Math.round(f.roll.estimated) !== Math.round(f.uw.hard + f.uw.soft)) {
    findings.push({
      cells: {
        finding: "Current estimate differs from the baseline construction budget",
        detail: `Estimate ${usd(f.roll.estimated)} vs baseline ${usd(f.uw.hard + f.uw.soft)}`,
      },
      kind: "finding",
      href: `/estimates/${f.estimate.id}`,
    });
  }
  if (findings.length)
    sections.push({
      title: "Findings",
      helper: "Reported, not adopted. The baseline stays fixed.",
      columns: [
        { key: "finding", label: "Finding" },
        { key: "detail", label: "Detail" },
      ],
      rows: findings,
    });

  const arv = f.uw.arv;
  const margin = arv > 0 ? ((arv - totals.projected) / arv) * 100 : 0;
  sections.push({
    title: "Value & Margin",
    columns: [
      { key: "line", label: "Line" },
      { key: "amount", label: "Amount", money: true },
    ],
    rows: [
      { cells: { line: "ARV (deal card)", amount: arv }, href: `/deals/${f.deal.id}` },
      { cells: { line: "Projected final cost", amount: totals.projected } },
      { cells: { line: "Projected margin", amount: arv - totals.projected }, kind: "total" },
    ],
    paragraphs: [`Projected margin is ${margin.toFixed(1)}% of ARV.`],
  });

  return {
    key: "cost-statement",
    title: "Project Cost Statement",
    subtitle: dealLabel(f.deal),
    meta: [
      { label: "Project", value: dealLabel(f.deal) },
      { label: "Job number", value: f.deal.id.slice(0, 8).toUpperCase() },
      { label: "Prepared by", value: `Builtraa for ${opts.companyName}` },
    ],
    heroCount: 3,
    cards: [
      { label: "Baseline budget", value: usd(totals.baseline) },
      { label: "Cost to date", value: usd(totals.toDate) },
      {
        label: "Projected final",
        value: usd(totals.projected),
        helper: `${usd(totals.projected - totals.baseline)} vs baseline`,
        tone: totals.projected > totals.baseline ? "negative" : "positive",
      },
      { label: "Cost to complete", value: usd(totals.toComplete) },
      { label: "ARV", value: usd(arv) },
      { label: "Projected margin", value: usd(arv - totals.projected), tone: arv - totals.projected < 0 ? "negative" : "positive" },
      { label: "Verified lines", value: String(lines.filter((l) => l.status === "verified").length) },
    ],
    sections,
    emptyMessage: "Upload documents or add costs to populate this statement",
  };
}

/** Portfolio / company scope — one column group per project plus a total. */
export function buildRolledStatement(
  deals: DealFinance[],
  opts: { companyName: string; rollIntoOne: boolean; title: string },
): FinanceReport {
  const perDeal = deals.map((d) => ({ deal: d, lines: dealCostLines(d) }));

  const columns = opts.rollIntoOne
    ? COLUMNS
    : [
        { key: "line", label: "Line" },
        ...perDeal.map((p) => ({ key: p.deal.deal.id, label: dealLabel(p.deal.deal), money: true })),
        { key: "total", label: "Total", money: true },
      ];

  const rows: ReportRow[] = [];
  const grand: Record<string, number> = {};
  for (const category of COST_CATEGORIES) {
    const any = perDeal.some((p) => p.lines.some((l) => l.category === category));
    if (!any) continue;
    const cells: Record<string, string | number | null> = { line: category };
    let total = 0;
    for (const p of perDeal) {
      const amt = p.lines
        .filter((l) => l.category === category)
        .reduce((s, l) => s + l.toDate + l.toComplete, 0);
      total += amt;
      if (!opts.rollIntoOne) cells[p.deal.deal.id] = amt;
      grand[p.deal.deal.id] = (grand[p.deal.deal.id] ?? 0) + amt;
    }
    if (opts.rollIntoOne) {
      const baseline = perDeal.reduce(
        (s, p) => s + p.lines.filter((l) => l.category === category).reduce((a, l) => a + l.baseline, 0),
        0,
      );
      const toDate = perDeal.reduce(
        (s, p) => s + p.lines.filter((l) => l.category === category).reduce((a, l) => a + l.toDate, 0),
        0,
      );
      const toComplete = total - toDate;
      rows.push({
        cells: {
          line: category,
          baseline,
          toDate,
          toComplete,
          projected: total,
          variance: `${usd(total - baseline)}`,
          status: "",
          sources: "",
        },
      });
    } else {
      cells.total = total;
      rows.push({ cells });
    }
  }

  const totalProjected = perDeal.reduce(
    (s, p) => s + p.lines.reduce((a, l) => a + l.toDate + l.toComplete, 0),
    0,
  );
  const totalBaseline = perDeal.reduce((s, p) => s + p.lines.reduce((a, l) => a + l.baseline, 0), 0);
  const totalToDate = perDeal.reduce((s, p) => s + p.lines.reduce((a, l) => a + l.toDate, 0), 0);

  rows.push(
    opts.rollIntoOne
      ? {
          cells: {
            line: "Total",
            baseline: totalBaseline,
            toDate: totalToDate,
            toComplete: totalProjected - totalToDate,
            projected: totalProjected,
            variance: `${usd(totalProjected - totalBaseline)}`,
            status: "",
            sources: "",
          },
          kind: "total",
        }
      : {
          cells: { line: "Total", ...grand, total: totalProjected },
          kind: "total",
        },
  );

  return {
    key: "cost-statement-rolled",
    title: opts.title,
    subtitle: `${deals.length} project${deals.length === 1 ? "" : "s"}`,
    meta: [
      { label: "Projects", value: String(deals.length) },
      { label: "Prepared by", value: `Builtraa for ${opts.companyName}` },
    ],
    heroCount: 3,
    cards: [
      { label: "Baseline budget", value: usd(totalBaseline) },
      { label: "Cost to date", value: usd(totalToDate) },
      {
        label: "Projected final",
        value: usd(totalProjected),
        tone: totalProjected > totalBaseline ? "negative" : "positive",
      },
    ],
    sections: [{ title: "Cost Statement", columns, rows }],
    emptyMessage: "No projects with cost data yet",
  };
}
