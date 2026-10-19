import React, { useState, useMemo } from "react";
import {
  Receipt,
  FileSpreadsheet,
  Plus,
  Search,
  X,
  FileText,
  ExternalLink,
  Trash2,
  CheckCircle2,
  Clock,
  Building2,
  Tag,
  ArrowUpDown,
  Download,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  useEstimateBills,
  useBillActions,
  openBillDocument,
  type EstimateBill,
} from "@/hooks/use-estimate-bills";
import { EstimateUploadBillDialog } from "@/components/estimate-upload-bill-dialog";
import { formatUSD, formatDateUS } from "@/lib/formatters";
import { toast } from "sonner";
import { confirm } from "@/components/confirm-dialog";

export interface ProjectBillsLedgerProps {
  estimateId: string;
  dealId?: string | null;
  projectId?: string | null;
  projectName?: string;
  items?: Array<{
    id: string;
    description: string;
    category_name?: string | null;
    line_type?: string | null;
    cost_code?: string | null;
    quantity?: number;
    unit_cost?: number;
  }>;
  isBudgetOrLocked?: boolean;
  className?: string;
}

function escapeCsv(val: any): string {
  const str = String(val ?? "").trim();
  if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportBillsToCsv({
  bills,
  itemsMap,
  projectName = "Project",
}: {
  bills: EstimateBill[];
  itemsMap: Map<string, { description: string; category_name?: string | null; cost_code?: string | null }>;
  projectName?: string;
}) {
  if (!bills.length) {
    toast.error("No bills available to export");
    return;
  }

  const headers = [
    "Bill Date",
    "Vendor Name",
    "Invoice / Reference #",
    "Category / Trade",
    "Line Item Attached",
    "Cost Code",
    "Amount (USD)",
    "Payment Status",
    "Document Filename",
    "Notes / Source",
  ];

  const rows = bills.map((b) => {
    const item = itemsMap.get(b.item_id);
    return [
      b.bill_date ? formatDateUS(b.bill_date, "short") : "",
      b.vendor_name || "Unassigned Vendor",
      b.reference || "",
      item?.category_name || "",
      item?.description || "General Item",
      item?.cost_code || "",
      Number(b.amount || 0).toFixed(2),
      b.status ? b.status.toUpperCase() : "UNPAID",
      b.document_name || "",
      b.notes || "",
    ];
  });

  const csvContent = [
    headers.map(escapeCsv).join(","),
    ...rows.map((r) => r.map(escapeCsv).join(",")),
  ].join("\r\n");

  const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const safeName = projectName.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40);
  const dateStr = new Date().toISOString().slice(0, 10);
  const filename = `${safeName}_Bills_and_Invoices_${dateStr}.csv`;

  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  toast.success(`Exported ${bills.length} bills to ${filename}`);
}

