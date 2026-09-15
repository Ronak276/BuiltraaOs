import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CreditCard, Loader2, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { confirm } from "@/components/confirm-dialog";
import { EmptyState, SectionCard } from "@/components/settings/shared";
import {
  type PaymentMethodRow,
  addPaymentMethod,
  loadPaymentMethods,
  makeDefaultPaymentMethod,
  removePaymentMethod,
  setAutopay,
} from "@/lib/billing-account";

const input =
  "w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30";
const label = "text-[10px] font-mono uppercase tracking-widest text-muted-foreground";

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
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-background hover:border-primary/40 text-xs font-display font-bold uppercase tracking-wider"
          >
            <Plus className="size-3.5" /> Card
          </button>
          <button
            onClick={() => setAdding("bank")}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-background hover:border-primary/40 text-xs font-display font-bold uppercase tracking-wider"
          >
            <Plus className="size-3.5" /> Bank account
          </button>
        </div>
      }
    >
      {billingAddress && (
        <div className="mb-4">
          <div className={label}>Billing address</div>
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
                <tr key={m.id} className="border-b border-border/40 last:border-0">
                  <td className="py-3 px-4 sm:px-0">
                    <span className="inline-flex items-center gap-2">
                      {m.kind === "bank" ? (
                        <Building2 className="size-4 text-muted-foreground" />
                      ) : (
                        <CreditCard className="size-4 text-muted-foreground" />
                      )}
                      <span className="font-medium">
                        {m.kind === "bank"
                          ? `${m.bank_name || "Bank"} ${m.account_type || "checking"} ····${m.last4}`
                          : `${m.brand || "Card"} ····${m.last4}`}
                      </span>
                      {m.is_default && (
                        <span className="text-[10px] font-mono uppercase tracking-widest text-primary bg-primary/10 border border-primary/20 px-2 py-0.5 rounded-full">
                          Default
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
                          await makeDefaultPaymentMethod(userId, m.id);
                          refresh();
                          toast.success("Default payment method updated.");
                        }}
                        className="text-xs text-primary hover:underline mr-3"
                      >
                        Make default
                      </button>
                    )}
                    <button
                      onClick={async () => {
                        const ok = await confirm({
                          title: "Remove this payment method?",
                          description: "You can add it again at any time.",
                          confirmLabel: "Remove",
                          destructive: true,
                        });
                        if (!ok) return;
                        await removePaymentMethod(m.id);
                        refresh();
                        toast.success("Payment method removed.");
                      }}
                      aria-label="Remove payment method"
                      className="text-muted-foreground hover:text-destructive"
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
            Automatic payments keep your account and your team running. If a payment fails, you have five
            days to fix it before access pauses for everyone on the account. We never store full card or
            bank numbers — only the last four digits, so you can tell your methods apart.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs font-display font-bold uppercase tracking-wider shrink-0">
          <input
            type="checkbox"
            checked={autopay}
            onChange={async (e) => {
              await setAutopay(subscriptionId, e.target.checked);
              refresh();
              toast.success(e.target.checked ? "Automatic payments on." : "Automatic payments off.");
            }}
            className="size-4 accent-primary"
          />
          Automatic payments
        </label>
      </div>

      {adding && (
        <AddMethodDialog
          kind={adding}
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

function AddMethodDialog({
  kind,
  userId,
  isFirst,
  onClose,
  onSaved,
}: {
  kind: "card" | "bank";
  userId: string;
  isFirst: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [holder, setHolder] = useState("");
  const [last4, setLast4] = useState("");
  const [brand, setBrand] = useState("Visa");
  const [expMonth, setExpMonth] = useState("");
  const [expYear, setExpYear] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountType, setAccountType] = useState("checking");
  const [address, setAddress] = useState("");
  const [makeDefault, setMakeDefault] = useState(isFirst);
  const [saving, setSaving] = useState(false);

  const valid =
    holder.trim().length > 1 &&
    /^\d{4}$/.test(last4) &&
    (kind === "bank" || (/^\d{1,2}$/.test(expMonth) && /^\d{4}$/.test(expYear)));

  async function save() {
    setSaving(true);
    try {
      await addPaymentMethod(userId, {
        kind,
        holder_name: holder,
        last4,
        brand: kind === "card" ? brand : null,
        exp_month: kind === "card" ? Number(expMonth) : null,
        exp_year: kind === "card" ? Number(expYear) : null,
        bank_name: kind === "bank" ? bankName : null,
        account_type: kind === "bank" ? accountType : null,
        billing_address: address,
        makeDefault,
      });
      toast.success(kind === "card" ? "Card saved." : "Bank account saved.");
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "We couldn't save that.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-foreground/40 backdrop-blur-sm">
      <div className="w-full max-w-lg bg-background border border-border rounded-2xl shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <h3 className="font-display font-bold">
            {kind === "card" ? "Add a card" : "Add a bank account"}
          </h3>
          <button onClick={onClose} aria-label="Close" className="text-muted-foreground hover:text-foreground">
            <X className="size-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-muted-foreground leading-relaxed p-3 rounded-xl bg-muted/30 border border-border">
            For your security we only keep the last four digits and the name on the account. When paid
            billing is switched on you'll be asked once for the full details, and they go straight to our
            payment processor — never into BuildOS.
          </p>

          <div>
            <div className={label}>Name on the {kind === "card" ? "card" : "account"}</div>
            <input className={`${input} mt-1`} value={holder} onChange={(e) => setHolder(e.target.value)} />
          </div>

          {kind === "card" ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className={label}>Card type</div>
                <select className={`${input} mt-1`} value={brand} onChange={(e) => setBrand(e.target.value)}>
                  {["Visa", "Mastercard", "American Express", "Discover"].map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </select>
              </div>
              <div>
                <div className={label}>Last four digits</div>
                <input
                  className={`${input} mt-1`}
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="2574"
                  value={last4}
                  onChange={(e) => setLast4(e.target.value.replace(/\D/g, ""))}
                />
              </div>
              <div>
                <div className={label}>Expiry month</div>
                <input
                  className={`${input} mt-1`}
                  inputMode="numeric"
                  maxLength={2}
                  placeholder="02"
                  value={expMonth}
                  onChange={(e) => setExpMonth(e.target.value.replace(/\D/g, ""))}
                />
              </div>
              <div>
                <div className={label}>Expiry year</div>
                <input
                  className={`${input} mt-1`}
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="2031"
                  value={expYear}
                  onChange={(e) => setExpYear(e.target.value.replace(/\D/g, ""))}
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className={label}>Bank name</div>
                <input className={`${input} mt-1`} value={bankName} onChange={(e) => setBankName(e.target.value)} />
              </div>
              <div>
                <div className={label}>Account type</div>
                <select
                  className={`${input} mt-1`}
                  value={accountType}
                  onChange={(e) => setAccountType(e.target.value)}
                >
                  <option value="checking">Checking</option>
                  <option value="savings">Savings</option>
                </select>
              </div>
              <div>
                <div className={label}>Last four digits</div>
                <input
                  className={`${input} mt-1`}
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="4821"
                  value={last4}
                  onChange={(e) => setLast4(e.target.value.replace(/\D/g, ""))}
                />
              </div>
            </div>
          )}

          <div>
            <div className={label}>Billing address (optional)</div>
            <textarea
              className={`${input} mt-1 min-h-[70px]`}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="123 Rose Hill Trail, Sanford, FL 32773"
            />
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={makeDefault}
              onChange={(e) => setMakeDefault(e.target.checked)}
              className="size-4 accent-primary"
            />
            Use this as my default payment method
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-border">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-border text-xs font-display font-bold uppercase tracking-wider"
          >
            Cancel
          </button>
          <button
            disabled={!valid || saving}
            onClick={save}
            className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-display font-bold uppercase tracking-wider disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save method"}
          </button>
        </div>
      </div>
    </div>
  );
}
