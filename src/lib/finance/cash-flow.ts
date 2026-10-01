/**
 * Cash Flow Report — assembled entirely from figures that already exist:
 * Funding Setup draws, estimate bills and cost tracking, and schedule tasks
 * valued at their own budget amount. No figure is modelled here.
 */
import {
  DRAW_STATUS_LABEL,
  addDays,
  shortDate,
  toISO,
  usd,
  type DrawStatus,
  type FinanceReport,
  type ReportRow,
  type ReportSection,
} from "./types";
import { dealLabel, type DealFinance } from "./deal-facts";

export type Cadence = "biweekly" | "monthly";

export const CADENCE_LABEL: Record<Cadence, string> = {
  biweekly: "Bi-weekly",
  monthly: "Monthly",
};

const windowDays = (c: Cadence) => (c === "biweekly" ? 14 : 28);

/** Structured vendor terms when present, otherwise flag the gap. */
function describeVendorTerms(v?: { payment_terms: string | null; deposit_pct: number | null; net_days: number | null } | null): string {
  if (!v) return "Needs payment terms";
  const parts: string[] = [];
  if (v.deposit_pct != null) parts.push(`${Number(v.deposit_pct)}% deposit`);
  if (v.net_days != null) parts.push(`Net ${Number(v.net_days)}`);
  if (parts.length) return parts.join(" · ");
  return v.payment_terms?.trim() ? `${v.payment_terms} (note only)` : "Needs payment terms";
}

const drawStatus = (d: { status: string; date_funded: string | null; date_requested: string | null }): DrawStatus => {
  if (d.date_funded || d.status === "funded") return "funded";
  if (d.date_requested || d.status === "requested") return "requested";
  if (d.status === "next") return "next";
  return "future";
};

