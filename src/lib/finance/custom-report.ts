/**
 * Custom report builder used by Ask Foreman.
 *
 * Foreman only chooses the parameters. Every row below comes from a record that
 * already exists — a posted bill or an estimate/underwriting cost line — so no
 * figure here is estimated, projected or invented.
 */
import { usd, type FinanceReport, type ReportRow } from "./types";
import { dealLabel, type DealFinance } from "./deal-facts";
import { dealCostLines } from "./cost-statement";

export type ReportParams = {
  title: string;
  source: "bills" | "costs";
  date_from: string | null;
  date_to: string | null;
  categories: string[];
  vendors: string[];
  group_by: "category" | "vendor" | "project" | "line";
  min_amount: number | null;
};

export const DEFAULT_PARAMS: ReportParams = {
  title: "Custom report",
  source: "costs",
  date_from: null,
  date_to: null,
  categories: [],
  vendors: [],
  group_by: "category",
  min_amount: null,
};

const matches = (needles: string[], hay: string | null | undefined) =>
  !needles.length || needles.some((n) => (hay ?? "").toLowerCase().includes(n.toLowerCase()));

export function buildCustomReport(
  deals: DealFinance[],
  p: ReportParams,
  opts: { companyName: string },
): FinanceReport {
  type Entry = { project: string; group: string; line: string; vendor: string; date: string; amount: number; href: string | null };
  const entries: Entry[] = [];

  for (const f of deals) {
    const project = dealLabel(f.deal);
    if (p.source === "bills") {
      const lineById = Object.fromEntries(f.lines.map((l) => [l.id, l]));
      for (const b of f.bills) {
        const line = b.item_id ? lineById[b.item_id] : undefined;
        const date = (b.bill_date ?? "").slice(0, 10);
        if (p.date_from && date && date < p.date_from) continue;
        if (p.date_to && date && date > p.date_to) continue;
        const vendor = b.vendor_name ?? (b.vendor_id ? f.vendors[b.vendor_id]?.name : null) ?? "Not available";
        if (!matches(p.categories, line?.category)) continue;
        if (!matches(p.vendors, vendor)) continue;
        if (p.min_amount != null && b.amount < p.min_amount) continue;
        entries.push({
          project,
          group: line?.category ?? "Unassigned",
          line: line?.description || b.reference || "Cost",
          vendor,
          date,
          amount: b.amount,
          href: line ? `/estimates/${line.estimateId}` : `/deals/${f.deal.id}`,
        });
      }
    } else {
      for (const l of dealCostLines(f)) {
        if (!matches(p.categories, l.category) && !matches(p.categories, l.line)) continue;
        if (p.vendors.length) continue; // cost lines carry no vendor
        const amount = l.toDate + l.toComplete;
        if (p.min_amount != null && amount < p.min_amount) continue;
        entries.push({
          project,
          group: l.category,
          line: l.line,
          vendor: "—",
          date: "",
          amount,
          href: l.href ?? null,
        });
      }
    }
  }

  const keyOf = (e: Entry) =>
    p.group_by === "vendor" ? e.vendor : p.group_by === "project" ? e.project : p.group_by === "line" ? e.line : e.group;

  const groups = new Map<string, Entry[]>();
  for (const e of entries) groups.set(keyOf(e), [...(groups.get(keyOf(e)) ?? []), e]);

  const rows: ReportRow[] = [];
  let total = 0;
  for (const [group, list] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    rows.push({ cells: { line: group, project: "", vendor: "", date: "", amount: "" }, kind: "subtotal" });
    let sub = 0;
    for (const e of list.sort((a, b) => b.amount - a.amount)) {
      sub += e.amount;
      rows.push({
        cells: { line: e.line, project: e.project, vendor: e.vendor, date: e.date || "—", amount: e.amount },
        href: e.href,
        tags: { category: e.group, vendor: e.vendor },
      });
    }
    total += sub;
    rows.push({ cells: { line: `${group} subtotal`, project: "", vendor: "", date: "", amount: sub }, kind: "subtotal" });
  }
  if (rows.length) rows.push({ cells: { line: "Total", project: "", vendor: "", date: "", amount: total }, kind: "total" });

  const paramLine = [
    p.source === "bills" ? "posted bills" : "cost lines",
    p.date_from || p.date_to ? `${p.date_from ?? "start"} → ${p.date_to ?? "today"}` : "all dates",
    p.categories.length ? `categories: ${p.categories.join(", ")}` : null,
    p.vendors.length ? `vendors: ${p.vendors.join(", ")}` : null,
    p.min_amount != null ? `over ${usd(p.min_amount)}` : null,
    `grouped by ${p.group_by}`,
  ]
    .filter(Boolean)
    .join(" · ");

  return {
    key: "custom",
    title: p.title || "Custom report",
    subtitle: deals.length === 1 ? dealLabel(deals[0].deal) : `${deals.length} projects`,
    meta: [
      { label: "Parameters", value: paramLine },
      { label: "Prepared by", value: `Builtraa for ${opts.companyName}` },
    ],
    heroCount: 2,
    cards: [
      { label: "Total", value: usd(total) },
      { label: "Rows", value: String(entries.length) },
    ],
    sections: [
      {
        title: "Results",
        columns: [
          { key: "line", label: "Line" },
          { key: "project", label: "Project" },
          { key: "vendor", label: "Vendor" },
          { key: "date", label: "Date" },
          { key: "amount", label: "Amount", money: true },
        ],
        rows,
      },
    ],
    emptyMessage: "No records in the platform match those parameters",
  };
}
