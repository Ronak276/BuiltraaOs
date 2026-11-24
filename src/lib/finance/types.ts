/**
 * Finance module — shared report model.
 *
 * Finance is a reporting layer only. It reads figures that already exist on the
 * deal (underwriting), the estimate (cost tracking, bills), the schedule and the
 * project's Funding Setup, and presents them. It never recalculates a figure and
 * never invents one: every value in a report is the same value shown on the
 * record it came from, and rows carry a link back to that record.
 */

export type FinanceScope = "project" | "portfolio" | "company";

export const SCOPE_LABEL: Record<FinanceScope, string> = {
  project: "Project",
  portfolio: "Portfolio",
  company: "Company",
};

/** Draw status vocabulary — used everywhere in Finance. */
export type DrawStatus = "funded" | "partially_funded" | "requested" | "next" | "future";

export const DRAW_STATUS_LABEL: Record<DrawStatus, string> = {
  funded: "Funded",
  partially_funded: "Partially funded",
  requested: "Requested, not funded",
  next: "Next",
  future: "Future",
};

/** Report line status vocabulary. */
export type CostStatus = "verified" | "pending" | "unsupported" | "assumption";

export const COST_STATUS_LABEL: Record<CostStatus, string> = {
  verified: "Verified",
  pending: "Pending",
  unsupported: "Unsupported",
  assumption: "Assumption",
};

export type Align = "left" | "right";

export type ReportColumn = {
  key: string;
  label: string;
  align?: Align;
  /** Column is money — right aligned and formatted as USD. */
  money?: boolean;
};

export type ReportRow = {
  /** Cell values keyed by column. Numbers in money columns are formatted. */
  cells: Record<string, string | number | null>;
  /** Category subtotal / total emphasis. */
  kind?: "line" | "subtotal" | "total" | "finding";
  /** Status pill rendered in the Status column when present. */
  status?: CostStatus | DrawStatus | null;
  /** Drill-through: where this figure lives in the product. */
  href?: string | null;
  /** Extra classification used by filters (category / vendor / cost code / project / date). */
  tags?: {
    category?: string | null;
    vendor?: string | null;
    costCode?: string | null;
    project?: string | null;
    date?: string | null;
  };
};

export type ReportSection = {
  title: string;
  /** One-line helper under the section title. */
  helper?: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  /** Rendered as a plain paragraph list instead of a table. */
  paragraphs?: string[];
};

export type ReportCard = { label: string; value: string; helper?: string; tone?: "default" | "positive" | "negative" | "warning" };

export type FinanceReport = {
  key: string;
  title: string;
  subtitle?: string;
  /** Header meta block — project, entity, lender, period, prepared-by. */
  meta: { label: string; value: string }[];
  cards: ReportCard[];
  /** How many of `cards` render as large hero cards; the rest are stat boxes. */
  heroCount?: number;
  sections: ReportSection[];
  /** Empty-state message shown instead of the body when there is nothing yet. */
  emptyMessage?: string;
  /** Optional date range metadata */
  dateRange?: { start: string; end: string };
  /** Optional project id if project-scoped */
  projectId?: string | null;
};

export const usd = (n: number | null | undefined) => {
  if (n == null || !Number.isFinite(Number(n))) return "—";
  const v = Number(n);
  const s = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(Math.abs(v));
  return v < 0 ? `(${s})` : s;
};

export const pct = (n: number | null | undefined, digits = 0) =>
  n == null || !Number.isFinite(Number(n)) ? "—" : `${Number(n).toFixed(digits)}%`;

export const shortDate = (iso: string | null | undefined) => {
  if (!iso) return "Not available";
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return "Not available";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

export const toISO = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return toISO(d);
};
