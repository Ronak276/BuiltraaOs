/** Shared types and helpers for company licenses & insurance tracking. */

export const COMPLIANCE_KINDS = [
  { value: "general_liability", label: "General Liability", group: "Insurance" },
  { value: "workers_comp", label: "Workers' Compensation", group: "Insurance" },
  { value: "builders_risk", label: "Builder's Risk", group: "Insurance" },
  { value: "commercial_auto", label: "Commercial Auto", group: "Insurance" },
  { value: "umbrella", label: "Umbrella / Excess", group: "Insurance" },
  { value: "professional", label: "Professional Liability", group: "Insurance" },
  { value: "license", label: "Contractor License", group: "Licenses & Bonds" },
  { value: "bond", label: "Surety Bond", group: "Licenses & Bonds" },
  { value: "other", label: "Other", group: "Other" },
] as const;

export type ComplianceKind = (typeof COMPLIANCE_KINDS)[number]["value"];

export function kindLabel(kind: string | null): string {
  return COMPLIANCE_KINDS.find((k) => k.value === kind)?.label ?? "Other";
}

export const COMMON_CARRIERS = [
  "Travelers",
  "Liberty Mutual",
  "The Hartford",
  "Nationwide",
  "CNA",
  "Chubb",
  "State Farm",
  "Zurich",
  "Berkshire Hathaway Guard",
  "Next Insurance",
  "Hiscox",
  "Builders Mutual",
  "Employers",
  "State Licensing Board",
] as const;

export const US_STATES = [
  { code: "AL", name: "Alabama" },
  { code: "AK", name: "Alaska" },
  { code: "AZ", name: "Arizona" },
  { code: "AR", name: "Arkansas" },
  { code: "CA", name: "California" },
  { code: "CO", name: "Colorado" },
  { code: "CT", name: "Connecticut" },
  { code: "DE", name: "Delaware" },
  { code: "FL", name: "Florida" },
  { code: "GA", name: "Georgia" },
  { code: "HI", name: "Hawaii" },
  { code: "ID", name: "Idaho" },
  { code: "IL", name: "Illinois" },
  { code: "IN", name: "Indiana" },
  { code: "IA", name: "Iowa" },
  { code: "KS", name: "Kansas" },
  { code: "KY", name: "Kentucky" },
  { code: "LA", name: "Louisiana" },
  { code: "ME", name: "Maine" },
  { code: "MD", name: "Maryland" },
  { code: "MA", name: "Massachusetts" },
  { code: "MI", name: "Michigan" },
  { code: "MN", name: "Minnesota" },
  { code: "MS", name: "Mississippi" },
  { code: "MO", name: "Missouri" },
  { code: "MT", name: "Montana" },
  { code: "NE", name: "Nebraska" },
  { code: "NV", name: "Nevada" },
  { code: "NH", name: "New Hampshire" },
  { code: "NJ", name: "New Jersey" },
  { code: "NM", name: "New Mexico" },
  { code: "NY", name: "New York" },
  { code: "NC", name: "North Carolina" },
  { code: "ND", name: "North Dakota" },
  { code: "OH", name: "Ohio" },
  { code: "OK", name: "Oklahoma" },
  { code: "OR", name: "Oregon" },
  { code: "PA", name: "Pennsylvania" },
  { code: "RI", name: "Rhode Island" },
  { code: "SC", name: "South Carolina" },
  { code: "SD", name: "South Dakota" },
  { code: "TN", name: "Tennessee" },
  { code: "TX", name: "Texas" },
  { code: "UT", name: "Utah" },
  { code: "VT", name: "Vermont" },
  { code: "VA", name: "Virginia" },
  { code: "WA", name: "Washington" },
  { code: "WV", name: "West Virginia" },
  { code: "WI", name: "Wisconsin" },
  { code: "WY", name: "Wyoming" },
  { code: "DC", name: "District of Columbia" },
  { code: "FED", name: "Federal / Multi-State" },
] as const;

export const COVERAGE_PRESETS = [
  { value: 500_000, label: "$500K" },
  { value: 1_000_000, label: "$1M" },
  { value: 2_000_000, label: "$2M" },
  { value: 5_000_000, label: "$5M" },
  { value: 10_000_000, label: "$10M" },
] as const;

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
  owner_id?: string | null;
  kind: string;
  // UI & DB Aliases
  label: string | null;
  title: string;
  carrier: string | null;
  issuer: string | null;
  policy_number: string | null;
  identifier: string | null;
  state: string | null;
  coverage_limit: number | null;
  coverage_amount: string | null;
  annual_premium: number | null;
  effective_on: string | null;
  effective_date: string | null;
  expires_on: string | null;
  storage_path: string | null;
  file_name: string | null;
  file_size?: number | null;
  is_verified?: boolean;
  notes: string | null;
  review: PremiumReview | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};

export function normalizeComplianceItem(raw: any): ComplianceItem {
  const title = raw.title || raw.label || kindLabel(raw.kind);
  const issuer = raw.issuer || raw.carrier || null;
  const identifier = raw.identifier || raw.policy_number || null;
  const effectiveDate = raw.effective_date || raw.effective_on || null;
  
  // Extract numeric coverage limit
  let coverageLimit: number | null = null;
  if (typeof raw.coverage_limit === "number" && !Number.isNaN(raw.coverage_limit)) {
    coverageLimit = raw.coverage_limit;
  } else if (raw.coverage_amount) {
    const num = Number(String(raw.coverage_amount).replace(/[^0-9.]/g, ""));
    if (Number.isFinite(num) && num > 0) coverageLimit = num;
  }

  // Extract formatted coverage amount string
  const coverageAmount = raw.coverage_amount || (coverageLimit != null ? `$${coverageLimit.toLocaleString("en-US")}` : null);

  const annualPremium = raw.annual_premium != null ? Number(raw.annual_premium) : null;

  return {
    id: raw.id,
    company_id: raw.company_id,
    owner_id: raw.owner_id || null,
    kind: raw.kind || "general_liability",
    label: title,
    title: title,
    carrier: issuer,
    issuer: issuer,
    policy_number: identifier,
    identifier: identifier,
    state: raw.state || null,
    coverage_limit: coverageLimit,
    coverage_amount: coverageAmount,
    annual_premium: Number.isFinite(annualPremium) ? annualPremium : null,
    effective_on: effectiveDate,
    effective_date: effectiveDate,
    expires_on: raw.expires_on || null,
    storage_path: raw.storage_path || null,
    file_name: raw.file_name || null,
    file_size: raw.file_size || null,
    is_verified: !!raw.is_verified,
    notes: raw.notes || null,
    review: raw.review || null,
    reviewed_at: raw.reviewed_at || null,
    created_at: raw.created_at || new Date().toISOString(),
    updated_at: raw.updated_at || new Date().toISOString(),
  };
}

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

export function reviewIsStale(reviewedAt: string | null): boolean {
  if (!reviewedAt) return true;
  const t = new Date(reviewedAt).getTime();
  if (Number.isNaN(t)) return true;
  return Date.now() - t > 365 * 86_400_000;
}

