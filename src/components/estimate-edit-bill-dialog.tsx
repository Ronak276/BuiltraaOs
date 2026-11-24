import { getVendorPaymentDecision } from "@/lib/vendor-payment-compliance";
import { BillPaymentTerms } from "@/components/bill-payment-terms";
import { getBillPayable } from "@/lib/vendor-bill-terms";
import React, { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumericInput } from "@/components/ui/numeric-input";
import { VendorPicker } from "@/components/vendor-picker";
import { getVendorBillTerms, useBillActions, useEstimateBills, type EstimateBill } from "@/hooks/use-estimate-bills";
import { useCompanyVendors } from "@/hooks/use-company-vendors";
import { formatUSD } from "@/lib/formatters";
import { toast } from "sonner";
import {
  FileText,
  Loader2,
  CheckCircle2,
  Calendar as CalendarIcon,
  Pencil,
  Paperclip,
  Building2,
  Hash,
  DollarSign,
  Clock,
  PieChart,
  Ban,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar as CalendarPicker } from "@/components/ui/calendar";
import { SearchableEstimateSelector, type EstimateItemSummary } from "@/components/document-extraction-modal";

export function EstimateEditBillDialog({
  bill,
  open,
  onOpenChange,
  estimateId,
  dealId,
  items = [],
  onUpdated,
  initialStatus,
}: {
  bill: EstimateBill | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  estimateId: string;
  dealId?: string | null;
  items?: EstimateItemSummary[];
  onUpdated?: () => void;
  initialStatus?: "partial";
}) {
  const { update } = useBillActions(estimateId, dealId);
  const { bills: allEstimateBills = [] } = useEstimateBills(estimateId, dealId);
  const { data: companyVendors = [] } = useCompanyVendors();
  const [amount, setAmount] = useState<string>("");
  const [vendorName, setVendorName] = useState<string>("");
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [reference, setReference] = useState<string>("");
  const [dueDateOverride, setDueDateOverride] = useState<string | undefined>();
  const [billDate, setBillDate] = useState<string>("");
  const [selectedItemId, setSelectedItemId] = useState<string>("");
  const [status, setStatus] = useState<string>("unpaid");
  const [paidAmount, setPaidAmount] = useState<string>("0");
  const [poId, setPoId] = useState<string>("");
  const [calendarOpen, setCalendarOpen] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);

  const availablePos = allEstimateBills.filter(
    (b) =>
      b.id !== bill?.id &&
      ["committed", "po", "subcontract"].includes((b.status || "").toLowerCase()) &&
      (!selectedItemId || b.item_id === selectedItemId),
  );

  // Synchronize state when the target bill changes or modal opens
  useEffect(() => {
    if (bill && open) {
      setAmount(bill.amount ? String(bill.amount) : "0");
      setVendorName(bill.vendor_name || "");
      setVendorId(bill.vendor_id || null);
      setReference(bill.reference || "");
      const localToday = () => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      };
      setBillDate(bill.bill_date ? bill.bill_date.slice(0, 10) : localToday());
      setDueDateOverride(undefined);
      setSelectedItemId(bill.item_id || "");
      setPoId(bill.po_id || "");
      const st = initialStatus || bill.status || "unpaid";
      setStatus(st);
      if (st === "partial") {
        setPaidAmount(bill.paid_amount ? String(bill.paid_amount) : "0");
      } else if (st === "paid") {
        setPaidAmount(bill.amount ? String(bill.amount) : "0");
      } else {
        setPaidAmount("0");
      }
    }
  }, [bill, open, initialStatus]);

  const selectedVendor = companyVendors.find((vendor) => vendor.id === vendorId);
  const paymentDecision = selectedVendor ? getVendorPaymentDecision(selectedVendor) : null;
  const terms = getVendorBillTerms(billDate, selectedVendor);
  const sameVendor = vendorId === bill?.vendor_id;
  const retainagePct = (sameVendor ? bill?.retainage_pct : null) ?? terms.retainage_pct;
  const dueDate = dueDateOverride ?? (sameVendor && bill?.due_date !== undefined ? bill.due_date : terms.due_date) ?? "";
  const { netPayable } = getBillPayable(Number(amount), retainagePct);

  const handleSave = async () => {
    if (!bill) return;

    const val = Number(amount);
    if (!Number.isFinite(val) || val < 0) {
      toast.error("Please enter a valid bill amount.");
      return;
    }

    const pAmt = Number(paidAmount);
    if (status === "partial" && (!Number.isFinite(pAmt) || pAmt < 0)) {
      toast.error("Please enter a valid paid amount for partial status.");
      return;
    }

    setSaving(true);
    try {
      const finalPaidAmount =
        status === "paid"
          ? netPayable
          : status === "partial"
          ? Math.min(netPayable, Math.max(0, pAmt))
          : 0;

      const linkedPo = poId ? availablePos.find((p) => p.id === poId) ?? null : null;
      const updated = await update(bill.id, {
        amount: val,
        paid_amount: finalPaidAmount,
        vendor_name: vendorName.trim() || null,
        vendor_id: vendorId,
        reference: reference.trim() || null,
        bill_date: billDate.trim() || new Date().toISOString().slice(0, 10),
        payment_terms: terms.payment_terms ?? (sameVendor ? bill.payment_terms : null),
        net_days: terms.net_days ?? (sameVendor ? bill.net_days : null),
        deposit_pct: terms.deposit_pct ?? (sameVendor ? bill.deposit_pct : null),
        retainage_pct: retainagePct,
        due_date: dueDate || null,
        status,
        po_id: poId || null,
        po_reference: linkedPo ? linkedPo.reference || `PO ${formatUSD(Number(linkedPo.amount || 0))}` : null,
        ...(selectedItemId ? { item_id: selectedItemId } : {}),
      }, bill);
      if (!updated) return;

      toast.success("Bill details updated successfully!");
      onUpdated?.();
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err.message || "Failed to update bill details.");
    } finally {
      setSaving(false);
    }
  };

  if (!bill) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-lg p-5 max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base font-display flex items-center gap-2">
            <Pencil className="size-4 text-primary shrink-0" />
            <span>Edit Bill Details & Line Item</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Modify invoice amount, vendor, reference number, or linked cost line. Baseline budget remains locked.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2 w-full min-w-0">
          {/* Attached Document Info */}
          {bill.document_name && (
            <div className="flex items-center gap-2.5 p-2.5 rounded-lg border border-border/80 bg-muted/30 text-xs">
              <FileText className="size-4 text-primary shrink-0" />
              <div className="flex-1 min-w-0 truncate">
                <span className="font-semibold text-foreground truncate block">{bill.document_name}</span>
                <span className="text-[10px] text-muted-foreground font-mono">Original Uploaded Document</span>
              </div>
            </div>
          )}

          {/* Amount & Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full min-w-0">
            <div className="space-y-1.5 min-w-0">
              <Label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                <DollarSign className="size-3" /> Bill Amount ($)
              </Label>
              <NumericInput
                value={amount}
                onCommit={setAmount}
                placeholder="0.00"
                className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm font-mono shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring min-w-0 font-bold"
              />
            </div>
            <div className="space-y-1.5 min-w-0">
              <Label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                <CalendarIcon className="size-3" /> Bill Date
              </Label>
              <div className="relative flex items-center w-full min-w-0">
                <Input
                  type="text"
                  value={billDate}
                  onChange={(e) => setBillDate(e.target.value)}
                  placeholder="YYYY-MM-DD"
                  className="font-mono text-xs w-full min-w-0 bg-card pr-10"
                />
                <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                      title="Open calendar picker"
                    >
                      <CalendarIcon className="size-3.5" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-auto p-0">
                    <CalendarPicker
                      mode="single"
                      selected={billDate ? new Date(billDate) : undefined}
                      onSelect={(d) => {
                        if (d) {
                          const y = d.getFullYear();
                          const m = String(d.getMonth() + 1).padStart(2, "0");
                          const day = String(d.getDate()).padStart(2, "0");
                          setBillDate(`${y}-${m}-${day}`);
                          setCalendarOpen(false);
                        }
                      }}
                    />
                  </PopoverContent>
                </Popover>
              </div>
            </div>
          </div>

          {/* Vendor & Invoice Reference # */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full min-w-0">
            <div className="space-y-1.5 min-w-0">
              <Label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                <Building2 className="size-3" /> Vendor / Contractor
              </Label>
              <div className="rounded-md border border-input bg-card min-w-0 overflow-hidden">
                <VendorPicker
                  value={vendorId}
                  fallbackName={vendorName}
                  onChange={(id) => {
                    setVendorId(id);
                    if (id) {
                      const found = companyVendors.find((v) => v.id === id);
                      if (found?.name) setVendorName(found.name);
                    }
                  }}
                  className="w-full min-w-0"
                />
              </div>
            </div>
            <div className="space-y-1.5 min-w-0">
              <Label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                <Hash className="size-3" /> Invoice / Reference #
              </Label>
              <Input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="e.g. INV0161"
                className="font-mono text-xs w-full min-w-0 bg-card"
              />
            </div>
          </div>

          <BillPaymentTerms dueDate={dueDate} onDueDateChange={setDueDateOverride} paymentTerms={terms.payment_terms} amount={Number(amount)} retainagePct={retainagePct} />

          {!!paymentDecision?.issues.length && (
            <p role="status" className="rounded-md border border-red-500/30 bg-red-500/5 p-2 text-xs text-red-700 dark:text-red-300">
              <strong>{paymentDecision.blocked ? "Vendor payment on hold" : "Vendor compliance warning"}</strong>
              {" · "}{paymentDecision.issues.join(" · ")}
            </p>
          )}

          {/* Assign / Move to Estimate Cost Line */}
          {items && items.length > 0 && (
            <div className="space-y-1.5 w-full min-w-0">
              <Label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                Assigned Estimate Cost Line
              </Label>
              <SearchableEstimateSelector
                value={selectedItemId}
                onChange={(newId) => setSelectedItemId(newId)}
                items={items}
              />
            </div>
          )}

          {/* Payment Status */}
          <div className="space-y-2">
            <Label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
              Payment Status
            </Label>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <button
                type="button"
                onClick={() => {
                  setStatus("unpaid");
                  setPaidAmount("0");
                }}
                className={`flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono font-semibold transition border cursor-pointer ${
                  status === "unpaid"
                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/40 ring-1 ring-amber-500/30"
                    : "bg-muted/40 text-muted-foreground border-border hover:bg-muted"
                }`}
              >
                <Clock className="size-3" />
                <span>UNPAID</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStatus("partial");
                  if (Number(paidAmount) <= 0) {
                    // Pre-fill with 50% if currently 0
                    const half = Math.round((Number(amount) || 0) / 2);
                    setPaidAmount(String(half));
                  }
                }}
                className={`flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono font-semibold transition border cursor-pointer ${
                  status === "partial"
                    ? "bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/40 ring-1 ring-sky-500/30"
                    : "bg-muted/40 text-muted-foreground border-border hover:bg-muted"
                }`}
              >
                <PieChart className="size-3" />
                <span>PARTIAL</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStatus("paid");
                  setPaidAmount(amount);
                }}
                className={`flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono font-semibold transition border cursor-pointer ${
                  status === "paid"
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/40 ring-1 ring-emerald-500/30"
                    : "bg-muted/40 text-muted-foreground border-border hover:bg-muted"
                }`}
              >
                <CheckCircle2 className="size-3" />
                <span>PAID</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStatus("committed");
                  setPaidAmount("0");
                }}
                className={`flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono font-semibold transition border cursor-pointer ${
                  status === "committed"
                    ? "bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/40 ring-1 ring-purple-500/30"
                    : "bg-muted/40 text-muted-foreground border-border hover:bg-muted"
                }`}
              >
                <Paperclip className="size-3" />
                <span>PO</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStatus("void");
                  setPaidAmount("0");
                }}
                className={`flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono font-semibold transition border cursor-pointer ${
                  status === "void"
                    ? "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/40 ring-1 ring-rose-500/30"
                    : "bg-muted/40 text-muted-foreground border-border hover:bg-muted"
                }`}
              >
                <Ban className="size-3" />
                <span>VOID</span>
              </button>
            </div>

            {/* Link Invoice to Original PO (2.21) */}
            {status !== "committed" && status !== "po" && status !== "subcontract" && status !== "void" && availablePos.length > 0 && (
              <div className="space-y-1.5 pt-2">
                <Label className="text-[10px] font-mono uppercase tracking-wider text-purple-500">
                  Link to Original Purchase Order (PO)
                </Label>
                <select
                  value={poId}
                  onChange={(e) => setPoId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-purple-500/30 bg-card px-2.5 py-1 text-xs font-mono shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <option value="">No PO link (standalone invoice)</option>
                  {availablePos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.reference || "PO"} · {p.vendor_name || "Vendor"} · {formatUSD(Number(p.amount || 0))}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {["committed", "po", "subcontract"].includes(status.toLowerCase()) && (
              <div className="p-2.5 rounded-lg border border-purple-500/30 bg-purple-500/10 text-[11px] font-mono text-purple-600 dark:text-purple-300 space-y-1">
                <div>Committed Purchase Order / Subcontract — rolls into Cost to Complete until billed or marked PAID.</div>
                {(() => {
                  const linked = allEstimateBills.filter((x) => x.po_id === bill.id && x.status !== "void");
                  const billed = linked.reduce((s, x) => s + Number(x.amount || 0), 0);
                  const openBal = Math.max(0, (Number(amount) || 0) - billed);
                  return linked.length > 0 ? (
                    <div className="font-semibold">
                      Linked Invoices: {linked.length} ({formatUSD(billed)}) · Remaining Open PO: {formatUSD(openBal)}
                    </div>
                  ) : null;
                })()}
              </div>
            )}

            {/* If Partial Status, display Amount Paid field */}
            {status === "partial" && (
              <div className="p-3 rounded-lg border border-sky-500/30 bg-sky-500/5 space-y-2 mt-2">
                <div className="flex items-center justify-between">
                  <Label className="text-[10px] font-mono uppercase tracking-wider text-sky-700 dark:text-sky-300 flex items-center gap-1">
                    <DollarSign className="size-3" /> Paid Amount ($)
                  </Label>
                  <span className="text-[10px] font-mono text-muted-foreground">
                    Remaining:{" "}
                    <b className="text-foreground">
                      {formatUSD(Math.max(0, netPayable - (Number(paidAmount) || 0)))}
                    </b>
                  </span>
                </div>
                <NumericInput
                  value={paidAmount}
                  onCommit={setPaidAmount}
                  placeholder="0.00"
                  className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm font-mono shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring font-bold"
                />
                <div className="flex gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setPaidAmount(String(Math.round((Number(amount) || 0) * 0.25)))}
                    className="px-2 py-0.5 rounded text-[10px] font-mono bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground border border-border/60 transition cursor-pointer"
                  >
                    25%
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaidAmount(String(Math.round((Number(amount) || 0) * 0.5)))}
                    className="px-2 py-0.5 rounded text-[10px] font-mono bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground border border-border/60 transition cursor-pointer"
                  >
                    50%
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaidAmount(String(Math.round((Number(amount) || 0) * 0.75)))}
                    className="px-2 py-0.5 rounded text-[10px] font-mono bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground border border-border/60 transition cursor-pointer"
                  >
                    75%
                  </button>
                </div>
              </div>
            )}

            {status === "void" && (
              <p className="text-[11px] font-mono text-rose-500/90 bg-rose-500/10 border border-rose-500/20 p-2 rounded-md">
                Voiding this bill completely detaches it from the project budget actuals ($0 spent). The record is retained for audit history.
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-border mt-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={saving}
            className="text-xs"
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleSave}
            disabled={saving}
            className="text-xs gap-1.5 font-mono font-semibold"
          >
            {saving ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                Saving…
              </>
            ) : (
              <>
                <CheckCircle2 className="size-3.5" />
                Save Changes
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
