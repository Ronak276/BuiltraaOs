/** Shared types and helpers for company licenses & insurance tracking. */

export const COMPLIANCE_KINDS = [
  { value: "general_liability", label: "General Liability" },
  { value: "workers_comp", label: "Workers' Compensation" },
  { value: "builders_risk", label: "Builder's Risk" },
  { value: "commercial_auto", label: "Commercial Auto" },
  { value: "umbrella", label: "Umbrella / Excess" },
  { value: "professional", label: "Professional Liability" },
  { value: "license", label: "Contractor License" },
  { value: "bond", label: "Surety Bond" },
  { value: "other", label: "Other" },
] as const;

export type ComplianceKind = (typeof COMPLIANCE_KINDS)[number]["value"];

export function kindLabel(kind: string | null): string {
  return COMPLIANCE_KINDS.find((k) => k.value === kind)?.label ?? "Other";
}

export type PremiumReview = {
  verdict: "in_line" | "possibly_overpaying" | "under_covered" | "unclear";
  headline: string;
  detail: string;
  market_range: string | null;
  ask_your_broker: string[];
};

export type ComplianceItem = {
  id: string;
  company_id: string;
  owner_id: string;
  kind: string;
  label: string | null;
  carrier: string | null;
  policy_number: string | null;
  coverage_limit: number | null;
  annual_premium: number | null;
  effective_on: string | null;
  expires_on: string | null;
  storage_path: string | null;
  file_name: string | null;
  notes: string | null;
  review: PremiumReview | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ComplianceStatus = "active" | "expiring" | "expired" | "unknown";

export const EXPIRING_WINDOW_DAYS = 60;

export function daysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const then = new Date(`${dateStr}T00:00:00`).getTime();
  if (Number.isNaN(then)) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((then - today.getTime()) / 86_400_000);
}

export function statusOf(item: { expires_on: string | null }): ComplianceStatus {
  const d = daysUntil(item.expires_on);
  if (d === null) return "unknown";
  if (d < 0) return "expired";
  if (d <= EXPIRING_WINDOW_DAYS) return "expiring";
  return "active";
}

export const STATUS_LABEL: Record<ComplianceStatus, string> = {
  active: "Active",
  expiring: "Expiring soon",
  expired: "Expired",
  unknown: "No expiry set",
};

/** Tailwind classes for a status chip — semantic tokens only. */
export const STATUS_CLASS: Record<ComplianceStatus, string> = {
  active: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20",
  expiring: "bg-amber-500/10 text-amber-600 border-amber-500/20",
  expired: "bg-destructive/10 text-destructive border-destructive/20",
  unknown: "bg-muted text-muted-foreground border-border",
};

export const VERDICT_LABEL: Record<PremiumReview["verdict"], string> = {
  in_line: "In line with market",
  possibly_overpaying: "Possibly overpaying",
  under_covered: "Coverage looks light",
  unclear: "Not enough detail",
};

export const VERDICT_CLASS: Record<PremiumReview["verdict"], string> = {
  in_line: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20",
  possibly_overpaying: "bg-amber-500/10 text-amber-600 border-amber-500/20",
  under_covered: "bg-destructive/10 text-destructive border-destructive/20",
  unclear: "bg-muted text-muted-foreground border-border",
};

/** A review older than a year should be run again. */
export function reviewIsStale(reviewedAt: string | null): boolean {
  if (!reviewedAt) return true;
  const t = new Date(reviewedAt).getTime();
  if (Number.isNaN(t)) return true;
  return Date.now() - t > 365 * 86_400_000;
}
