import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getBillPayable } from "@/lib/vendor-bill-terms";

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function BillPaymentTerms({
  dueDate, onDueDateChange, paymentTerms, amount, retainagePct,
}: {
  dueDate: string;
  onDueDateChange: (value: string) => void;
  paymentTerms?: string | null;
  amount: number;
  retainagePct?: number | null;
}) {
  const id = useId();
  const { held, netPayable } = getBillPayable(amount, retainagePct);
  return (
    <div className="space-y-2 rounded-md border border-border bg-muted/30 px-3 py-2">
      <div className="space-y-1">
        <Label htmlFor={id} className="text-xs">Due date</Label>
        <Input id={id} type="date" value={dueDate} onChange={(event) => onDueDateChange(event.target.value)} />
      </div>
      {paymentTerms && <p className="text-xs text-muted-foreground">Vendor terms: {paymentTerms}</p>}
      {!!retainagePct && (
        <p className="text-xs">
          Retainage held ({retainagePct}%): <strong>{currency.format(held)}</strong>
          {" · "}Net payable: <strong>{currency.format(netPayable)}</strong>
        </p>
      )}
    </div>
  );
}
