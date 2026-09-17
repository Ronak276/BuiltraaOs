import { useState, useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  CreditCard,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  X,
  Lock,
  AlertCircle,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { Elements, CardElement, useStripe, useElements } from "@stripe/react-stripe-js";
import { confirm } from "@/components/confirm-dialog";
import { EmptyState, SectionCard } from "@/components/settings/shared";
import { supabase } from "@/integrations/supabase/client";
import {
  type PaymentMethodRow,
  loadPaymentMethods,
  makeDefaultPaymentMethod,
  removePaymentMethod,
  setAutopay,
  addPaymentMethod,
} from "@/lib/billing-account";
import { getStripe } from "@/lib/stripe";
import {
  createCardSetupIntent,
  saveStripePaymentMethod,
  detachStripePaymentMethod,
  createBankSetupIntent,
  saveStripeBankAccount,
} from "@/lib/payments.functions";

const inputClass =
  "w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30";
const labelClass = "text-[10px] font-mono uppercase tracking-widest text-muted-foreground";

export function PaymentMethods({
  userId,
  subscriptionId,
  autopay,
  billingAddress,
}: {
  userId: string;
  subscriptionId: string;
  autopay: boolean;
  billingAddress: string | null;
}) {
  const qc = useQueryClient();
  const [adding, setAdding] = useState<null | "card" | "bank">(null);
  const [isAutopay, setIsAutopay] = useState(autopay);
  const detachFn = useServerFn(detachStripePaymentMethod);

  useEffect(() => {
    setIsAutopay(autopay);
  }, [autopay]);

  const methods = useQuery({
    queryKey: ["payment-methods", userId],
    queryFn: () => loadPaymentMethods(userId),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["payment-methods", userId] });
    qc.invalidateQueries({ queryKey: ["subscription"] });
  };

  const rows = methods.data ?? [];

  return (
    <SectionCard
      title="Payment details"
      description="The default method is used for your monthly membership and anything you buy in the Marketplace."
      icon={CreditCard}
      actions={
        <div className="flex items-center gap-2">
          <button
            onClick={() => setAdding("card")}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-background hover:border-primary/40 text-xs font-display font-bold uppercase tracking-wider transition-colors shadow-sm"
          >
            <Plus className="size-3.5 text-primary" /> Card
          </button>
          <button
            onClick={() => setAdding("bank")}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-background hover:border-primary/40 text-xs font-display font-bold uppercase tracking-wider transition-colors shadow-sm"
          >
            <Plus className="size-3.5 text-primary" /> Bank account
          </button>
        </div>
      }
    >
      {billingAddress && (
        <div className="mb-4">
          <div className={labelClass}>Billing address</div>
          <p className="text-sm mt-1 whitespace-pre-line">{billingAddress}</p>
        </div>
      )}

      {methods.isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-6">
          <Loader2 className="size-4 animate-spin" /> Loading payment methods…
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={CreditCard}
          title="No payment method on file"
          body="Add a card or bank account so your membership and Marketplace orders keep running without interruption."
          compact
        />
      ) : (
        <div className="overflow-x-auto -mx-4 sm:mx-0">
          <table className="w-full text-sm min-w-[520px]">
            <thead>
              <tr className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground border-b border-border/60">
                <th className="text-left py-2 px-4 sm:px-0">Payment method</th>
                <th className="text-left py-2">Name</th>
                <th className="text-left py-2">Expires</th>
                <th className="text-right py-2 px-4 sm:px-0">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m: PaymentMethodRow) => (
                <tr key={m.id} className="border-b border-border/40 last:border-0 hover:bg-muted/10 transition-colors">
                  <td className="py-3 px-4 sm:px-0">
                    <span className="inline-flex items-center gap-2">
                      {m.kind === "bank" ? (
                        <Building2 className="size-4 text-muted-foreground" />
                      ) : (
                        <CreditCard className="size-4 text-muted-foreground" />
                      )}
                      <span className="font-medium">
                        {m.kind === "bank"
                          ? `${m.bank_name || "Bank"} ${m.account_type ? `(${m.account_type})` : ""} ····${m.last4}`
                          : `${m.brand || "Card"} ····${m.last4}`}
                      </span>
                      {m.kind === "card" && m.account_type && (
                        <span className="text-[9px] font-mono uppercase tracking-wider text-blue-600 dark:text-blue-400 bg-blue-500/10 border border-blue-500/20 px-1.5 py-0.5 rounded font-semibold">
                          {m.account_type}
                        </span>
                      )}
                      {m.is_default && (
                        <span className="text-[10px] font-mono uppercase tracking-widest text-primary bg-primary/10 border border-primary/20 px-2 py-0.5 rounded-full font-bold">
                          Default
                        </span>
                      )}
                      {m.provider_ref?.startsWith("pm_") && (
                        <span className="text-[9px] font-mono uppercase tracking-wider text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.5 rounded font-semibold">
                          Stripe Live
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="py-3 text-muted-foreground">{m.holder_name}</td>
                  <td className="py-3 text-muted-foreground">
                    {m.exp_month && m.exp_year
                      ? `${String(m.exp_month).padStart(2, "0")}/${m.exp_year}`
                      : "—"}
                  </td>
                  <td className="py-3 px-4 sm:px-0 text-right whitespace-nowrap">
                    {!m.is_default && (
                      <button
                        onClick={async () => {
                          try {
                            await makeDefaultPaymentMethod(userId, m.id);
                            refresh();
                            toast.success("Default payment method updated.");
                          } catch (e) {
                            toast.error(e instanceof Error ? e.message : "Could not update default");
                          }
                        }}
                        className="text-xs text-primary hover:underline mr-3 font-medium"
                      >
                        Make default
                      </button>
                    )}
                    <button
                      onClick={async () => {
                        const ok = await confirm({
                          title: "Remove this payment method?",
                          description:
                            m.provider_ref?.startsWith("pm_")
                              ? "This card will be detached from your Stripe customer account and removed from BuildOS."
                              : "You can add it again at any time.",
                          confirmLabel: "Remove",
                          destructive: true,
                        });
                        if (!ok) return;

                        try {
                          if (m.provider_ref?.startsWith("pm_")) {
                            await detachFn({
                              data: { userId, dbId: m.id, paymentMethodId: m.provider_ref },
                            });
                          } else {
                            await removePaymentMethod(m.id);
                          }
                          refresh();
                          toast.success("Payment method removed.");
                        } catch (e) {
                          toast.error(e instanceof Error ? e.message : "Failed to remove payment method");
                        }
                      }}
                      aria-label="Remove payment method"
                      className="text-muted-foreground hover:text-destructive p-1 rounded transition-colors"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-5 flex items-start justify-between gap-4 flex-wrap p-3 rounded-xl border border-border bg-muted/20">
        <div className="flex items-start gap-3 min-w-0">
          <ShieldCheck className="size-4 text-primary shrink-0 mt-0.5" />
          <p className="text-xs text-muted-foreground max-w-xl leading-relaxed">
            Automatic payments keep your account and your team running smoothly. Cards entered are authenticated directly through Stripe's secure infrastructure — BuildOS never sees or stores full card numbers or CVCs.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs font-display font-bold uppercase tracking-wider shrink-0 cursor-pointer">
          <input
            type="checkbox"
            checked={isAutopay}
            onChange={async (e) => {
              const next = e.target.checked;
              setIsAutopay(next);
              try {
                await setAutopay(subscriptionId, next);
                refresh();
                toast.success(next ? "Automatic payments turned ON." : "Automatic payments turned OFF.");
              } catch (err) {
                setIsAutopay(!next);
                toast.error(err instanceof Error ? err.message : "Could not update automatic payments.");
              }
            }}
            className="size-4 accent-primary rounded cursor-pointer"
          />
          Automatic payments
        </label>
      </div>

      {adding === "card" && (
        <StripeCardModal
          userId={userId}
          isFirst={rows.length === 0}
          onClose={() => setAdding(null)}
          onSaved={() => {
            setAdding(null);
            refresh();
          }}
        />
      )}

      {adding === "bank" && (
        <AddBankDialog
          userId={userId}
          isFirst={rows.length === 0}
          onClose={() => setAdding(null)}
          onSaved={() => {
            setAdding(null);
            refresh();
          }}
        />
      )}
    </SectionCard>
  );
}

// -----------------------------------------------------------------------------
// Real Stripe Card Element Modal (Zero-delay render with Elements wrapper)
// -----------------------------------------------------------------------------
function StripeCardModal({
  userId,
  isFirst,
  onClose,
  onSaved,
}: {
  userId: string;
  isFirst: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const stripePromise = useMemo(() => getStripe(), []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-foreground/50 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="w-full max-w-lg bg-background border border-border rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-card/60">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-primary/10 text-primary">
              <CreditCard className="size-4" />
            </div>
            <div>
              <h3 className="font-display font-bold text-base leading-tight">Add Payment Card</h3>
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground mt-0.5">
                <Lock className="size-3 text-emerald-500" />
                <span>256-bit Stripe Secure Encryption</span>
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Content with Elements rendered immediately */}
        <div className="p-6">
          <Elements stripe={stripePromise}>
            <StripeCardForm
              userId={userId}
              isFirst={isFirst}
              onClose={onClose}
              onSaved={onSaved}
            />
          </Elements>
        </div>
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Real Stripe Card Inner Form (using Elements & CardElement)
// -----------------------------------------------------------------------------
function StripeCardForm({
  userId,
  isFirst,
  onClose,
  onSaved,
}: {
  userId: string;
  isFirst: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const stripe = useStripe();
  const elements = useElements();

  const createSetupIntentFn = useServerFn(createCardSetupIntent);
  const saveMethodFn = useServerFn(saveStripePaymentMethod);

  const [holderName, setHolderName] = useState("");
  const [address, setAddress] = useState("");
  const [makeDefault, setMakeDefault] = useState(isFirst);
  const [cardComplete, setCardComplete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cardError, setCardError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!stripe || !elements) {
      toast.error("Stripe is initializing. Please wait a moment.");
      return;
    }

    const cardElement = elements.getElement(CardElement);
    if (!cardElement) {
      toast.error("Card input element not found.");
      return;
    }

    if (!holderName.trim()) {
      toast.error("Please enter the cardholder name.");
      return;
    }

    setSaving(true);
    setCardError(null);

    try {
      // 1. Get user session & create setupIntent on the server via TanStack Start
      const { data: sessionData } = await supabase.auth.getSession();
      const userEmail = sessionData?.session?.user?.email;
      const userFullName = sessionData?.session?.user?.user_metadata?.full_name;

      const setupRes = await createSetupIntentFn({
        data: {
          userId,
          userEmail: userEmail || undefined,
          userFullName: userFullName || undefined,
        },
      });

      if (setupRes.error || !setupRes.clientSecret || !setupRes.customerId) {
        throw new Error(setupRes.error || "Could not start Stripe setup session");
      }

      // 2. Confirm the setup intent directly with Stripe
      const result = await stripe.confirmCardSetup(setupRes.clientSecret, {
        payment_method: {
          card: cardElement,
          billing_details: {
            name: holderName.trim(),
            address: address.trim() ? { line1: address.trim() } : undefined,
          },
        },
      });

      if (result.error) {
        const errMsg = result.error.message || "Card confirmation failed";
        setCardError(errMsg);
        toast.error(errMsg);
        setSaving(false);
        return;
      }

      const paymentMethodId =
        typeof result.setupIntent.payment_method === "string"
          ? result.setupIntent.payment_method
          : (result.setupIntent.payment_method as any)?.id;

      if (!paymentMethodId) {
        throw new Error("No payment method token returned by Stripe.");
      }

      // 3. Persist to Supabase and attach to Stripe customer
      const saveRes = await saveMethodFn({
        data: {
          userId,
          paymentMethodId,
          customerId: setupRes.customerId,
          holderName: holderName.trim(),
          billingAddress: address.trim() || undefined,
          makeDefault,
        },
      });

      if (!saveRes.ok) {
        throw new Error(saveRes.error || "Failed to save payment method record");
      }

      toast.success("Card authorized and live-saved to your Stripe Dashboard!");
      onSaved();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not complete card registration";
      setCardError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* Test Sandbox Banner */}
      <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-700 dark:text-blue-300 text-xs leading-relaxed space-y-1">
        <div className="flex items-center gap-1.5 font-bold font-display uppercase tracking-wider text-[10px]">
          <Sparkles className="size-3.5 text-blue-500 shrink-0" />
          <span>Stripe Live Sandbox Active</span>
        </div>
        <p>
          Enter test card <code className="px-1.5 py-0.5 rounded bg-blue-500/20 font-mono font-bold text-[11px]">4242 4242 4242 4242</code> with any future MM/YY and any 3-digit CVC. It will immediately appear under your Stripe Customers dashboard!
        </p>
      </div>

      {/* Cardholder Name */}
      <div>
        <label className={labelClass}>Cardholder name *</label>
        <input
          required
          className={`${inputClass} mt-1`}
          placeholder="e.g. Rahul Sharma or Jane Doe"
          value={holderName}
          onChange={(e) => setHolderName(e.target.value)}
        />
      </div>

      {/* Stripe Official CardElement */}
      <div>
        <label className={labelClass}>Card information *</label>
        <div className="mt-1 p-3 rounded-lg border border-border bg-background focus-within:ring-2 focus-within:ring-primary/30 transition-all">
          <CardElement
            options={{
              style: {
                base: {
                  fontSize: "14px",
                  color: "#0f172a",
                  fontFamily: '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif',
                  "::placeholder": {
                    color: "#94a3b8",
                  },
                },
                invalid: {
                  color: "#ef4444",
                  iconColor: "#ef4444",
                },
              },
            }}
            onChange={(e) => {
              setCardComplete(e.complete);
              if (e.error) setCardError(e.error.message);
              else setCardError(null);
            }}
          />
        </div>
      </div>

      {/* Optional Billing Address */}
      <div>
        <label className={labelClass}>Billing address (optional)</label>
        <textarea
          className={`${inputClass} mt-1 min-h-[60px] resize-none`}
          placeholder="123 Builder St, Suite 400, Austin, TX"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
        />
      </div>

      {/* Make Default Checkbox */}
      <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
        <input
          type="checkbox"
          checked={makeDefault}
          onChange={(e) => setMakeDefault(e.target.checked)}
          className="size-4 accent-primary rounded"
        />
        <span className="font-medium text-foreground">Make this my default payment method</span>
      </label>

      {/* Error Message */}
      {cardError && (
        <div className="flex items-center gap-2 p-2.5 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs">
          <AlertCircle className="size-4 shrink-0" />
          <span>{cardError}</span>
        </div>
      )}

      {/* Footer Buttons */}
      <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          className="px-4 py-2 rounded-lg border border-border text-xs font-display font-bold uppercase tracking-wider hover:bg-muted/40 transition-colors disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={!stripe || !cardComplete || !holderName.trim() || saving}
          className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-display font-bold uppercase tracking-wider hover:opacity-95 transition-opacity disabled:opacity-50 shadow-sm"
        >
          {saving ? (
            <>
              <Loader2 className="size-3.5 animate-spin" /> Authorizing with Stripe…
            </>
          ) : (
            <>
              <Lock className="size-3.5" /> Authorize & Save Card
            </>
          )}
        </button>
      </div>
    </form>
  );
}

// -----------------------------------------------------------------------------
// Bank Account Dialog (Stripe Financial Connections + Manual Fallback)
// -----------------------------------------------------------------------------
function AddBankDialog({
  userId,
  isFirst,
  onClose,
  onSaved,
}: {
  userId: string;
  isFirst: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [tab, setTab] = useState<"instant" | "manual">("instant");

  // Instant Stripe Bank Auth state
  const [instantHolder, setInstantHolder] = useState("");
  const [instantAddress, setInstantAddress] = useState("");
  const [instantDefault, setInstantDefault] = useState(isFirst);
  const [instantConnecting, setInstantConnecting] = useState(false);
  const [instantError, setInstantError] = useState<string | null>(null);

  // Manual fallback state
  const [manualHolder, setManualHolder] = useState("");
  const [manualLast4, setManualLast4] = useState("");
  const [manualBankName, setManualBankName] = useState("");
  const [manualAccountType, setManualAccountType] = useState("checking");
  const [manualAddress, setManualAddress] = useState("");
  const [manualDefault, setManualDefault] = useState(isFirst);
  const [manualSaving, setManualSaving] = useState(false);

  const createBankSetupIntentFn = useServerFn(createBankSetupIntent);
  const saveBankAccountFn = useServerFn(saveStripeBankAccount);

  // Instant Connect Handler using Stripe Financial Connections
  async function handleInstantConnect(e: React.FormEvent) {
    e.preventDefault();
    if (!instantHolder.trim()) {
      toast.error("Please enter the account holder name.");
      return;
    }

    setInstantConnecting(true);
    setInstantError(null);

    try {
      const stripe = await getStripe();
      if (!stripe) throw new Error("Stripe engine is not initialized");

      // 1. Get current user session
      const { data: sessionData } = await supabase.auth.getSession();
      const userEmail = sessionData?.session?.user?.email;
      const userFullName = sessionData?.session?.user?.user_metadata?.full_name;

      // 2. Create SetupIntent with Financial Connections on server
      const setupRes = await createBankSetupIntentFn({
        data: {
          userId,
          userEmail: userEmail || undefined,
          userFullName: userFullName || undefined,
        },
      });

      if (setupRes.error || !setupRes.clientSecret || !setupRes.customerId) {
        throw new Error(setupRes.error || "Could not start bank setup session");
      }

      // 3. Open official Stripe Financial Connections dialog
      const collectRes = await stripe.collectBankAccountForSetup({
        clientSecret: setupRes.clientSecret,
        params: {
          payment_method_type: "us_bank_account",
          payment_method_data: {
            billing_details: {
              name: instantHolder.trim(),
              email: userEmail || undefined,
            },
          },
        },
      });

      if (collectRes.error) {
        throw new Error(collectRes.error.message || "Bank connection cancelled or failed");
      }

      let pmId: string | undefined;

      // 4. Confirm SetupIntent if needed
      if (collectRes.setupIntent?.status === "requires_confirmation") {
        const confirmRes = await stripe.confirmUsBankAccountSetup(setupRes.clientSecret);
        if (confirmRes.error) {
          throw new Error(confirmRes.error.message || "Failed to confirm bank account");
        }
        pmId =
          typeof confirmRes.setupIntent?.payment_method === "string"
            ? confirmRes.setupIntent.payment_method
            : (confirmRes.setupIntent?.payment_method as any)?.id;
      } else if (collectRes.setupIntent?.status === "succeeded") {
        pmId =
          typeof collectRes.setupIntent.payment_method === "string"
            ? collectRes.setupIntent.payment_method
            : (collectRes.setupIntent.payment_method as any)?.id;
      }

      if (!pmId) {
        throw new Error("No payment method generated from bank authorization");
      }

      // 5. Persist to Supabase and attach to Stripe customer
      const saveRes = await saveBankAccountFn({
        data: {
          userId,
          paymentMethodId: pmId,
          customerId: setupRes.customerId,
          holderName: instantHolder.trim(),
          billingAddress: instantAddress.trim() || undefined,
          makeDefault: instantDefault,
        },
      });

      if (!saveRes.ok) {
        throw new Error(saveRes.error || "Failed to save bank record");
      }

      toast.success("Bank account successfully linked and verified with Stripe!");
      onSaved();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Bank connection failed";
      setInstantError(msg);
      toast.error(msg);
    } finally {
      setInstantConnecting(false);
    }
  }

  // Manual fallback save handler
  async function handleManualSave() {
    setManualSaving(true);
    try {
      await addPaymentMethod(userId, {
        kind: "bank",
        holder_name: manualHolder.trim(),
        last4: manualLast4.trim(),
        bank_name: manualBankName.trim(),
        account_type: manualAccountType,
        billing_address: manualAddress.trim() || null,
        makeDefault: manualDefault,
      });
      toast.success("Bank details saved.");
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save bank details.");
    } finally {
      setManualSaving(false);
    }
  }

  const manualValid =
    manualHolder.trim().length > 1 &&
    /^\d{4}$/.test(manualLast4) &&
    manualBankName.trim().length > 1;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-foreground/50 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="w-full max-w-lg bg-background border border-border rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-card/60">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-primary/10 text-primary">
              <Building2 className="size-4" />
            </div>
            <div>
              <h3 className="font-display font-bold text-base leading-tight">Link Bank Account</h3>
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground mt-0.5">
                <Lock className="size-3 text-emerald-500" />
                <span>Stripe Financial Connections • Bank-Grade Security</span>
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Tab Toggle */}
        <div className="px-6 pt-4">
          <div className="grid grid-cols-2 p-1 bg-muted/40 rounded-xl border border-border/80 text-xs font-display font-bold uppercase tracking-wider">
            <button
              type="button"
              onClick={() => setTab("instant")}
              className={`py-2 rounded-lg transition-all ${
                tab === "instant"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Instant Bank Login
            </button>
            <button
              type="button"
              onClick={() => setTab("manual")}
              className={`py-2 rounded-lg transition-all ${
                tab === "manual"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Manual Account Entry
            </button>
          </div>
        </div>

        {tab === "instant" ? (
          <form onSubmit={handleInstantConnect} className="p-6 space-y-4">
            {/* Instant Mode Info Banner */}
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-800 dark:text-emerald-300 text-xs leading-relaxed space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold font-display uppercase tracking-wider text-[10px]">
                <Sparkles className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Stripe Financial Connections Active</span>
              </div>
              <p>
                Securely log in to Chase, Bank of America, Wells Fargo, Citi, or test institutions in seconds. Your account is instantly verified and attached directly to your Stripe Customer dashboard.
              </p>
            </div>

            <div>
              <label className={labelClass}>Account holder name *</label>
              <input
                required
                className={`${inputClass} mt-1`}
                placeholder="e.g. Acme Construction LLC or John Doe"
                value={instantHolder}
                onChange={(e) => setInstantHolder(e.target.value)}
              />
            </div>

            <div>
              <label className={labelClass}>Billing address (optional)</label>
              <textarea
                className={`${inputClass} mt-1 min-h-[60px] resize-none`}
                value={instantAddress}
                onChange={(e) => setInstantAddress(e.target.value)}
                placeholder="123 Rose Hill Trail, Sanford, FL 32773"
              />
            </div>

            <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
              <input
                type="checkbox"
                checked={instantDefault}
                onChange={(e) => setInstantDefault(e.target.checked)}
                className="size-4 accent-primary rounded"
              />
              <span className="font-medium text-foreground">Set as default payment method</span>
            </label>

            {instantError && (
              <div className="flex items-center gap-2 p-2.5 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs">
                <AlertCircle className="size-4 shrink-0" />
                <span>{instantError}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
              <button
                type="button"
                onClick={onClose}
                disabled={instantConnecting}
                className="px-4 py-2 rounded-lg border border-border text-xs font-display font-bold uppercase tracking-wider hover:bg-muted/40 transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!instantHolder.trim() || instantConnecting}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-display font-bold uppercase tracking-wider hover:opacity-95 transition-opacity disabled:opacity-50 shadow-sm"
              >
                {instantConnecting ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" /> Connecting to Bank…
                  </>
                ) : (
                  <>
                    <Building2 className="size-3.5" /> Connect with Stripe Bank Login
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
          <div className="p-6 space-y-4">
            <p className="text-xs text-muted-foreground leading-relaxed p-3 rounded-xl bg-muted/30 border border-border">
              For security, BuildOS stores only the bank name, account type, and last four digits for manual accounting records.
            </p>

            <div>
              <div className={labelClass}>Name on the account</div>
              <input
                className={`${inputClass} mt-1`}
                placeholder="e.g. Acme Construction LLC"
                value={manualHolder}
                onChange={(e) => setManualHolder(e.target.value)}
              />
            </div>

            <div>
              <div className={labelClass}>Bank name</div>
              <input
                className={`${inputClass} mt-1`}
                placeholder="e.g. JPMorgan Chase, Bank of America, HDFC"
                value={manualBankName}
                onChange={(e) => setManualBankName(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className={labelClass}>Account type</div>
                <select
                  className={`${inputClass} mt-1`}
                  value={manualAccountType}
                  onChange={(e) => setManualAccountType(e.target.value)}
                >
                  <option value="checking">Checking</option>
                  <option value="savings">Savings</option>
                </select>
              </div>
              <div>
                <div className={labelClass}>Last four digits</div>
                <input
                  className={`${inputClass} mt-1`}
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="4821"
                  value={manualLast4}
                  onChange={(e) => setManualLast4(e.target.value.replace(/\D/g, ""))}
                />
              </div>
            </div>

            <div>
              <div className={labelClass}>Billing address (optional)</div>
              <textarea
                className={`${inputClass} mt-1 min-h-[60px] resize-none`}
                value={manualAddress}
                onChange={(e) => setManualAddress(e.target.value)}
                placeholder="123 Rose Hill Trail, Sanford, FL 32773"
              />
            </div>

            <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
              <input
                type="checkbox"
                checked={manualDefault}
                onChange={(e) => setManualDefault(e.target.checked)}
                className="size-4 accent-primary rounded"
              />
              <span className="font-medium text-foreground">Use this as my default payment method</span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-border text-xs font-display font-bold uppercase tracking-wider hover:bg-muted/40 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!manualValid || manualSaving}
                onClick={handleManualSave}
                className="px-5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-display font-bold uppercase tracking-wider hover:opacity-95 transition-opacity disabled:opacity-50"
              >
                {manualSaving ? "Saving…" : "Save Bank Account"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

