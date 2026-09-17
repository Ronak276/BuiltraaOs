import { useEffect, useMemo, useState } from "react";
import {
  Building2,
  CheckCircle2,
  CreditCard,
  Loader2,
  Plus,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Elements, CardElement, useStripe, useElements } from "@stripe/react-stripe-js";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { getStripe } from "@/lib/stripe";
import { loadPaymentMethods, type PaymentMethodRow } from "@/lib/billing-account";
import { getPlan, type BillingCycle, type PlanId } from "@/lib/subscription-plans";
import { type ProrationQuote, usd, longDate } from "@/lib/subscription-model";
import {
  createCardSetupIntent,
  saveStripePaymentMethod,
  upgradeSubscriptionWithPayment,
} from "@/lib/payments.functions";

export function UpgradeDialog(props: {
  userId: string;
  targetPlan: PlanId;
  targetCycle: BillingCycle;
  quote: ProrationQuote;
  onClose: () => void;
  onSuccess: (targetPlan: PlanId) => void;
}) {
  const stripePromise = useMemo(() => getStripe(), []);

  return (
    <Elements stripe={stripePromise}>
      <UpgradeDialogInner {...props} />
    </Elements>
  );
}

function UpgradeDialogInner({
  userId,
  targetPlan,
  targetCycle,
  quote,
  onClose,
  onSuccess,
}: {
  userId: string;
  targetPlan: PlanId;
  targetCycle: BillingCycle;
  quote: ProrationQuote;
  onClose: () => void;
  onSuccess: (targetPlan: PlanId) => void;
}) {
  const stripe = useStripe();
  const elements = useElements();

  const createSetupIntentFn = useServerFn(createCardSetupIntent);
  const saveMethodFn = useServerFn(saveStripePaymentMethod);

  const [loadingMethods, setLoadingMethods] = useState(true);
  const [methods, setMethods] = useState<PaymentMethodRow[]>([]);
  const [selectedMethodId, setSelectedMethodId] = useState<string>("new_card");
  const [paying, setPaying] = useState(false);

  // New card state
  const [newCardHolder, setNewCardHolder] = useState("");
  const [newCardSave, setNewCardSave] = useState(true);
  const [newCardError, setNewCardError] = useState<string | null>(null);
  const [newCardComplete, setNewCardComplete] = useState(false);

  const plan = getPlan(targetPlan);

  useEffect(() => {
    async function fetchMethods() {
      try {
        const rows = await loadPaymentMethods(userId);
        setMethods(rows);
        const def = rows.find((r) => r.is_default) || rows[0];
        if (def) {
          setSelectedMethodId(def.id);
        } else {
          setSelectedMethodId("new_card");
        }
      } catch (err) {
        console.error("Failed to load payment methods:", err);
      } finally {
        setLoadingMethods(false);
      }
    }
    fetchMethods();
  }, [userId]);

  async function handleConfirm() {
    setPaying(true);
    setNewCardError(null);

    try {
      let finalPaymentMethodId: string | undefined = selectedMethodId;

      // -------------------------------------------------------------
      // Case A: User chose "Pay with a new card"
      // -------------------------------------------------------------
      if (selectedMethodId === "new_card") {
        if (!stripe || !elements) {
          throw new Error("Stripe is still loading. Please wait a moment.");
        }

        const cardElement = elements.getElement(CardElement);
        if (!cardElement) {
          throw new Error("Card element not found.");
        }

        if (!newCardHolder.trim()) {
          throw new Error("Please enter the cardholder name.");
        }

        if (!newCardComplete) {
          throw new Error("Please enter complete card details.");
        }

        // 1. Create setup intent on server
        const { data: sessionData } = await supabase.auth.getSession();
        const userEmail = sessionData?.session?.user?.email;

        const setupRes = await createSetupIntentFn({
          data: {
            userId,
            userEmail: userEmail || undefined,
            userFullName: newCardHolder.trim(),
          },
        });

        if (setupRes.error || !setupRes.clientSecret || !setupRes.customerId) {
          throw new Error(setupRes.error || "Could not initialize card authorization");
        }

        // 2. Confirm card setup with Stripe
        const confirmRes = await stripe.confirmCardSetup(setupRes.clientSecret, {
          payment_method: {
            card: cardElement,
            billing_details: {
              name: newCardHolder.trim(),
            },
          },
        });

        if (confirmRes.error) {
          const errMsg = confirmRes.error.message || "Card authorization failed";
          setNewCardError(errMsg);
          throw new Error(errMsg);
        }

        const newPmToken =
          typeof confirmRes.setupIntent.payment_method === "string"
            ? confirmRes.setupIntent.payment_method
            : (confirmRes.setupIntent.payment_method as any)?.id;

        if (!newPmToken) {
          throw new Error("No payment token received from Stripe.");
        }

        // 3. Save to database
        const saveRes = await saveMethodFn({
          data: {
            userId,
            paymentMethodId: newPmToken,
            customerId: setupRes.customerId,
            holderName: newCardHolder.trim(),
            makeDefault: newCardSave,
          },
        });

        if (!saveRes.ok || !saveRes.paymentMethod) {
          throw new Error(saveRes.error || "Failed to save new card record.");
        }

        finalPaymentMethodId = saveRes.paymentMethod.id;
      }

      // -------------------------------------------------------------
      // Case B: Charge the payment method & upgrade plan
      // -------------------------------------------------------------
      const res = await upgradeSubscriptionWithPayment({
        data: {
          userId,
          targetPlan,
          targetCycle,
          amountDueToday: quote.amountDueToday,
          paymentMethodId: finalPaymentMethodId,
        },
      });

      if (!res.ok) {
        throw new Error(res.error || "Payment failed. Your plan was not changed.");
      }

      toast.success(`Successfully upgraded to ${plan.name}! Payment of ${usd(quote.amountDueToday)} processed.`);
      onSuccess(targetPlan);
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Failed to process upgrade payment.");
    } finally {
      setPaying(false);
    }
  }

  const isNewCard = selectedMethodId === "new_card";
  const selectedSavedMethod = methods.find((m) => m.id === selectedMethodId);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-foreground/40 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-lg bg-background border border-border rounded-2xl shadow-2xl max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
              <Sparkles className="size-5" />
            </div>
            <div>
              <h3 className="font-display font-bold text-base">Upgrade to {plan.name}</h3>
              <p className="text-xs text-muted-foreground">Prorated membership settlement</p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={paying}
            aria-label="Close"
            className="text-muted-foreground hover:text-foreground p-1 rounded-lg hover:bg-muted/50 transition disabled:opacity-50"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Proration Quote Summary */}
          <div className="p-4 rounded-xl bg-muted/20 border border-border space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-mono uppercase tracking-widest text-muted-foreground">
                Amount due today
              </span>
              <span className="text-2xl font-display font-bold text-foreground">
                {usd(quote.amountDueToday)}
              </span>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">{quote.summary}</p>
            <div className="pt-2 border-t border-border/50 flex items-center justify-between text-xs text-muted-foreground">
              <span>Next renewal on {longDate(quote.effectiveOn)}</span>
              <span className="font-semibold text-foreground">
                {usd(quote.nextRenewalAmount)} / {targetCycle === "yearly" ? "year" : "month"}
              </span>
            </div>
          </div>

          {/* Payment Method Selector */}
          <div>
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground block mb-2">
              Select Payment Method
            </label>

            {loadingMethods ? (
              <div className="p-4 flex items-center justify-center gap-2 text-xs text-muted-foreground border border-border rounded-xl">
                <Loader2 className="size-3.5 animate-spin" /> Loading payment methods…
              </div>
            ) : (
              <div className="space-y-2">
                {/* 1. Saved Cards and Banks */}
                {methods.map((m) => {
                  const isSelected = m.id === selectedMethodId;
                  const isBank = m.kind === "bank";
                  return (
                    <div
                      key={m.id}
                      onClick={() => !paying && setSelectedMethodId(m.id)}
                      className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 cursor-pointer transition ${
                        isSelected
                          ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                          : "border-border hover:border-primary/40 bg-background"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`size-8 rounded-lg flex items-center justify-center shrink-0 ${
                            isBank ? "bg-purple-500/10 text-purple-600" : "bg-blue-500/10 text-blue-600"
                          }`}
                        >
                          {isBank ? <Building2 className="size-4" /> : <CreditCard className="size-4" />}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold flex items-center gap-2">
                            <span>
                              {isBank
                                ? `${m.bank_name || "Bank Account"} •••• ${m.last4}`
                                : `${(m.brand || "Card").toUpperCase()} •••• ${m.last4}`}
                            </span>
                            {m.is_default && (
                              <span className="text-[9px] font-mono uppercase tracking-widest px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                                Default
                              </span>
                            )}
                            <span className="text-[9px] font-mono uppercase tracking-widest px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-600 border border-blue-500/20">
                              {isBank ? "ACH" : (m.account_type || "Card").toUpperCase()}
                            </span>
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                            {m.holder_name}
                            {!isBank && m.exp_month && m.exp_year
                              ? ` · Exp ${m.exp_month}/${String(m.exp_year).slice(-2)}`
                              : ""}
                          </p>
                        </div>
                      </div>

                      <div
                        className={`size-4 rounded-full border flex items-center justify-center shrink-0 ${
                          isSelected
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-muted-foreground/40"
                        }`}
                      >
                        {isSelected && <div className="size-1.5 rounded-full bg-background" />}
                      </div>
                    </div>
                  );
                })}

                {/* 2. "+ Pay with a new card" option */}
                <div
                  onClick={() => !paying && setSelectedMethodId("new_card")}
                  className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 cursor-pointer transition ${
                    isNewCard
                      ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                      : "border-border hover:border-primary/40 bg-background"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="size-8 rounded-lg flex items-center justify-center shrink-0 bg-primary/10 text-primary">
                      <Plus className="size-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-foreground">
                        Pay with a new card
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Enter card details and pay directly via Stripe
                      </p>
                    </div>
                  </div>

                  <div
                    className={`size-4 rounded-full border flex items-center justify-center shrink-0 ${
                      isNewCard
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-muted-foreground/40"
                    }`}
                  >
                    {isNewCard && <div className="size-1.5 rounded-full bg-background" />}
                  </div>
                </div>
              </div>
            )}

            {/* Expanded New Card Form */}
            {isNewCard && (
              <div className="mt-3 p-4 rounded-xl border border-primary/20 bg-muted/20 space-y-3.5 animate-in fade-in duration-150">
                <div>
                  <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground block mb-1">
                    Cardholder Name <span className="text-destructive">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    disabled={paying}
                    value={newCardHolder}
                    onChange={(e) => setNewCardHolder(e.target.value)}
                    placeholder="Full name as printed on card"
                    className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground block mb-1">
                    Card Details <span className="text-destructive">*</span>
                  </label>
                  <div className="p-3 rounded-lg border border-border bg-background">
                    <CardElement
                      options={{
                        style: {
                          base: {
                            fontSize: "14px",
                            color: "#1e293b",
                            fontFamily: "inherit",
                            "::placeholder": { color: "#94a3b8" },
                          },
                          invalid: { color: "#ef4444" },
                        },
                      }}
                      onChange={(e) => {
                        setNewCardComplete(e.complete);
                        setNewCardError(e.error ? e.error.message : null);
                      }}
                    />
                  </div>
                  {newCardError && <p className="text-xs text-destructive mt-1">{newCardError}</p>}
                </div>

                <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={newCardSave}
                    disabled={paying}
                    onChange={(e) => setNewCardSave(e.target.checked)}
                    className="rounded border-border text-primary focus:ring-primary/30"
                  />
                  Save this card for future renewals and membership billing
                </label>
              </div>
            )}
          </div>

          {/* Security Notice */}
          <div className="p-3 rounded-xl bg-muted/30 border border-border flex items-center gap-2.5 text-xs text-muted-foreground">
            <ShieldCheck className="size-4 text-emerald-500 shrink-0" />
            <p>
              Secured by Stripe. Your payment method will be charged in real-time before activating{" "}
              {plan.name}.
            </p>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={paying}
              className="px-4 py-2.5 rounded-xl border border-border text-xs font-display font-bold uppercase tracking-wider hover:bg-muted/50 transition disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={paying}
              onClick={handleConfirm}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-display font-bold text-xs uppercase tracking-wider hover:bg-primary/90 transition disabled:opacity-50 cursor-pointer"
            >
              {paying ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" /> Processing Payment…
                </>
              ) : (
                <>
                  {isNewCard || !selectedSavedMethod || selectedSavedMethod.kind === "card" ? (
                    <CreditCard className="size-3.5" />
                  ) : (
                    <Building2 className="size-3.5" />
                  )}
                  Confirm & Pay {usd(quote.amountDueToday)}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
