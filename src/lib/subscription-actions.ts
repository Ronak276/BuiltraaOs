/**
 * Client-side subscription reads and writes. RLS scopes every row to the
 * signed-in account owner. No card is charged anywhere here — billing is not
 * live yet; these writes record what the account has chosen.
 */
import { supabase } from "@/integrations/supabase/client";
import { DEFAULT_PLAN, type BillingCycle, type PlanId, getPlan, periodPrice } from "./subscription-plans";
import {
  type SubscriptionRow,
  addMonths,
  effectivePeriodPrice,
  quoteChange,
  round2,
} from "./subscription-model";

const SELECT =
  "id, plan_id, billing_cycle, status, seats, started_at, current_period_start, current_period_end, pending_plan_id, pending_billing_cycle, pending_effective_on, cancel_at_period_end, canceled_at, cancel_reason, paused_until, discount_pct, discount_months, discount_started_on, discount_label, past_due_since, suspended_at, autopay_enabled";

const today = () => new Date().toISOString().slice(0, 10);

/** Reads the account's subscription, creating the default record on first visit. */
export async function loadSubscription(userId: string): Promise<SubscriptionRow> {
  const { data, error } = await supabase
    .from("account_subscriptions")
    .select(SELECT)
    .eq("owner_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  
  if (data) {
    const row = data as SubscriptionRow;
    const nowIso = today();
    // If the subscription is active, not canceled, and its current_period_end is in the past,
    // advance the period to the current cycle so the renewal date is always in the future.
    if (row.status === "active" && !row.cancel_at_period_end && row.current_period_end < nowIso) {
      let nextStart = row.current_period_end;
      const monthsToAdd = row.billing_cycle === "yearly" ? 12 : 1;
      let nextEnd = addMonths(nextStart, monthsToAdd);
      while (nextEnd <= nowIso) {
        nextStart = nextEnd;
        nextEnd = addMonths(nextStart, monthsToAdd);
      }
      await supabase
        .from("account_subscriptions")
        .update({
          current_period_start: nextStart,
          current_period_end: nextEnd,
        })
        .eq("id", row.id);
      return {
        ...row,
        current_period_start: nextStart,
        current_period_end: nextEnd,
      };
    }
    return row;
  }

  const start = today();
  const { data: created, error: insErr } = await supabase
    .from("account_subscriptions")
    .insert({
      owner_id: userId,
      plan_id: DEFAULT_PLAN,
      billing_cycle: "monthly",
      current_period_start: start,
      current_period_end: addMonths(start, 1),
    })
    .select(SELECT)
    .single();
  if (insErr) throw new Error(insErr.message);
  return created as SubscriptionRow;
}

export async function loadInvoices(userId: string) {
  const { data, error } = await supabase
    .from("subscription_invoices")
    .select("id, invoice_number, plan_name, period_start, period_end, subtotal, discount, total, status, issued_on, paid_on")
    .eq("owner_id", userId)
    .order("period_start", { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export type InvoiceRow = Awaited<ReturnType<typeof loadInvoices>>[number];

async function logEvent(row: SubscriptionRow, userId: string, e: {
  kind: string;
  from?: string | null;
  to?: string | null;
  proration?: number | null;
  note?: string | null;
  offer?: string | null;
  viaForeman?: boolean;
}) {
  await supabase.from("subscription_events").insert({
    owner_id: userId,
    subscription_id: row.id,
    kind: e.kind,
    from_plan_id: e.from ?? null,
    to_plan_id: e.to ?? null,
    proration_amount: e.proration ?? null,
    note: e.note ?? null,
    offer_accepted: e.offer ?? null,
    via_foreman: e.viaForeman ?? false,
  });
}

/**
 * Applies a plan change. Upgrades start immediately and open a fresh billing
 * period; downgrades are scheduled for the renewal date.
 */
export async function changePlan(
  row: SubscriptionRow,
  userId: string,
  toPlan: PlanId,
  toCycle: BillingCycle,
  opts: { viaForeman?: boolean } = {},
): Promise<SubscriptionRow> {
  const quote = quoteChange(row, toPlan, toCycle);
  const start = today();

  const patch =
    quote.direction === "upgrade"
      ? {
          plan_id: toPlan,
          billing_cycle: toCycle,
          status: "active",
          current_period_start: start,
          current_period_end: addMonths(start, toCycle === "yearly" ? 12 : 1),
          pending_plan_id: null,
          pending_billing_cycle: null,
          pending_effective_on: null,
          cancel_at_period_end: false,
          canceled_at: null,
        }
      : {
          pending_plan_id: toPlan,
          pending_billing_cycle: toCycle,
          pending_effective_on: row.current_period_end,
          cancel_at_period_end: false,
        };

  const { data, error } = await supabase
    .from("account_subscriptions")
    .update(patch)
    .eq("id", row.id)
    .select(SELECT)
    .single();
  if (error) throw new Error(error.message);

  if (quote.direction === "upgrade" && quote.amountDueToday > 0) {
    await recordInvoice(userId, row.id, {
      planName: getPlan(toPlan).name,
      periodStart: start,
      periodEnd: addMonths(start, toCycle === "yearly" ? 12 : 1),
      subtotal: quote.newPlanRemainder,
      discount: quote.unusedCredit,
      total: quote.amountDueToday,
      note: "Prorated plan change",
    });
  }

  await logEvent(row, userId, {
    kind: quote.direction === "upgrade" ? "upgrade" : "downgrade_scheduled",
    from: row.plan_id,
    to: toPlan,
    proration: quote.amountDueToday,
    viaForeman: opts.viaForeman,
  });

  return data as SubscriptionRow;
}

/** Schedules cancellation for the end of the paid period. Access is not cut short. */
export async function cancelAtPeriodEnd(
  row: SubscriptionRow,
  userId: string,
  reason: string,
  opts: { viaForeman?: boolean } = {},
): Promise<SubscriptionRow> {
  const { data, error } = await supabase
    .from("account_subscriptions")
    .update({
      cancel_at_period_end: true,
      canceled_at: new Date().toISOString(),
      cancel_reason: reason || null,
      pending_plan_id: null,
      pending_billing_cycle: null,
      pending_effective_on: null,
    })
    .eq("id", row.id)
    .select(SELECT)
    .single();
  if (error) throw new Error(error.message);
  await logEvent(row, userId, {
    kind: "cancel_scheduled",
    from: row.plan_id,
    note: reason,
    viaForeman: opts.viaForeman,
  });
  return data as SubscriptionRow;
}

export async function resumeSubscription(row: SubscriptionRow, userId: string): Promise<SubscriptionRow> {
  const { data, error } = await supabase
    .from("account_subscriptions")
    .update({ cancel_at_period_end: false, canceled_at: null, cancel_reason: null, status: "active" })
    .eq("id", row.id)
    .select(SELECT)
    .single();
  if (error) throw new Error(error.message);
  await logEvent(row, userId, { kind: "resumed", from: row.plan_id, to: row.plan_id });
  return data as SubscriptionRow;
}

/** Clears a scheduled downgrade before it takes effect. */
export async function clearPendingChange(row: SubscriptionRow, userId: string): Promise<SubscriptionRow> {
  const { data, error } = await supabase
    .from("account_subscriptions")
    .update({ pending_plan_id: null, pending_billing_cycle: null, pending_effective_on: null })
    .eq("id", row.id)
    .select(SELECT)
    .single();
  if (error) throw new Error(error.message);
  await logEvent(row, userId, { kind: "pending_change_cleared", from: row.plan_id });
  return data as SubscriptionRow;
}

export async function applySaveOffer(
  row: SubscriptionRow,
  userId: string,
  offer: { id: string; label: string; pct: number; months: number },
): Promise<SubscriptionRow> {
  const { data, error } = await supabase
    .from("account_subscriptions")
    .update({
      discount_pct: offer.pct,
      discount_months: offer.months,
      discount_started_on: today(),
      discount_label: offer.label,
      cancel_at_period_end: false,
      canceled_at: null,
      pending_plan_id: null,
      pending_billing_cycle: null,
      pending_effective_on: null,
    })
    .eq("id", row.id)
    .select(SELECT)
    .single();
  if (error) throw new Error(error.message);
  await logEvent(row, userId, {
    kind: "offer_accepted",
    from: row.plan_id,
    to: row.plan_id,
    offer: offer.id,
    viaForeman: true,
  });
  return data as SubscriptionRow;
}

async function recordInvoice(
  userId: string,
  subscriptionId: string,
  i: {
    planName: string;
    periodStart: string;
    periodEnd: string;
    subtotal: number;
    discount: number;
    total: number;
    note?: string;
    status?: "paid" | "due";
  },
) {
  const num = `BOS-${i.periodStart.replace(/-/g, "").slice(2)}-${Math.floor(Math.random() * 9000 + 1000)}`;
  const status = i.status ?? "paid";
  await supabase.from("subscription_invoices").insert({
    owner_id: userId,
    subscription_id: subscriptionId,
    invoice_number: num,
    plan_name: i.note ? `${i.planName} — ${i.note}` : i.planName,
    period_start: i.periodStart,
    period_end: i.periodEnd,
    subtotal: round2(i.subtotal),
    discount: round2(i.discount),
    total: round2(i.total),
    status,
    issued_on: i.periodStart,
    paid_on: status === "paid" ? i.periodStart : null,
  });
}

/**
 * Ensures the current billing period has an invoice on file.
 * If autopay is ON, invoice is created as paid.
 * If autopay is OFF, invoice is created as due (with 5-day grace period).
 */
export async function ensureCurrentInvoice(row: SubscriptionRow, userId: string, existing: InvoiceRow[]) {
  if (existing.some((i) => i.period_start === row.current_period_start)) return;
  const plan = getPlan(row.plan_id);
  const gross = periodPrice(plan, row.billing_cycle as BillingCycle);
  const net = effectivePeriodPrice(row);
  const isAutopay = row.autopay_enabled ?? true;

  await recordInvoice(userId, row.id, {
    planName: `${plan.name} (${row.billing_cycle === "yearly" ? "annual" : "monthly"})`,
    periodStart: row.current_period_start,
    periodEnd: row.current_period_end,
    subtotal: gross,
    discount: round2(gross - net),
    total: net,
    status: isAutopay ? "paid" : "due",
  });
}

/** Pay an unpaid/due invoice using default payment method */
export async function payInvoiceWithStripe(invoiceId: string, userId: string, amount: number) {
  const { processInvoicePayment } = await import("@/lib/payments.functions");
  const res = await processInvoicePayment({
    data: {
      userId,
      invoiceId,
      amount,
    },
  });
  if (!res.ok) throw new Error(res.error || "Payment processing failed");
  return res;
}

