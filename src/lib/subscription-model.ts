/**
 * Pure subscription maths: period arithmetic, proration, and the plain-language
 * summary of what a plan change costs or credits. No I/O, no React.
 */
import {
  type BillingCycle,
  type PlanId,
  type SubscriptionPlan,
  getPlan,
  periodPrice,
  planRank,
} from "./subscription-plans";

export type SubscriptionRow = {
  id: string;
  plan_id: string;
  billing_cycle: string;
  status: string;
  seats: number;
  started_at: string;
  current_period_start: string;
  current_period_end: string;
  pending_plan_id: string | null;
  pending_billing_cycle: string | null;
  pending_effective_on: string | null;
  cancel_at_period_end: boolean;
  canceled_at: string | null;
  cancel_reason: string | null;
  paused_until: string | null;
  discount_pct: number | null;
  discount_months: number | null;
  discount_started_on: string | null;
  discount_label: string | null;
  past_due_since?: string | null;
  suspended_at?: string | null;
  autopay_enabled?: boolean;
};

const DAY = 86400000;

export const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });

export const longDate = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

export function daysBetween(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${toIso.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.max(0, Math.round((b - a) / DAY));
}

export function daysRemaining(row: SubscriptionRow, today = new Date()): number {
  const iso = today.toISOString().slice(0, 10);
  return daysBetween(iso, row.current_period_end);
}

export function periodLength(row: SubscriptionRow): number {
  return Math.max(1, daysBetween(row.current_period_start, row.current_period_end));
}

/** Price actually charged this period, after any active save-offer discount. */
export function effectivePeriodPrice(row: SubscriptionRow): number {
  const plan = getPlan(row.plan_id);
  const base = periodPrice(plan, row.billing_cycle as BillingCycle);
  const pct = discountActive(row) ? Number(row.discount_pct) || 0 : 0;
  return round2(base * (1 - pct / 100));
}

export function discountActive(row: SubscriptionRow, today = new Date()): boolean {
  if (!row.discount_pct || !row.discount_months || !row.discount_started_on) return false;
  const start = new Date(`${row.discount_started_on}T00:00:00Z`);
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + row.discount_months);
  return today < end;
}

export function discountEndsOn(row: SubscriptionRow): string | null {
  if (!row.discount_started_on || !row.discount_months) return null;
  const end = new Date(`${row.discount_started_on}T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + row.discount_months);
  return end.toISOString().slice(0, 10);
}

export type ProrationQuote = {
  fromPlan: SubscriptionPlan;
  toPlan: SubscriptionPlan;
  direction: "upgrade" | "downgrade" | "same";
  daysLeft: number;
  daysInPeriod: number;
  /** Unused value of the current plan for the rest of this period. */
  unusedCredit: number;
  /** Cost of the new plan for the rest of this period. */
  newPlanRemainder: number;
  /** Positive = charged today. Negative = credited to the account. */
  amountDueToday: number;
  /** When the change takes effect. Upgrades are immediate, downgrades at renewal. */
  effectiveOn: string;
  nextRenewalAmount: number;
  summary: string;
};

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Proration follows the standard rule: upgrades take effect immediately and the
 * customer pays the difference for the days left in the period; downgrades take
 * effect at renewal, so nothing is charged now and the credit shows as the
 * lower renewal amount.
 */
export function quoteChange(
  row: SubscriptionRow,
  toPlanId: PlanId,
  toCycle: BillingCycle = row.billing_cycle as BillingCycle,
  today = new Date(),
): ProrationQuote {
  const fromPlan = getPlan(row.plan_id);
  const toPlan = getPlan(toPlanId);
  const daysInPeriod = periodLength(row);
  const daysLeft = Math.min(daysInPeriod, daysRemaining(row, today));

  const fromTotal = effectivePeriodPrice(row);
  const toTotal = periodPrice(toPlan, toCycle);

  const unusedCredit = round2((fromTotal * daysLeft) / daysInPeriod);
  const newPlanRemainder = round2((toTotal * daysLeft) / daysInPeriod);

  const rankDelta = planRank(toPlanId) - planRank(row.plan_id);
  const cycleUpgrade = toCycle === "yearly" && row.billing_cycle === "monthly";
  const direction: ProrationQuote["direction"] =
    rankDelta > 0 || (rankDelta === 0 && cycleUpgrade)
      ? "upgrade"
      : rankDelta < 0
        ? "downgrade"
        : "same";

  const isUpgrade = direction === "upgrade";
  const amountDueToday = isUpgrade ? round2(Math.max(0, newPlanRemainder - unusedCredit)) : 0;
  const effectiveOn = isUpgrade ? today.toISOString().slice(0, 10) : row.current_period_end;

  const summary = isUpgrade
    ? `You'll be charged ${usd(amountDueToday)} today for the ${daysLeft} days left in this billing period, with ${usd(unusedCredit)} of your current plan credited back. From ${longDate(effectiveOn)} you pay ${usd(toTotal)} per ${toCycle === "yearly" ? "year" : "month"}.`
    : direction === "downgrade"
      ? `Nothing is charged today. You keep ${fromPlan.name} until ${longDate(row.current_period_end)}, then ${toPlan.name} starts at ${usd(toTotal)} per ${toCycle === "yearly" ? "year" : "month"} — a saving of ${usd(Math.max(0, fromTotal - toTotal))} per period.`
      : `You're already on ${toPlan.name}. Nothing changes and nothing is charged.`;

  return {
    fromPlan,
    toPlan,
    direction,
    daysLeft,
    daysInPeriod,
    unusedCredit,
    newPlanRemainder,
    amountDueToday,
    effectiveOn,
    nextRenewalAmount: toTotal,
    summary,
  };
}

/** What a cancellation means, in plain language. */
export function quoteCancellation(row: SubscriptionRow, today = new Date()) {
  const plan = getPlan(row.plan_id);
  const daysLeft = daysRemaining(row, today);
  return {
    planName: plan.name,
    accessUntil: row.current_period_end,
    daysLeft,
    refund: 0,
    summary: `Your ${plan.name} plan stays fully active until ${longDate(row.current_period_end)} — ${daysLeft} more ${daysLeft === 1 ? "day" : "days"}. You won't be billed again, and nothing is charged today. Your projects, estimates and documents stay in your account.`,
  };
}

export function addMonths(iso: string, months: number): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

export function statusLabel(row: SubscriptionRow, hasPaymentMethod = true): { label: string; tone: "good" | "warn" | "muted" } {
  if (row.paused_until) return { label: `Paused until ${longDate(row.paused_until)}`, tone: "warn" };
  if (row.cancel_at_period_end)
    return { label: `Cancels ${longDate(row.current_period_end)}`, tone: "warn" };
  if (row.status === "canceled") return { label: "Canceled", tone: "muted" };
  if (row.pending_plan_id)
    return { label: `${getPlan(row.pending_plan_id).name} starts ${longDate(row.pending_effective_on ?? row.current_period_end)}`, tone: "warn" };
  if (!hasPaymentMethod)
    return { label: "Payment Method Required", tone: "warn" };
  return { label: "Active", tone: "good" };
}
