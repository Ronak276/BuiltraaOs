import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  FileText,
  Headphones,
  Loader2,
  Mail,
  PhoneCall,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Undo2,
  AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { confirm } from "@/components/confirm-dialog";
import { EmptyState, PaneHeader, SectionCard } from "@/components/settings/shared";
import { SubscriptionForemanChat } from "@/components/settings/subscription-foreman-chat";
import { ScheduleCallDialog } from "@/components/settings/schedule-call-dialog";
import { UpgradeDialog } from "@/components/settings/upgrade-dialog";
import { StripeCheckoutDialog } from "@/components/StripeCheckoutDialog";
import type { StripeCheckoutSession } from "@/lib/stripe";
import { promoteDraftAndCheckout } from "@/lib/payments.functions";
import {
  type BillingCycle,
  type PlanId,
  PLAN_CATALOG,
  SAVE_OFFER,
  SUPPORT,
  getPlan,
  periodPrice,
} from "@/lib/subscription-plans";
import {
  type SubscriptionRow,
  discountActive,
  discountEndsOn,
  effectivePeriodPrice,
  longDate,
  quoteCancellation,
  quoteChange,
  statusLabel,
  usd,
} from "@/lib/subscription-model";
import {
  type InvoiceRow,
  applySaveOffer,
  cancelAtPeriodEnd,
  changePlan,
  clearPendingChange,
  ensureCurrentInvoice,
  loadInvoices,
  loadSubscription,
  resumeSubscription,
  payInvoiceWithStripe,
} from "@/lib/subscription-actions";
import { exportInvoicesPdf } from "@/lib/invoice-export";
import { PaymentMethods } from "@/components/settings/payment-methods";
import {
  DisputeDialog,
  DisputeList,
  type DisputeTarget,
} from "@/components/settings/billing-disputes";
import { type PurchaseRow, loadPurchases, loadPaymentMethods } from "@/lib/billing-account";

type Flow =
  | { kind: "cancel" }
  | { kind: "downgrade"; plan: PlanId; cycle: BillingCycle }
  | null;