export function ProjectBillsLedger({
  estimateId,
  dealId,
  projectId,
  projectName = "Project",
  items = [],
  isBudgetOrLocked = false,
  className = "",
}: ProjectBillsLedgerProps) {
  const { bills, isLoading, refetch } = useEstimateBills(estimateId, dealId);
  const { remove, update } = useBillActions(estimateId, dealId);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "paid" | "unpaid">("all");
  const [vendorFilter, setVendorFilter] = useState<string>("all");
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);

  const itemsMap = useMemo(() => {
    const map = new Map<string, { description: string; category_name?: string | null; cost_code?: string | null }>();
    for (const it of items) {
      map.set(it.id, {
        description: it.description,
        category_name: it.category_name,
        cost_code: it.cost_code,
      });
    }
    return map;
  }, [items]);

  // Unique vendors for dropdown
  const uniqueVendors = useMemo(() => {
    const vSet = new Set<string>();
    for (const b of bills) {
      if (b.vendor_name?.trim()) vSet.add(b.vendor_name.trim());
    }
    return Array.from(vSet).sort((a, b) => a.localeCompare(b));
  }, [bills]);

  // Filtered bills
  const filteredBills = useMemo(() => {
    return bills.filter((b) => {
      // Status filter
      if (statusFilter === "paid" && (b.status || "").toLowerCase() !== "paid") return false;
      if (statusFilter === "unpaid" && (b.status || "").toLowerCase() === "paid") return false;

      // Vendor filter
      if (vendorFilter !== "all" && (b.vendor_name?.trim() || "") !== vendorFilter) return false;

      // Search filter
      if (search.trim()) {
        const q = search.toLowerCase();
        const item = itemsMap.get(b.item_id);
        const matchVendor = (b.vendor_name || "").toLowerCase().includes(q);
        const matchRef = (b.reference || "").toLowerCase().includes(q);
        const matchDoc = (b.document_name || "").toLowerCase().includes(q);
        const matchNote = (b.notes || "").toLowerCase().includes(q);
        const matchItem = (item?.description || "").toLowerCase().includes(q);
        const matchCat = (item?.category_name || "").toLowerCase().includes(q);
        if (!matchVendor && !matchRef && !matchDoc && !matchNote && !matchItem && !matchCat) {
          return false;
        }
      }

      return true;
    });
  }, [bills, statusFilter, vendorFilter, search, itemsMap]);

  // Totals
  const totalAmount = useMemo(() => bills.reduce((acc, b) => acc + (Number(b.amount) || 0), 0), [bills]);
  const paidBills = useMemo(() => bills.filter((b) => (b.status || "").toLowerCase() === "paid"), [bills]);
  const paidAmount = useMemo(() => paidBills.reduce((acc, b) => acc + (Number(b.amount) || 0), 0), [paidBills]);
  const unpaidBills = useMemo(() => bills.filter((b) => (b.status || "").toLowerCase() !== "paid"), [bills]);
  const unpaidAmount = useMemo(() => unpaidBills.reduce((acc, b) => acc + (Number(b.amount) || 0), 0), [unpaidBills]);

  const handleExport = () => {
    exportBillsToCsv({
      bills: filteredBills.length > 0 ? filteredBills : bills,
      itemsMap,
      projectName,
    });
  };

  const handleToggleStatus = (bill: EstimateBill) => {
    const isPaid = (bill.status || "").toLowerCase() === "paid";
    const nextStatus = isPaid ? "unpaid" : "paid";
    void update(bill.id, { status: nextStatus });
    toast.success(`Marked bill as ${nextStatus.toUpperCase()}`);
  };

  const handleDelete = async (bill: EstimateBill) => {
    const confirmed = await confirm({
      title: `Delete or Unlink Bill?`,
      description: `Are you sure you want to remove bill "${bill.document_name || bill.reference || "Invoice"}" (${formatUSD(Number(bill.amount || 0))})? This will detach it from your budget actuals.`,
      confirmLabel: "Remove Bill",
      destructive: true,
    });
    if (!confirmed) return;

    await remove(bill.id, {
      name: bill.document_name,
      storagePath: bill.storage_path,
    });
  };

  return (
    <div className={`space-y-4 w-full min-w-0 ${className}`}>
      {/* Top action row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
        <div className="min-w-0 flex-1">
          <h3 className="font-display font-bold text-base flex items-center gap-2 text-foreground">
            <Receipt className="size-5 text-primary shrink-0" />
            <span className="truncate">Bills & Invoices Ledger</span>
            <Badge variant="outline" className="font-mono text-xs shrink-0">
              {bills.length} {bills.length === 1 ? "Bill" : "Bills"}
            </Badge>
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5 truncate">
            Consolidated record of all vendor invoices, material receipts, and closing costs.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <Button
            size="sm"
            variant="outline"
            onClick={handleExport}
            disabled={bills.length === 0}
            className="font-mono text-xs gap-1.5 h-8 border-border hover:bg-muted/40 font-semibold shrink-0"
            title="Download CSV spreadsheet of all bills for Excel/accounting"
          >
            <FileSpreadsheet className="size-3.5 text-emerald-500 shrink-0" />
            <span>Export to Excel (CSV)</span>
          </Button>

          <Button
            size="sm"
            onClick={() => setUploadDialogOpen(true)}
            className="bg-primary text-primary-foreground font-display font-semibold text-xs gap-1.5 h-8 shadow-xs shrink-0 whitespace-nowrap"
          >
            <Plus className="size-3.5 shrink-0" />
            <span>Upload Bill</span>
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 w-full min-w-0">
        <div className="border border-border/70 bg-card rounded-xl p-3 shadow-2xs">
          <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Total Incurred</div>
          <div className="text-lg font-display font-bold text-foreground mt-0.5 tabular-nums">
            {formatUSD(totalAmount, { decimals: 0 })}
          </div>
          <div className="text-[11px] font-mono text-muted-foreground mt-0.5">
            {bills.length} recorded {bills.length === 1 ? "item" : "items"}
          </div>
        </div>

        <div className="border border-emerald-500/30 bg-emerald-500/5 rounded-xl p-3 shadow-2xs">
          <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
            <CheckCircle2 className="size-3" /> Paid Bills
          </div>
          <div className="text-lg font-display font-bold text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums">
            {formatUSD(paidAmount, { decimals: 0 })}
          </div>
          <div className="text-[11px] font-mono text-emerald-700/80 dark:text-emerald-400/80 mt-0.5">
            {paidBills.length} completed
          </div>
        </div>

        <div className="border border-amber-500/30 bg-amber-500/5 rounded-xl p-3 shadow-2xs">
          <div className="text-[10px] font-mono uppercase tracking-wider text-amber-600 dark:text-amber-400 font-semibold flex items-center gap-1">
            <Clock className="size-3" /> Unpaid / Pending
          </div>
          <div className="text-lg font-display font-bold text-amber-600 dark:text-amber-400 mt-0.5 tabular-nums">
            {formatUSD(unpaidAmount, { decimals: 0 })}
          </div>
          <div className="text-[11px] font-mono text-amber-700/80 dark:text-amber-400/80 mt-0.5">
            {unpaidBills.length} outstanding
          </div>
        </div>

        <div className="border border-border/70 bg-card rounded-xl p-3 shadow-2xs">
          <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1">
            <Building2 className="size-3" /> Active Vendors
          </div>
          <div className="text-lg font-display font-bold text-foreground mt-0.5 tabular-nums">
            {uniqueVendors.length}
          </div>
          <div className="text-[11px] font-mono text-muted-foreground mt-0.5">
            contractors & suppliers
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-wrap items-center gap-2 pt-1 w-full min-w-0">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vendor, invoice #, task..."
            className="h-8 pl-8 pr-7 text-xs font-mono bg-card"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        <Select value={statusFilter} onValueChange={(val: any) => setStatusFilter(val)}>
          <SelectTrigger className="h-8 text-xs font-mono w-[130px] bg-card shrink-0">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            <SelectItem value="unpaid">Unpaid Only</SelectItem>
            <SelectItem value="paid">Paid Only</SelectItem>
          </SelectContent>
        </Select>

        {uniqueVendors.length > 0 && (
          <Select value={vendorFilter} onValueChange={setVendorFilter}>
            <SelectTrigger className="h-8 text-xs font-mono w-[160px] bg-card shrink-0">
              <SelectValue placeholder="Filter Vendor" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Vendors ({bills.length})</SelectItem>
              {uniqueVendors.map((v) => (
                <SelectItem key={v} value={v}>
                  {v}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {(search || statusFilter !== "all" || vendorFilter !== "all") && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearch("");
              setStatusFilter("all");
              setVendorFilter("all");
            }}
            className="h-8 px-2 text-xs font-mono text-muted-foreground hover:text-foreground shrink-0"
          >
            Clear filters
          </Button>
        )}

        <div className="ml-auto text-xs font-mono text-muted-foreground whitespace-nowrap shrink-0">
          Showing {filteredBills.length} of {bills.length}
        </div>
      </div>

      {/* Bills Table */}
      <div className="border border-border rounded-xl overflow-hidden bg-card shadow-2xs w-full min-w-0">
        <div className="overflow-x-auto w-full">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-border bg-muted/40 font-mono text-[11px] text-muted-foreground uppercase tracking-wider">
                <th className="py-2.5 px-3">Date</th>
                <th className="py-2.5 px-3">Vendor / Payee</th>
                <th className="py-2.5 px-3">Reference / #</th>
                <th className="py-2.5 px-3">Attached Line Item</th>
                <th className="py-2.5 px-3 text-right">Amount</th>
                <th className="py-2.5 px-3 text-center">Status</th>
                <th className="py-2.5 px-3">Attachment</th>
                <th className="py-2.5 px-3 text-right w-16">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-muted-foreground font-mono text-xs">
                    Loading project bills…
                  </td>
                </tr>
              ) : filteredBills.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center space-y-2">
                    <Receipt className="size-8 text-muted-foreground/40 mx-auto" />
                    <p className="font-display font-semibold text-sm text-foreground">
                      {bills.length === 0 ? "No bills or invoices added yet" : "No bills match the selected filters"}
                    </p>
                    <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                      {bills.length === 0
                        ? "Upload subcontractor invoices, material receipts, or closing statements to track actuals against budget."
                        : "Try adjusting or clearing your search and filters above."}
                    </p>
                    {bills.length === 0 && (
                      <div className="pt-2">
                        <Button size="sm" onClick={() => setUploadDialogOpen(true)} className="gap-1.5 font-display font-semibold text-xs">
                          <Plus className="size-3.5" /> Upload First Bill
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                filteredBills.map((b) => {
                  const item = itemsMap.get(b.item_id);
                  const isPaid = (b.status || "").toLowerCase() === "paid";
                  const hasDoc = Boolean(b.document_name || b.document_url || b.storage_path);

                  return (
                    <tr key={b.id} className="hover:bg-muted/25 transition">
                      {/* Date */}
                      <td className="py-2.5 px-3 font-mono text-muted-foreground whitespace-nowrap">
                        {b.bill_date ? formatDateUS(b.bill_date, "short") : "—"}
                      </td>

                      {/* Vendor */}
                      <td className="py-2.5 px-3 font-medium text-foreground">
                        <div className="flex items-center gap-1.5">
                          <Building2 className="size-3 text-muted-foreground/60 shrink-0" />
                          <span className="truncate max-w-[150px]" title={b.vendor_name || "Unassigned"}>
                            {b.vendor_name || <span className="text-muted-foreground italic">Unassigned</span>}
                          </span>
                        </div>
                      </td>

                      {/* Reference # */}
                      <td className="py-2.5 px-3 font-mono text-muted-foreground">
                        <span className="truncate max-w-[120px] block" title={b.reference || "—"}>
                          {b.reference || "—"}
                        </span>
                      </td>

                      {/* Attached Line Item / Category */}
                      <td className="py-2.5 px-3">
                        <div className="min-w-0 max-w-[220px]">
                          <p className="font-medium text-foreground truncate" title={item?.description || "General Line Item"}>
                            {item?.description || <span className="text-muted-foreground italic">Line Item</span>}
                          </p>
                          {item?.category_name && (
                            <p className="text-[10px] font-mono text-muted-foreground truncate" title={item.category_name}>
                              {item.category_name}
                            </p>
                          )}
                        </div>
                      </td>

                      {/* Amount */}
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-foreground tabular-nums whitespace-nowrap">
                        {formatUSD(Number(b.amount || 0))}
                      </td>

                      {/* Status Toggle */}
                      <td className="py-2.5 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(b)}
                          title={`Click to mark as ${isPaid ? "Unpaid" : "Paid"}`}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold transition cursor-pointer ${
                            isPaid
                              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/25"
                              : "bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 hover:bg-amber-500/25"
                          }`}
                        >
                          {isPaid ? <CheckCircle2 className="size-2.5" /> : <Clock className="size-2.5" />}
                          <span>{isPaid ? "PAID" : "UNPAID"}</span>
                        </button>
                      </td>

                      {/* Attachment */}
                      <td className="py-2.5 px-3">
                        {hasDoc ? (
                          <button
                            type="button"
                            onClick={() => void openBillDocument(b)}
                            title={`Open attachment: ${b.document_name || "Document"}`}
                            className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-muted/60 hover:bg-muted text-foreground border border-border/80 text-[11px] font-mono transition group max-w-[160px] cursor-pointer"
                          >
                            <FileText className="size-3 text-primary shrink-0" />
                            <span className="truncate text-left">{b.document_name || "View Document"}</span>
                            <ExternalLink className="size-2.5 text-muted-foreground group-hover:text-foreground shrink-0" />
                          </button>
                        ) : (
                          <span className="text-[11px] font-mono text-muted-foreground/60">No file</span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void handleDelete(b)}
                          title="Delete / Unlink bill"
                          className="inline-flex items-center justify-center size-6 rounded text-muted-foreground hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Upload Bill Modal */}
      <EstimateUploadBillDialog
        open={uploadDialogOpen}
        onOpenChange={setUploadDialogOpen}
        estimateId={estimateId}
        dealId={dealId}
        items={items}
        onUploaded={() => {
          refetch();
        }}
      />
    </div>
  );
}

/**
 * Dialog wrapper for viewing the bills ledger anywhere as a modal.
 */
export function ProjectBillsLedgerDialog({
  open,
  onOpenChange,
  estimateId,
  dealId,
  projectId,
  projectName = "Project",
  items = [],
  isBudgetOrLocked = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  estimateId: string;
  dealId?: string | null;
  projectId?: string | null;
  projectName?: string;
  items?: Array<{
    id: string;
    description: string;
    category_name?: string | null;
    line_type?: string | null;
    cost_code?: string | null;
    quantity?: number;
    unit_cost?: number;
  }>;
  isBudgetOrLocked?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[96vw] max-w-5xl lg:max-w-6xl max-h-[90vh] overflow-y-auto overflow-x-hidden p-5 sm:p-6 sm:pr-8 flex flex-col gap-4 min-w-0">
        <DialogHeader className="pb-2 border-b border-border/60 shrink-0 pr-6">
          <DialogTitle className="font-display font-bold text-lg flex items-center gap-2 truncate">
            <Receipt className="size-5 text-primary shrink-0" />
            <span className="truncate">{projectName} — Bills & Invoices</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground truncate">
            Complete list of all uploaded receipts, subcontractor invoices, and closing costs.
          </DialogDescription>
        </DialogHeader>

        <div className="pt-1 w-full min-w-0 flex-1">
          <ProjectBillsLedger
            estimateId={estimateId}
            dealId={dealId}
            projectId={projectId}
            projectName={projectName}
            items={items}
            isBudgetOrLocked={isBudgetOrLocked}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
