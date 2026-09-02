import { useState } from "react";
import { NumericInput } from "@/components/ui/numeric-input";
import { Receipt, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { VendorPicker } from "@/components/vendor-picker";
import { useCompanyVendors } from "@/hooks/use-company-vendors";
import { useBillActions, type EstimateBill } from "@/hooks/use-estimate-bills";
import { money } from "@/lib/estimate-costing";

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Bills recorded against a single estimate line. When a line has bills they
 * become its actual cost, so this is the entry point for real spend.
 */
export function EstimateBillsDialog({
  estimateId,
  itemId,
  itemDescription,
  estimated,
  bills,
  trigger,
}: {
  estimateId: string;
  itemId: string;
  itemDescription: string;
  estimated: number;
  bills: EstimateBill[];
  trigger?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { create, remove, update } = useBillActions(estimateId);
  const { data: vendors = [] } = useCompanyVendors();

  const [vendorId, setVendorId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [billDate, setBillDate] = useState(today());
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);

  const total = bills.reduce((s, b) => s + Number(b.amount ?? 0), 0);

  const submit = async () => {
    const value = Number(amount);
    if (!Number.isFinite(value) || value === 0) return;
    setSaving(true);
    const ok = await create({
      itemId,
      amount: value,
      billDate,
      vendorId,
      vendorName: vendors.find((v) => v.id === vendorId)?.name ?? null,
      reference: reference.trim() || null,
    });
    setSaving(false);
    if (ok) {
      setAmount("");
      setReference("");
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <button
            type="button"
            className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground hover:text-accent-yellow"
          >
            <Receipt className="size-3" />
            {bills.length}
          </button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-base">
            Bills · <span className="font-normal text-muted-foreground">{itemDescription}</span>
          </DialogTitle>
        </DialogHeader>

        <div className="flex flex-wrap gap-x-6 gap-y-1 border-b border-border pb-3 font-mono text-[11px]">
          <span className="text-muted-foreground">
            Estimated <span className="tabular-nums text-foreground">{money(estimated)}</span>
          </span>
          <span className="text-muted-foreground">
            Billed <span className="tabular-nums text-accent-yellow">{money(total)}</span>
          </span>
          <span className="text-muted-foreground">
            Remaining{" "}
            <span
              className={`tabular-nums ${estimated - total < 0 ? "text-destructive" : "text-emerald-600"}`}
            >
              {money(estimated - total)}
            </span>
          </span>
        </div>

        <div className="max-h-64 space-y-1.5 overflow-y-auto">
          {bills.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No bills on this line yet. Add one below and it becomes the line's actual cost.
            </p>
          )}
          {bills.map((b) => (
            <div
              key={b.id}
              className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 text-xs"
            >
              <span className="w-20 shrink-0 font-mono text-muted-foreground">{b.bill_date}</span>
              <span className="min-w-0 flex-1 truncate">
                {b.vendor_name || "No vendor"}
                {b.reference && (
                  <span className="text-muted-foreground"> · {b.reference}</span>
                )}
              </span>
              <button
                type="button"
                onClick={() => void update(b.id, { status: b.status === "paid" ? "unpaid" : "paid" })}
                className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${
                  b.status === "paid"
                    ? "border-emerald-500/40 text-emerald-600"
                    : "border-border text-muted-foreground"
                }`}
              >
                {b.status}
              </button>
              <span className="w-24 shrink-0 text-right font-mono tabular-nums">
                {money(Number(b.amount ?? 0))}
              </span>
              <button
                type="button"
                aria-label="Delete bill"
                onClick={() => void remove(b.id)}
                className="shrink-0 text-muted-foreground/60 hover:text-destructive"
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3 border-t border-border pt-4 sm:grid-cols-4">
          <div className="col-span-2 space-y-1.5 sm:col-span-1">
            <Label className="text-[10px] font-mono uppercase tracking-wider">Vendor</Label>
            <VendorPicker value={vendorId} onChange={setVendorId} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[10px] font-mono uppercase tracking-wider">Amount</Label>
            <NumericInput
              value={amount}
              onCommit={(plain: string) => setAmount(plain)}
              placeholder="0.00"
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm tabular-nums shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[10px] font-mono uppercase tracking-wider">Date</Label>
            <Input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[10px] font-mono uppercase tracking-wider">Invoice #</Label>
            <Input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="Optional"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <Button size="sm" disabled={saving || !amount} onClick={() => void submit()}>
            Add bill
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