export function Subscriptions() {
  const qc = useQueryClient();
  const [cycle, setCycle] = useState<BillingCycle>("monthly");
  const [flow, setFlow] = useState<Flow>(null);
  const [working, setWorking] = useState(false);
  const [payingInvoiceId, setPayingInvoiceId] = useState<string | null>(null);
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null);
  const [marketplaceCheckoutSession, setMarketplaceCheckoutSession] = useState<StripeCheckoutSession | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [upgradeTarget, setUpgradeTarget] = useState<{
    plan: PlanId;
    cycle: BillingCycle;
    quote: ReturnType<typeof quoteChange>;
  } | null>(null);
  const [dispute, setDispute] = useState<DisputeTarget | null>(null);

  const account = useQuery({
    queryKey: ["subscription"],
    queryFn: async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Not signed in");
      const row = await loadSubscription(user.id);
      let invoices = await loadInvoices(user.id);
      await ensureCurrentInvoice(row, user.id, invoices);
      invoices = await loadInvoices(user.id);
      const purchases = await loadPurchases(user.id);
      const paymentMethods = await loadPaymentMethods(user.id);
      return { userId: user.id, email: user.email ?? "", row, invoices, purchases, paymentMethods };
    },
  });

  useEffect(() => {
    if (account.data) setCycle(account.data.row.billing_cycle as BillingCycle);
  }, [account.data?.row.billing_cycle]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["subscription"] });

  if (account.isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground py-16 justify-center">
        <Loader2 className="size-4 animate-spin" /> Loading your subscription…
      </div>
    );
  }
  if (account.error || !account.data) {
    return (
      <div className="space-y-6">
        <PaneHeader title="Subscriptions" icon={CalendarClock} />
        <SectionCard>
          <p className="text-sm text-muted-foreground">
            We couldn't load your subscription. Refresh the page, or email {SUPPORT.email}.
          </p>
        </SectionCard>
      </div>
    );
  }

  const { row, invoices, purchases, userId, email, paymentMethods } = account.data;
  const hasPaymentMethod = paymentMethods.length > 0;
  const plan = getPlan(row.plan_id);
  const status = statusLabel(row, hasPaymentMethod);
  const onDiscount = discountActive(row);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setWorking(true);
    try {
      await fn();
      await refresh();
      toast.success(ok);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setWorking(false);
    }
  }

  async function selectPlan(target: PlanId, targetCycle: BillingCycle) {
    const quote = quoteChange(row, target, targetCycle);
    if (quote.direction === "same") return;
    if (quote.direction === "downgrade") {
      setFlow({ kind: "downgrade", plan: target, cycle: targetCycle });
      return;
    }
    // For upgrades: open UpgradeDialog for payment selection & real Stripe settlement
    setUpgradeTarget({ plan: target, cycle: targetCycle, quote });
  }

  const flowQuote =
    flow?.kind === "downgrade"
      ? quoteChange(row, flow.plan, flow.cycle)
      : flow?.kind === "cancel"
        ? quoteCancellation(row)
        : null;

  async function handlePayPurchase(orderId: string) {
    setPayingOrderId(orderId);
    const t = toast.loading("Preparing checkout…");
    try {
      const res = await promoteDraftAndCheckout({
        data: {
          draft_order_id: orderId,
          return_url: `${window.location.origin}/settings`,
          environment: "sandbox",
        },
      });

      if ("error" in res) throw new Error(res.error);
      toast.dismiss(t);
      setMarketplaceCheckoutSession(res);
    } catch (err: any) {
      toast.error(err?.message || "Could not open checkout", { id: t });
    } finally {
      setPayingOrderId(null);
    }
  }

  return (
    <div className="space-y-6">
      <PaneHeader
        title="Subscriptions"
        subtitle="Your plan, billing history and support — all self-serve."
        icon={CalendarClock}
        actions={
          invoices.length > 0 ? (
            <button
              onClick={() => exportInvoicesPdf(invoices, email)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border bg-background hover:border-primary/40 text-xs font-display font-bold uppercase tracking-wider"
            >
              <Download className="size-3.5" /> Download invoices
            </button>
          ) : undefined
        }
      />

      {/* Current plan */}
      <SectionCard>
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="min-w-0">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Current plan
            </div>
            <h3 className="font-display font-bold text-2xl mt-1">{plan.name}</h3>
            <p className="text-sm text-muted-foreground mt-1">{plan.tagline}</p>
            <p className="text-sm mt-3">
              <span className="font-display font-bold text-lg">{usd(effectivePeriodPrice(row))}</span>{" "}
              <span className="text-muted-foreground">
                per {row.billing_cycle === "yearly" ? "year" : "month"} · renews{" "}
                {longDate(row.current_period_end)}
              </span>
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              Member since {longDate(row.started_at)} · {plan.seats}
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest px-2.5 py-1 rounded-full border ${
              status.tone === "good"
                ? "text-emerald-700 bg-emerald-500/10 border-emerald-500/20"
                : status.tone === "warn"
                  ? "text-accent-amber bg-accent-amber/10 border-accent-amber/30"
                  : "text-muted-foreground bg-muted border-border"
            }`}
          >
            {status.tone === "good" ? (
              <CheckCircle2 className="size-3" />
            ) : status.tone === "warn" ? (
              <AlertTriangle className="size-3" />
            ) : (
              <Clock className="size-3" />
            )}
            {status.label}
          </span>
        </div>

        {onDiscount && (
          <div className="mt-4 flex items-center gap-3 p-3 rounded-xl bg-accent-amber/10 border border-accent-amber/30">
            <Sparkles className="size-4 text-accent-amber shrink-0" />
            <p className="text-xs">
              {row.discount_label} is active on your account
              {discountEndsOn(row) ? ` until ${longDate(discountEndsOn(row)!)}` : ""}.
            </p>
          </div>
        )}

        {row.pending_plan_id && (
          <div className="mt-4 flex items-center justify-between gap-3 flex-wrap p-3 rounded-xl bg-muted/30 border border-border">
            <p className="text-xs">
              {getPlan(row.pending_plan_id).name} starts on{" "}
              {longDate(row.pending_effective_on ?? row.current_period_end)}. You keep {plan.name}{" "}
              until then.
            </p>
            <button
              disabled={working}
              onClick={() => run(() => clearPendingChange(row, userId), "Scheduled change removed.")}
              className="inline-flex items-center gap-1.5 text-xs font-display font-bold uppercase tracking-wider text-primary"
            >
              <Undo2 className="size-3.5" /> Keep {plan.name}
            </button>
          </div>
        )}

        {row.cancel_at_period_end && (
          <div className="mt-4 flex items-center justify-between gap-3 flex-wrap p-3 rounded-xl bg-accent-amber/10 border border-accent-amber/30">
            <p className="text-xs">
              Your plan ends on {longDate(row.current_period_end)}. Everything keeps working until then.
            </p>
            <button
              disabled={working}
              onClick={() => run(() => resumeSubscription(row, userId), "Welcome back — your plan continues.")}
              className="inline-flex items-center gap-1.5 text-xs font-display font-bold uppercase tracking-wider text-primary"
            >
              <Undo2 className="size-3.5" /> Keep my plan
            </button>
          </div>
        )}

        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 mt-5">
          {plan.features.map((f) => (
            <li key={f} className="flex items-start gap-2 text-sm">
              <CheckCircle2 className="size-4 text-primary shrink-0 mt-0.5" /> {f}
            </li>
          ))}
        </ul>

        <div className="mt-5 flex items-center gap-3 p-3 rounded-xl bg-muted/30 border border-border">
          {hasPaymentMethod ? (
            <>
              <ShieldCheck className="size-4 text-emerald-500 shrink-0" />
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono uppercase bg-amber-500/15 text-amber-500 border border-amber-500/30">
                  Stripe Test Mode
                </span>
                <p className="text-xs text-muted-foreground">
                  Stripe Sandbox billing is active. Membership charges and invoice settlements are securely processed in test mode via your attached payment methods.
                </p>
              </div>
            </>
          ) : (
            <>
              <AlertTriangle className="size-4 text-accent-amber shrink-0" />
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono uppercase bg-amber-500/15 text-amber-500 border border-amber-500/30">
                  Stripe Test Mode
                </span>
                <p className="text-xs text-muted-foreground">
                  Stripe Sandbox billing is ready, but no test payment method is on file. Add a test card or bank account below to activate automatic renewals.
                </p>
              </div>
            </>
          )}
        </div>
      </SectionCard>

      <PaymentMethods
        userId={userId}
        subscriptionId={row.id}
        autopay={row.autopay_enabled ?? true}
        billingAddress={null}
      />

      {/* Change plan */}
      <SectionCard
        title="Change your plan"
        description="Move up straight away, or step down at your next renewal. You'll see exactly what changes before you confirm."
        icon={ArrowRight}
        actions={
          <div className="inline-flex rounded-lg border border-border overflow-hidden text-xs font-display font-bold uppercase tracking-wider">
            {(["monthly", "yearly"] as BillingCycle[]).map((c) => (
              <button
                key={c}
                onClick={() => setCycle(c)}
                className={`px-3 py-1.5 ${cycle === c ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground"}`}
              >
                {c === "monthly" ? "Monthly" : "Yearly · 2 months free"}
              </button>
            ))}
          </div>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {PLAN_CATALOG.map((p) => {
            const isCurrent = p.id === row.plan_id && cycle === row.billing_cycle;
            const q = quoteChange(row, p.id, cycle);
            return (
              <div
                key={p.id}
                className={`relative bg-background border rounded-2xl p-5 flex flex-col ${
                  p.highlight ? "border-accent-amber/60 ring-1 ring-accent-amber/30" : "border-border"
                }`}
              >
                {p.highlight && (
                  <span className="absolute -top-2.5 left-5 bg-accent-amber text-background text-[10px] font-mono uppercase tracking-widest px-2 py-0.5 rounded-full">
                    Most popular
                  </span>
                )}
                <div className="font-display font-bold text-lg">{p.name}</div>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <span className="font-display font-bold text-3xl">
                    {usd(cycle === "yearly" ? p.yearlyMonthly : p.monthly)}
                  </span>
                  <span className="text-xs font-mono text-muted-foreground">/mo</span>
                </div>
                {cycle === "yearly" && (
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {usd(periodPrice(p, "yearly"))} billed yearly
                  </p>
                )}
                {p.setupFee && (
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    plus a one-time {usd(p.setupFee)} set-up
                  </p>
                )}
                <p className="text-xs text-muted-foreground mt-2 min-h-[2.5rem]">{p.tagline}</p>
                <ul className="mt-3 space-y-1.5 flex-1">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-xs">
                      <CheckCircle2 className="size-3.5 text-primary shrink-0 mt-0.5" /> {f}
                    </li>
                  ))}
                </ul>
                <button
                  disabled={isCurrent || working}
                  onClick={() => selectPlan(p.id, cycle)}
                  className={`mt-4 w-full px-4 py-2.5 rounded-lg font-display font-bold text-xs uppercase tracking-wider transition ${
                    isCurrent
                      ? "bg-muted text-muted-foreground cursor-default"
                      : q.direction === "downgrade"
                        ? "border border-border bg-background hover:border-primary/40"
                        : "bg-primary text-primary-foreground hover:bg-primary/90"
                  }`}
                >
                  {isCurrent
                    ? "Your plan"
                    : q.direction === "downgrade"
                      ? `Move to ${p.name}`
                      : `Upgrade to ${p.name}`}
                </button>
                {!isCurrent && (
                  <p className="text-[11px] text-muted-foreground mt-2 leading-relaxed">
                    {q.direction === "upgrade"
                      ? `${usd(q.amountDueToday)} today, then ${usd(q.nextRenewalAmount)} per ${cycle === "yearly" ? "year" : "month"}.`
                      : `Starts ${longDate(q.effectiveOn)} — nothing charged today.`}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </SectionCard>

      {/* Support */}
      <SectionCard
        title="Your client success team"
        description="Everything here is handled online — most questions are answered before you'd finish a phone queue."
        icon={Headphones}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl border border-border bg-muted/20">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Client success manager
            </div>
            <div className="font-display font-bold mt-1">{SUPPORT.managerName}</div>
            <a
              href={`mailto:${SUPPORT.email}`}
              className="inline-flex items-center gap-1.5 text-sm text-primary mt-1 hover:underline"
            >
              <Mail className="size-3.5" /> {SUPPORT.email}
            </a>
            <p className="text-xs text-muted-foreground mt-2">{SUPPORT.hours}</p>
          </div>
          <div className="p-4 rounded-xl border border-border bg-muted/20 flex flex-col">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Get help
            </div>
            <p className="text-sm mt-1 leading-relaxed">
              {SUPPORT.responseWindow}. Send us a note and we'll come back with an answer or a call
              invite.
            </p>
            <button
              onClick={() => setScheduleOpen(true)}
              className="mt-3 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition text-xs font-display font-bold uppercase tracking-wider cursor-pointer"
            >
              <PhoneCall className="size-3.5" /> Schedule a call
            </button>
          </div>
        </div>
      </SectionCard>

      {/* Billing history */}
      <SectionCard title="Billing history" icon={FileText} padded={invoices.length === 0}>
        {invoices.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No invoices yet"
            body="Once billing starts, every invoice appears here and can be downloaded as a PDF."
            compact
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground border-b border-border/60">
                  <th className="text-left px-4 sm:px-6 py-3">Invoice</th>
                  <th className="text-left py-3">Plan</th>
                  <th className="text-left py-3">Period</th>
                  <th className="text-right py-3">Total</th>
                  <th className="text-right py-3">Status</th>
                  <th className="text-right px-4 sm:px-6 py-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((i: InvoiceRow) => (
                  <tr key={i.id} className="border-b border-border/40 last:border-0">
                    <td className="px-4 sm:px-6 py-3">
                      <button
                        onClick={() => exportInvoicesPdf([i], email)}
                        className="inline-flex items-center gap-1.5 text-primary hover:underline font-mono text-xs"
                      >
                        <Download className="size-3.5" /> {i.invoice_number}
                      </button>
                    </td>
                    <td className="py-3">{i.plan_name}</td>
                    <td className="py-3 text-muted-foreground text-xs">
                      {longDate(i.period_start)} – {longDate(i.period_end)}
                    </td>
                    <td className="py-3 text-right font-medium">{usd(Number(i.total))}</td>
                    <td className="py-3 text-right">
                      {i.status === "paid" ? (
                        <span className="text-[10px] font-mono uppercase tracking-widest text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                          Paid
                        </span>
                      ) : (
                        <span className="text-[10px] font-mono uppercase tracking-widest text-amber-600 dark:text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/20">
                          Due
                        </span>
                      )}
                    </td>
                    <td className="px-4 sm:px-6 py-3 text-right whitespace-nowrap space-x-2">
                      {i.status !== "paid" && (
                        <button
                          disabled={payingInvoiceId === i.id}
                          onClick={async () => {
                            setPayingInvoiceId(i.id);
                            try {
                              await payInvoiceWithStripe(i.id, userId, Number(i.total));
                              await refresh();
                              toast.success(`Invoice ${i.invoice_number} settled successfully via Stripe!`);
                            } catch (err: any) {
                              toast.error(err?.message || "Failed to process payment with Stripe.");
                            } finally {
                              setPayingInvoiceId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 text-xs font-display font-semibold uppercase tracking-wider text-primary hover:text-primary/80 bg-primary/10 hover:bg-primary/20 px-2.5 py-1 rounded-md border border-primary/20 transition-all disabled:opacity-50"
                        >
                          {payingInvoiceId === i.id ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            <CreditCard className="size-3" />
                          )}
                          Pay Now
                        </button>
                      )}
                      <button
                        onClick={() =>
                          setDispute({
                            label: `${i.invoice_number} — ${i.plan_name}`,
                            amount: Number(i.total),
                            chargedOn: i.issued_on ?? i.period_start,
                            invoiceId: i.id,
                          })
                        }
                        className="text-xs text-muted-foreground hover:text-destructive"
                      >
                        Dispute
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* Marketplace purchases */}
      <SectionCard
        title="Marketplace purchases"
        description="Services you bought outside your monthly membership."
        icon={ShoppingBag}
        padded={purchases.length === 0}
      >
        {purchases.length === 0 ? (
          <EmptyState
            icon={ShoppingBag}
            title="No purchases yet"
            body="Anything you order from the Marketplace shows here with its receipt."
            compact
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground border-b border-border/60">
                  <th className="text-left px-4 sm:px-6 py-3.5">Service</th>
                  <th className="text-left py-3.5 whitespace-nowrap">Date</th>
                  <th className="text-right py-3.5 whitespace-nowrap">Amount</th>
                  <th className="text-center py-3.5 whitespace-nowrap">Status</th>
                  <th className="text-right px-4 sm:px-6 py-3.5 whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody>
                {purchases.map((p: PurchaseRow) => (
                  <tr key={p.id} className="border-b border-border/40 last:border-0 hover:bg-muted/20 transition">
                    <td className="px-4 sm:px-6 py-4 font-medium align-middle">{p.label}</td>
                    <td className="py-4 text-muted-foreground text-xs whitespace-nowrap align-middle">{longDate(p.created_at)}</td>
                    <td className="py-4 text-right font-medium font-mono whitespace-nowrap align-middle">{usd(p.amount)}</td>
                    <td className="py-4 text-center whitespace-nowrap align-middle">
                      {p.status === "pending_payment" ? (
                        <span className="inline-flex items-center text-[10px] font-mono uppercase tracking-wider text-amber-600 dark:text-amber-400 bg-amber-500/10 px-3 py-1 rounded-full border border-amber-500/20 font-medium">
                          Pending Payment
                        </span>
                      ) : p.status === "paid" || p.status === "Ordered" || p.status === "Delivered" ? (
                        <span className="inline-flex items-center text-[10px] font-mono uppercase tracking-wider text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-3 py-1 rounded-full border border-emerald-500/20 font-medium">
                          Paid
                        </span>
                      ) : (
                        <span className="inline-flex items-center text-[10px] font-mono uppercase tracking-wider text-muted-foreground bg-muted px-2.5 py-0.5 rounded-full border border-border font-medium">
                          {p.status}
                        </span>
                      )}
                    </td>
                    <td className="px-4 sm:px-6 py-4 text-right whitespace-nowrap align-middle">
                      <div className="inline-flex items-center justify-end gap-3">
                        {p.status === "pending_payment" && (
                          <button
                            onClick={() => handlePayPurchase(p.id)}
                            disabled={payingOrderId === p.id}
                            className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider shadow-sm transition-all disabled:opacity-50 cursor-pointer"
                          >
                            {payingOrderId === p.id ? (
                              <Loader2 className="size-3 animate-spin" />
                            ) : (
                              <CreditCard className="size-3" />
                            )}
                            Pay Now
                          </button>
                        )}
                        <button
                          onClick={() =>
                            exportInvoicesPdf(
                              [
                                {
                                  id: p.id,
                                  invoice_number: `BOS-SVC-${p.id.slice(0, 6).toUpperCase()}`,
                                  plan_name: p.label,
                                  period_start: p.created_at.slice(0, 10),
                                  period_end: p.created_at.slice(0, 10),
                                  subtotal: p.amount,
                                  discount: 0,
                                  total: p.amount,
                                  status: p.status,
                                  issued_on: p.created_at.slice(0, 10),
                                  paid_on: p.created_at.slice(0, 10),
                                } as InvoiceRow,
                              ],
                              email,
                            )
                          }
                          className="text-xs text-primary hover:underline font-medium cursor-pointer"
                        >
                          Invoice
                        </button>
                        <button
                          onClick={() =>
                            setDispute({
                              label: p.label,
                              amount: p.amount,
                              chargedOn: p.created_at.slice(0, 10),
                              orderId: p.id,
                            })
                          }
                          className="text-xs text-muted-foreground hover:text-destructive cursor-pointer transition-colors"
                        >
                          Dispute
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <DisputeList userId={userId} />

      {dispute && (
        <DisputeDialog userId={userId} target={dispute} onClose={() => setDispute(null)} />
      )}

      {scheduleOpen && (
        <ScheduleCallDialog
          userId={userId}
          subscriptionId={row.id}
          userEmail={email}
          onClose={() => setScheduleOpen(false)}
        />
      )}

      {upgradeTarget && (
        <UpgradeDialog
          userId={userId}
          targetPlan={upgradeTarget.plan}
          targetCycle={upgradeTarget.cycle}
          quote={upgradeTarget.quote}
          onClose={() => setUpgradeTarget(null)}
          onSuccess={() => {
            refresh();
          }}
        />
      )}

      {/* Cancel */}
      {!row.cancel_at_period_end && (
        <SectionCard title="Cancel your subscription" description="No phone call, no hoops.">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <p className="text-sm text-muted-foreground max-w-xl">
              Talk it through with Foreman first — it can often fix the reason you're leaving, and it may
              have an offer for you. Either way, you can cancel in the same window.
            </p>
            <button
              onClick={() => setFlow({ kind: "cancel" })}
              className="px-4 py-2.5 rounded-lg border border-border bg-background hover:border-destructive/40 text-xs font-display font-bold uppercase tracking-wider"
            >
              Cancel subscription
            </button>
          </div>
        </SectionCard>
      )}

      {flow && flowQuote && (
        <SubscriptionForemanChat
          intent={flow.kind === "cancel" ? "cancel" : "downgrade"}
          currentPlan={`${plan.name} at ${usd(effectivePeriodPrice(row))} per ${row.billing_cycle === "yearly" ? "year" : "month"}`}
          targetPlan={flow.kind === "downgrade" ? getPlan(flow.plan).name : null}
          quoteSummary={flowQuote.summary}
          confirmLabel={flow.kind === "cancel" ? "Cancel my plan" : "Confirm change"}
          onClose={() => setFlow(null)}
          onAcceptOffer={() => applySaveOffer(row, userId, SAVE_OFFER).then(refresh)}
          onConfirm={async (reason) => {
            if (flow.kind === "cancel") {
              await cancelAtPeriodEnd(row, userId, reason, { viaForeman: true });
              toast.success(`Your plan stays active until ${longDate(row.current_period_end)}.`);
            } else {
              await changePlan(row, userId, flow.plan, flow.cycle, { viaForeman: true });
              toast.success(`${getPlan(flow.plan).name} starts ${longDate(row.current_period_end)}.`);
            }
            await refresh();
          }}
        />
      )}

      {/* Stripe Checkout Dialog for pending Marketplace orders */}
      <StripeCheckoutDialog
        session={marketplaceCheckoutSession}
        open={!!marketplaceCheckoutSession}
        onOpenChange={(open) => {
          if (!open) {
            setMarketplaceCheckoutSession(null);
            refresh();
          }
        }}
        title="Complete Marketplace Purchase"
      />
    </div>
  );
}
