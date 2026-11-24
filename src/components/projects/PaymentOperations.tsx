import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { sendProjectPaymentEmail } from "@/lib/payment-operations.functions";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Payment = Tables<"project_payments">;
type Retainer = Tables<"project_retainers">;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function paymentCredit(payment: Payment, payments: Payment[]) {
  if (payment.direction !== "received" || payment.void_reason) return 0;
  const applied = payment.receivable_id ? (payment.applied_amount ?? payment.amount) : 0;
  const refunded = payments
    .filter((row) => row.refund_of === payment.id && !row.void_reason)
    .reduce((sum, row) => sum + Math.round(row.amount * 100), 0);
  return (Math.round(payment.amount * 100) - Math.round(applied * 100) - refunded) / 100;
}

export function usePaymentEmail(projectId: string, refresh: () => Promise<void>) {
  const send = useServerFn(sendProjectPaymentEmail);
  return useMutation({
    mutationFn: (data: { rowId: string; kind: "receipt" | "retainer" }) =>
      send({ data: { ...data, projectId } }),
    onSuccess: async () => {
      toast.success("Email sent to the primary contact");
      await refresh();
    },
    onError: (error) => toast.error(error.message),
  });
}

export function RetainersRegister({
  projectId,
  retainers,
  payments,
  canEdit,
  refresh,
  record,
  apply,
  send,
  emailBusy,
}: {
  projectId: string;
  retainers: Retainer[];
  payments: Payment[];
  canEdit: boolean;
  refresh: () => Promise<void>;
  record: (item: Retainer) => void;
  apply: (item: Payment) => void;
  send: (id: string) => void;
  emailBusy: boolean;
}) {
  const create = useMutation({
    mutationFn: async (form: FormData) => {
      const { error } = await supabase.from("project_retainers").insert({
        project_id: projectId,
        label: String(form.get("label") ?? "").trim(),
        amount: Number(form.get("amount")),
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: refresh,
    onError: (error) => toast.error(error.message),
  });
  return (
    <details className="space-y-3 rounded-md border p-4">
      <summary className="cursor-pointer font-medium">Deposits and retainers</summary>
      {canEdit && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            create.mutate(new FormData(form), { onSuccess: () => form.reset() });
          }}
        >
          <label>
            Description
            <Input name="label" required maxLength={150} />
          </label>
          <label>
            Amount (USD)
            <Input
              name="amount"
              type="number"
              min="0.01"
              max="999999999999.99"
              step="0.01"
              required
            />
          </label>
          <Button type="submit" disabled={create.isPending}>
            Request retainer
          </Button>
        </form>
      )}
      {retainers.length === 0 && (
        <p className="text-sm text-muted-foreground">No retainers requested.</p>
      )}
      <ul className="divide-y">
        {retainers.map((item) => {
          const receipt = payments.find(
            (payment) => payment.retainer_id === item.id && !payment.void_reason,
          );
          return (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
            >
              <span>
                {item.label} · {usd.format(item.amount)} ·{" "}
                {receipt ? "Paid" : item.sent_at ? "Sent" : "Requested"}
                {receipt && ` · ${usd.format(paymentCredit(receipt, payments))} remaining`}
              </span>
              {canEdit && (
                <div className="flex gap-2">
                  {!receipt && !item.sent_at && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={emailBusy}
                      onClick={() => send(item.id)}
                    >
                      Send
                    </Button>
                  )}
                  {!receipt && (
                    <Button size="sm" variant="outline" onClick={() => record(item)}>
                      Mark paid
                    </Button>
                  )}
                  {receipt && (
                    <Button size="sm" variant="outline" onClick={() => apply(receipt)}>
                      Apply
                    </Button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