export function buildCashFlowReport(
  f: DealFinance,
  opts: { cadence: Cadence; asOf?: string; companyName: string },
): FinanceReport {
  const cadence = opts.cadence;
  const today = opts.asOf ?? toISO(new Date());
  const days = windowDays(cadence);
  const backStart = addDays(today, -days);
  const fwdEnd = addDays(today, days);
  const half = Math.round(days / 2);
  const p1 = { start: today, end: addDays(today, half) };
  const p2 = { start: addDays(today, half), end: fwdEnd };

  const fundingMode = f.funding?.mode === "lender" ? "loan" : f.funding?.mode === "client" ? "contract" : f.funding?.mode;
  const lenderFunded = fundingMode === "loan";
  const activeLoans = f.loans.filter((l) => l.status === "active");

  // Fixed project budget: the budget submitted to the lender when lender-funded,
  // otherwise the estimate/deal construction budget already on the deal.
  const lenderBudget = activeLoans.reduce((s, l) => s + l.budget_total, 0);
  const totalBudget = lenderFunded && lenderBudget > 0 ? lenderBudget : f.roll.estimated;

  const fundedToDate = f.draws.reduce((s, d) => s + (d.amount_funded ?? 0), 0);
  const remainingLoanFunds = Math.max(0, lenderBudget - fundedToDate);
  const holdbackRemaining = activeLoans.reduce((s, l) => s + l.holdback_amount, 0);
  const spendToDate = f.roll.actual;
  const fundsAvailable = fundedToDate - spendToDate;

  const sortedDraws = [...f.draws].sort((a, b) => a.draw_number - b.draw_number);
  const nextDraw =
    sortedDraws.find((d) => drawStatus(d) === "next") ??
    sortedDraws.find((d) => drawStatus(d) === "future") ??
    null;

  const vendorName = (id: string | null) => (id ? f.vendors[id]?.name ?? "Not available" : "Not available");

  /* ── Funding Progress — Draw Schedule ─────────────────────────────── */
  const drawRows: ReportRow[] = sortedDraws.map((d) => {
    const st = drawStatus(d);
    const loan = f.loans.find((l) => l.id === d.loan_id);
    return {
      cells: {
        source: loan ? `${loan.label}${loan.lender_name ? ` — ${loan.lender_name}` : ""}` : "Client payment schedule",
        covered: d.description || d.trigger_label || `Draw ${d.draw_number}`,
        amount: st === "funded" ? d.amount_funded ?? 0 : d.amount_requested,
        status: DRAW_STATUS_LABEL[st],
      },
      status: st,
      href: `/finance?project=${f.deal.id}&view=funding`,
    };
  });

  /* ── Spend to Date ────────────────────────────────────────────────── */
  const billsByItem = new Map<string, typeof f.bills>();
  for (const bill of f.bills) {
    if (!bill.item_id) continue;
    billsByItem.set(bill.item_id, [...(billsByItem.get(bill.item_id) ?? []), bill]);
  }
  const spendRows: ReportRow[] = [];
  let builderSpend = 0;
  for (const group of ["Soft costs", "Hard costs"] as const) {
    const wantSoft = group === "Soft costs";
    const groupLines = f.lines.filter((line) => line.isSoft === wantSoft && line.costing.isComplete);
    if (!groupLines.length) continue;
    let groupTotal = 0;
    const byCategory = new Map<string, typeof groupLines>();
    for (const line of groupLines) {
      byCategory.set(line.category, [...(byCategory.get(line.category) ?? []), line]);
    }
    spendRows.push({ cells: { line: group, budget: "", paid: "", variance: "", vendor: "", terms: "", bill: "", payment: "", compliance: "" }, kind: "subtotal" });
    for (const [cat, categoryLines] of byCategory) {
      for (const line of categoryLines) {
        const lineBills = billsByItem.get(line.id) ?? [];
        const vendorId = line.vendorId ?? lineBills.find((bill) => bill.vendor_id)?.vendor_id ?? null;
        const vendor = vendorName(vendorId);
        const terms = vendorId ? describeVendorTerms(f.vendors[vendorId]) : "Needs vendor";
        const hasDocument = lineBills.some((bill) => !!bill.document_storage_path);
        const payment = lineBills.length ? (lineBills.every((bill) => bill.status === "paid") ? "Paid" : "Payment pending") : "No bill recorded";
        const compliance = lineBills.length && hasDocument && payment === "Paid" && vendor !== "Not available" && !terms.startsWith("Needs") ? "Verified" : "Action needed";
        const variance = line.costing.actual - line.costing.estimated;
        groupTotal += line.costing.actual;
        builderSpend += line.costing.actual;
        spendRows.push({
          cells: {
            line: `${cat} — ${line.description}`,
            budget: line.costing.estimated,
            paid: line.costing.actual,
            variance,
            vendor,
            terms,
            bill: hasDocument ? "Bill on file" : "Bill not uploaded",
            payment,
            compliance,
          },
          status: compliance === "Verified" ? "verified" : "pending",
          href: `/estimates/${line.estimateId}`,
          tags: { category: cat, vendor },
        });
      }
    }
    spendRows.push({ cells: { line: `${group} subtotal`, budget: "", paid: groupTotal, variance: "", vendor: "", terms: "", bill: "", payment: "", compliance: "" }, kind: "subtotal" });
  }
  if (spendRows.length) {
    spendRows.push({ cells: { line: "Total builder spend", budget: "", paid: builderSpend, variance: "", vendor: "", terms: "", bill: "", payment: "", compliance: "" }, kind: "total" });
    spendRows.push({ cells: { line: "Funds available now", budget: "", paid: fundsAvailable, variance: "", vendor: "", terms: "", bill: "", payment: "", compliance: "" }, kind: "total" });
  }

  /* ── Upcoming Commitments (S8: Driven by Assigned Vendor Terms & Deposit Policy) ───── */
  const commitmentRows = (start: string, end: string): { rows: ReportRow[]; total: number } => {
    const rows: ReportRow[] = [];
    let total = 0;
    for (const t of f.tasks) {
      if (t.task_type === "inspection") continue;
      const amount = Number(t.amount) || 0;
      if (amount <= 0) continue;
      const taskStart = (t.start_date ?? "").slice(0, 10);
      if (!taskStart) continue;

      const vendor = t.vendor_id ? f.vendors[t.vendor_id] : null;
      const depositPct = vendor?.deposit_pct != null ? Number(vendor.deposit_pct) : 0;
      const netDays = vendor?.net_days != null ? Number(vendor.net_days) : (vendor?.deposit_pct != null ? 14 : 0);
      const termsDesc = t.vendor_id ? describeVendorTerms(vendor) : "Needs vendor";

      if (depositPct > 0) {
        // 1. Deposit Disbursement (Due at task commencement)
        const depositAmount = Math.round(amount * (depositPct / 100));
        const depositDueDate = taskStart;
        const isPeriod1 = start === p1.start;
        const depositDueHere = (depositDueDate >= start && depositDueDate <= end) ||
          (isPeriod1 && depositDueDate < start && t.status !== "Complete");
        if (depositDueHere) {
          total += depositAmount;
          rows.push({
            cells: {
              item: `${t.name} (Deposit ${depositPct}%)`,
              dates: `Due ${shortDate(depositDueDate)} (at start)`,
              vendor: vendorName(t.vendor_id),
              terms: termsDesc,
              amount: depositAmount,
              invoice: "Deposit required",
            },
            href: `/schedules/${t.schedule_id}`,
            tags: { vendor: vendorName(t.vendor_id), costCode: t.cost_code },
          });
        }

        // 2. Final Balance Disbursement (Due at completion + net_days)
        const balanceAmount = amount - depositAmount;
        const taskEnd = (t.end_date ?? t.start_date ?? "").slice(0, 10) || taskStart;
        const balanceDueDate = addDays(taskEnd, netDays);
        if (balanceAmount > 0 && balanceDueDate >= start && balanceDueDate <= end) {
          total += balanceAmount;
          rows.push({
            cells: {
              item: `${t.name} (Final Net ${netDays})`,
              dates: `Due ${shortDate(balanceDueDate)} (+${netDays}d)`,
              vendor: vendorName(t.vendor_id),
              terms: termsDesc,
              amount: balanceAmount,
              invoice: "Balance on completion",
            },
            href: `/schedules/${t.schedule_id}`,
            tags: { vendor: vendorName(t.vendor_id), costCode: t.cost_code },
          });
        }
      } else if (netDays > 0) {
        // No deposit, Net X days after task completion
        const taskEnd = (t.end_date ?? t.start_date ?? "").slice(0, 10) || taskStart;
        const balanceDueDate = addDays(taskEnd, netDays);
        if (balanceDueDate >= start && balanceDueDate <= end) {
          total += amount;
          rows.push({
            cells: {
              item: `${t.name} (Net ${netDays})`,
              dates: `Due ${shortDate(balanceDueDate)} (+${netDays}d)`,
              vendor: vendorName(t.vendor_id),
              terms: termsDesc,
              amount,
              invoice: "Invoice on completion",
            },
            href: `/schedules/${t.schedule_id}`,
            tags: { vendor: vendorName(t.vendor_id), costCode: t.cost_code },
          });
        }
      } else {
        // Due at task start (standard fallback or unassigned vendor)
        if (taskStart >= start && taskStart <= end) {
          total += amount;
          rows.push({
            cells: {
              item: t.name,
              dates: `${shortDate(t.start_date)} – ${shortDate(t.end_date)}${t.phase ? ` · ${t.phase}` : ""}`,
              vendor: vendorName(t.vendor_id),
              terms: termsDesc,
              amount,
              invoice: "Invoice not available",
            },
            href: `/schedules/${t.schedule_id}`,
            tags: { vendor: vendorName(t.vendor_id), costCode: t.cost_code },
          });
        }
      }
    }
    return { rows, total };
  };
  const period1 = commitmentRows(p1.start, p1.end);
  const period2 = commitmentRows(p2.start, p2.end);
  const committed = period1.total + period2.total;
  const gap = committed - fundsAvailable;

  /* ── Bottom Line ──────────────────────────────────────────────────── */
  const daysToFund =
    (f.loans.find((l) => l.id === nextDraw?.loan_id)?.days_to_fund ?? f.funding?.days_to_fund ?? null) || null;
  let recommendation: string;
  if (gap <= 0) {
    recommendation =
      "Funds on hand cover everything scheduled in the forward window. No draw is required to keep the job moving.";
  } else if (nextDraw && daysToFund != null) {
    const needBy = p2.start;
    const requestBy = addDays(needBy, -daysToFund);
    const uncovered = gap - (nextDraw.amount_requested || 0);
    recommendation = `Request draw ${nextDraw.draw_number} for ${usd(
      nextDraw.amount_requested,
    )} by ${shortDate(requestBy)} — ${daysToFund} days from request to funding. After it funds, ${
      uncovered > 0 ? `${usd(uncovered)} of the forward commitment is still uncovered` : "the forward commitment is fully covered"
    }.`;
  } else {
    recommendation = `${usd(
      gap,
    )} of the forward commitment is not covered by funds on hand. Add the next draw and its days-to-fund in Funding Setup to get a request-by date.`;
  }

  const sections: ReportSection[] = [
    {
      title: "Funding Progress — Draw Schedule",
      columns: [
        { key: "source", label: "Source" },
        { key: "covered", label: "What it covered" },
        { key: "amount", label: "Amount", money: true },
        { key: "status", label: "Status" },
      ],
      rows: drawRows,
      helper: drawRows.length ? undefined : "No draws recorded in Funding Setup yet.",
    },
    {
      title: "Spend to Date",
       helper: "Completed estimate activities, audited against bills, payment status, vendors, and payment terms.",
      columns: [
        { key: "line", label: "Line" },
         { key: "budget", label: "Budgeted", money: true },
         { key: "paid", label: "Actual / paid", money: true },
         { key: "variance", label: "Variance", money: true },
         { key: "vendor", label: "Vendor" },
         { key: "terms", label: "Payment terms" },
         { key: "bill", label: "Bill evidence" },
         { key: "payment", label: "Payment status" },
         { key: "compliance", label: "Compliance" },
      ],
      rows: spendRows,
    },
    {
      title: `Upcoming Commitments — Period 1 (${shortDate(p1.start)} – ${shortDate(p1.end)})`,
      columns: [
        { key: "item", label: "Item" },
        { key: "dates", label: "Scheduled" },
        { key: "vendor", label: "Vendor" },
        { key: "terms", label: "Payment terms" },
        { key: "amount", label: "Amount", money: true },
        { key: "invoice", label: "Invoice" },
      ],
      rows: period1.rows.length
        ? [...period1.rows, { cells: { item: "Period 1 total", dates: "", vendor: "", terms: "", amount: period1.total, invoice: "" }, kind: "total" as const }]
        : [],
    },
    {
      title: `Upcoming Commitments — Period 2 (${shortDate(p2.start)} – ${shortDate(p2.end)})`,
      columns: [
        { key: "item", label: "Item" },
        { key: "dates", label: "Scheduled" },
        { key: "vendor", label: "Vendor" },
        { key: "terms", label: "Payment terms" },
        { key: "amount", label: "Amount", money: true },
        { key: "invoice", label: "Invoice" },
      ],
      rows: period2.rows.length
        ? [...period2.rows, { cells: { item: "Period 2 total", dates: "", vendor: "", terms: "", amount: period2.total, invoice: "" }, kind: "total" as const }]
        : [],
    },
    {
      title: "Bottom Line",
      columns: [
        { key: "line", label: "Line" },
        { key: "amount", label: "Amount", money: true },
      ],
      rows: [
        { cells: { line: "Committed (forward window)", amount: committed } },
        { cells: { line: "Funds available now", amount: fundsAvailable } },
        { cells: { line: "Gap to cover", amount: gap }, kind: "total" },
      ],
      paragraphs: [recommendation],
    },
    {
      title: "Notes",
      columns: [],
      rows: [],
      paragraphs: [
        f.schedule
          ? "Schedule is live and the forward window is drawn from it."
          : "No build schedule is attached yet, so the forward window has nothing scheduled in it.",
        f.estimate
          ? "Spend is posted against the linked estimate's cost tracking."
          : "No estimate is linked, so no spend can be posted against a budget line.",
        lenderFunded
          ? "Funded as a lender-financed project; draws are reimbursed against the submitted budget."
          : fundingMode === "contract" ? "Funded through a contract payment schedule." : "Project is self-funded.",
      ],
    },
  ];

  const lenderLine = lenderFunded
    ? activeLoans.map((l) => `${l.lender_name ?? "Lender"} (${l.label})`).join(", ") || "Not available"
    : fundingMode === "contract" ? "Contract payment schedule" : "Self-funded";

  return {
    key: `cash-flow-${cadence}`,
    title: `Cash Flow Report — ${CADENCE_LABEL[cadence]}`,
    subtitle: dealLabel(f.deal),
    meta: [
      { label: "Project", value: dealLabel(f.deal) },
      { label: "Address", value: f.deal.address ?? "Not available" },
      { label: "Job number", value: f.deal.id.slice(0, 8).toUpperCase() },
      { label: "Lender / client", value: lenderLine },
      { label: "Reporting period", value: `${shortDate(backStart)} – ${shortDate(fwdEnd)}` },
      { label: "Prepared by", value: `BuildOS for ${opts.companyName}` },
    ],
    heroCount: 3,
    cards: [
      { label: "Total budget", value: usd(totalBudget), helper: "Fixed project budget" },
      {
        label: "Funded to date",
        value: usd(fundedToDate),
        helper: totalBudget > 0 ? `${Math.round((fundedToDate / totalBudget) * 100)}% of budget` : "No budget set",
      },
      {
        label: "Next draw due",
        value: nextDraw ? usd(nextDraw.amount_requested) : "—",
        helper: nextDraw ? shortDate(nextDraw.date_expected) : "No draw scheduled",
        tone: "warning",
      },
      { label: lenderFunded ? "Remaining loan funds" : "Funding remaining", value: usd(lenderFunded ? remainingLoanFunds : Math.max(0, totalBudget - fundedToDate)), helper: "Approved funding less funded draws" },
      { label: "Lender holdback / retainage", value: lenderFunded ? usd(holdbackRemaining) : "—", helper: lenderFunded ? "Separate from remaining loan funds" : "Not applicable" },
      { label: "Spend to date", value: usd(spendToDate) },
      {
        label: "Funds available now",
        value: usd(fundsAvailable),
        helper: "Funded minus spend",
        tone: fundsAvailable < 0 ? "negative" : "positive",
      },
    ],
    sections,
  };
}
