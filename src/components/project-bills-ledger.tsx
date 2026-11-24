import { usePermissions } from "@/hooks/use-permissions";
import { getBillPayable } from "@/lib/vendor-bill-terms";
import React, { useState, useMemo } from "react";
import { useCompanyVendors } from "@/hooks/use-company-vendors";
import { Link } from "@tanstack/react-router";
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
  Pencil,
  Ban,
  PieChart,
  ChevronDown,
  Calculator,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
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
import { EstimateEditBillDialog } from "@/components/estimate-edit-bill-dialog";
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
    vendor_name?: string | null;
    vendor_id?: string | null;
    quantity?: number;
    unit_cost?: number;
  }>;
  isBudgetOrLocked?: boolean;
  className?: string;
  onNavigate?: () => void;
}

function escapeCsv(val: any): string {
  const str = String(val ?? "").trim();
  if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

type BillItemVendor = {
  vendor_name?: string | null;
  vendor_id?: string | null;
  vendor?: string | null;
};

function isInvoiceReferenceName(name: string, bill: EstimateBill): boolean {
  const normalized = name.trim().toLowerCase();
  const reference = bill.reference?.trim().toLowerCase();
  const documentName = bill.document_name?.replace(/\.[^/.]+$/, "").trim().toLowerCase();
  return Boolean(
    (reference && normalized === reference) ||
    (documentName && normalized === documentName) ||
    /^(?:inv(?:oice)?|bill|receipt)[\s#._-]*[a-z0-9-]+(?:\s*\(\d+\))?$/i.test(name.trim()),
  );
}

function resolveBillPayee(
  bill: EstimateBill,
  item: BillItemVendor | undefined,
  vendorNameMap: Record<string, string>,
): string | null {
  // IDs resolve to a directory name and take precedence over stale imported text.
  const canonicalName =
    (bill.vendor_id && vendorNameMap[bill.vendor_id]) ||
    (item?.vendor_id && vendorNameMap[item.vendor_id]);
  if (canonicalName?.trim()) return canonicalName.trim();

  for (const candidate of [bill.vendor_name, item?.vendor_name, item?.vendor]) {
    const name = candidate?.trim();
    if (
      name &&
      !["unassigned", "unassigned vendor", "no vendor"].includes(name.toLowerCase()) &&
      !isInvoiceReferenceName(name, bill)
    ) return name;
  }
  return null;
}

export function exportBillsToCsv({
  bills,
  itemsMap,
  vendorNameMap = {},
  projectName = "Project",
}: {
  bills: EstimateBill[];
  itemsMap: Map<string, { description: string; category_name?: string | null; cost_code?: string | null } & BillItemVendor>;
  vendorNameMap?: Record<string, string>;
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
    "Total Amount (USD)",
    "Paid Amount (USD)",
    "Payment Status",
    "Document Filename",
    "Notes / Source",
  ];

  const rows = bills.map((b) => {
    const item = itemsMap.get(b.item_id);
    const st = (b.status || "unpaid").toLowerCase();
    const paidAmt =
      st === "paid"
        ? Number(b.amount || 0)
        : st === "partial"
        ? Number(b.paid_amount || 0)
        : 0;

    return [
      b.bill_date ? formatDateUS(b.bill_date, "short") : "",
      resolveBillPayee(b, item, vendorNameMap) || "Unassigned Vendor",
      b.reference || "",
      item?.category_name || "",
      item?.description || (b.item_id ? "General Item" : "Unassigned (Pending Match)"),
      item?.cost_code || "",
      Number(b.amount || 0).toFixed(2),
      paidAmt.toFixed(2),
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

export function ProjectBillsLedger(props: ProjectBillsLedgerProps) {
  const { can, ready } = usePermissions();
  if (!ready) return null;
  if (!can.deal_financials || !can.edit) return <p className="p-4 text-sm text-muted-foreground">Bill ledger access is restricted.</p>;
  return <AuthorizedProjectBillsLedger {...props} />;
}

function AuthorizedProjectBillsLedger({
  estimateId,
  dealId,
  projectId,
  projectName = "Project",
  items = [],
  isBudgetOrLocked = false,
  className = "",
  onNavigate,
}: ProjectBillsLedgerProps) {
  const { bills, isLoading, refetch } = useEstimateBills(estimateId, dealId);
  const { remove, update } = useBillActions(estimateId, dealId);
  const { data: companyVendors = [] } = useCompanyVendors();
  const vendorNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const v of companyVendors) map[v.id] = v.name;
    return map;
  }, [companyVendors]);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "paid" | "unpaid" | "partial" | "void">("all");
  const [vendorFilter, setVendorFilter] = useState<string>("all");
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const [initialBillStatus, setInitialBillStatus] = useState<"partial">();
  const [selectedBillForEdit, setSelectedBillForEdit] = useState<EstimateBill | null>(null);

  const itemsMap = useMemo(() => {
    const map = new Map<string, { description: string; category_name?: string | null; cost_code?: string | null; vendor_name?: string | null; vendor_id?: string | null }>();
    for (const it of items) {
      map.set(it.id, {
        description: it.description,
        category_name: it.category_name,
        cost_code: it.cost_code,
        vendor_name: it.vendor_name,
        vendor_id: it.vendor_id,
      });
    }
    return map;
  }, [items]);

  // Unique vendors for dropdown
  const uniqueVendors = useMemo(() => {
    const vSet = new Set<string>();
    for (const b of bills) {
      const payee = resolveBillPayee(b, itemsMap.get(b.item_id), vendorNameMap);
      if (payee) vSet.add(payee);
    }
    return Array.from(vSet).sort((a, b) => a.localeCompare(b));
  }, [bills, itemsMap, vendorNameMap]);

  // Filtered bills
  const filteredBills = useMemo(() => {
    return bills.filter((b) => {
      const st = (b.status || "unpaid").toLowerCase();

      // Status filter
      if (statusFilter !== "all" && st !== statusFilter) return false;

      // Vendor filter
      const payee = resolveBillPayee(b, itemsMap.get(b.item_id), vendorNameMap);
      if (vendorFilter !== "all" && (payee || "") !== vendorFilter) return false;

      // Search filter
      if (search.trim()) {
        const q = search.toLowerCase();
        const item = itemsMap.get(b.item_id);
        const matchVendor = (payee || "").toLowerCase().includes(q);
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
  }, [bills, statusFilter, vendorFilter, search, itemsMap, vendorNameMap]);

  // Financial totals linked to budget
  const { totalIncurred, paidAmount, unpaidAmount, paidCount, unpaidCount, partialCount, voidCount } = useMemo(() => {
    let incurred = 0;
    let paid = 0;
    let unpaid = 0;
    let pCount = 0;
    let uCount = 0;
    let partials = 0;
    let voids = 0;

    for (const b of bills) {
      const st = (b.status || "unpaid").toLowerCase();
      const amt = Number(b.amount || 0);

      if (st === "void") {
        voids += 1;
        continue; // Void bills do not count toward budget actuals
      }

      incurred += amt;

      const { netPayable } = getBillPayable(amt, b.retainage_pct);

      if (st === "paid") {
        paid += b.paid_amount ?? netPayable;
        pCount += 1;
      } else if (st === "partial") {
        const partialPaid = Math.min(netPayable, Math.max(0, Number(b.paid_amount || 0)));
        paid += partialPaid;
        unpaid += Math.max(0, netPayable - partialPaid);
        partials += 1;
      } else {
        unpaid += netPayable;
        uCount += 1;
      }
    }

    return {
      totalIncurred: incurred,
      paidAmount: paid,
      unpaidAmount: unpaid,
      paidCount: pCount,
      unpaidCount: uCount,
      partialCount: partials,
      voidCount: voids,
    };
  }, [bills]);

  const handleExport = () => {
    exportBillsToCsv({
      bills: filteredBills.length > 0 ? filteredBills : bills,
      itemsMap,
      vendorNameMap,
      projectName,
    });
  };

  const handleSetStatus = async (bill: EstimateBill, newStatus: string) => {
    if (newStatus === "partial") {
      // Open edit modal directly so user can specify the paid amount
      setInitialBillStatus("partial");
      setSelectedBillForEdit(bill);
      return;
    }
    const updatePayload: any = { status: newStatus };
    if (newStatus === "paid") {
      updatePayload.paid_amount = getBillPayable(Number(bill.amount || 0), bill.retainage_pct).netPayable;
    } else if (newStatus === "unpaid" || newStatus === "void") {
      updatePayload.paid_amount = 0;
    }
    if (!(await update(bill.id, updatePayload, bill))) return;
    toast.success(`Bill marked as ${newStatus.toUpperCase()}`);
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
          {estimateId && (
            <Link
              to="/estimates/$estimateId"
              params={{ estimateId }}
              onClick={() => onNavigate?.()}
              className="inline-flex items-center gap-1.5 px-3 h-8 rounded-md border border-primary/40 bg-primary/10 hover:bg-primary/20 text-primary font-mono text-xs font-semibold shadow-2xs transition"
              title="Jump directly to this project's Budget & Estimate"
            >
              <Calculator className="size-3.5" />
              <span>View Budget & Estimate →</span>
            </Link>
          )}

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
          <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground flex items-center justify-between">
            <span>Total Incurred</span>
            {voidCount > 0 && (
              <span className="text-[9px] text-muted-foreground/70 lowercase font-mono">
                ({voidCount} void excluded)
              </span>
            )}
          </div>
          <div className="text-lg font-display font-bold text-foreground mt-0.5 tabular-nums">
            {formatUSD(totalIncurred, { decimals: 0 })}
          </div>
          <div className="text-[11px] font-mono text-muted-foreground mt-0.5">
            {bills.length - voidCount} active {bills.length - voidCount === 1 ? "bill" : "bills"}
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
            {paidCount} paid{partialCount > 0 ? ` + ${partialCount} partial` : ""}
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
            {unpaidCount} unpaid{partialCount > 0 ? ` + balance on partial` : ""}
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
          <SelectTrigger className="h-8 text-xs font-mono w-[140px] bg-card shrink-0">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses ({bills.length})</SelectItem>
            <SelectItem value="unpaid">Unpaid Only ({unpaidCount})</SelectItem>
            <SelectItem value="partial">Partial Only ({partialCount})</SelectItem>
            <SelectItem value="paid">Paid Only ({paidCount})</SelectItem>
            <SelectItem value="void">Void Only ({voidCount})</SelectItem>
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
                  const isVoid = (b.status || "").toLowerCase() === "void";
                  const hasDoc = Boolean(b.document_name || b.document_url || b.storage_path);

                  return (
                    <tr
                      key={b.id}
                      className={`hover:bg-muted/25 transition ${
                        isVoid ? "opacity-60 bg-muted/10 hover:opacity-80" : ""
                      }`}
                    >
                      {/* Date */}
                      <td className="py-2.5 px-3 font-mono text-muted-foreground whitespace-nowrap">
                        {b.bill_date ? formatDateUS(b.bill_date, "short") : "—"}
                      </td>

                      {/* Vendor */}
                      <td className="py-2.5 px-3 font-medium text-foreground">
                        <div className="flex items-center gap-1.5">
                          <Building2 className="size-3 text-muted-foreground/60 shrink-0" />
                          {(() => {
                            const vName = resolveBillPayee(b, item, vendorNameMap);
                            return (
                              <span className="truncate max-w-[150px]" title={vName || "Unassigned"}>
                                {vName || <span className="text-muted-foreground italic">Unassigned</span>}
                              </span>
                            );
                          })()}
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
                          {b.item_id ? (
                            <Link
                              to="/estimates/$estimateId"
                              params={{ estimateId }}
                              hash={`item-${b.item_id}`}
                              onClick={() => onNavigate?.()}
                              className="font-medium text-foreground hover:text-primary transition group inline-flex items-center gap-1 max-w-full"
                              title="Click to view and highlight this line item in the project budget"
                            >
                              <span className="truncate group-hover:underline">
                                {item?.description || "Line Item"}
                              </span>
                              <ExternalLink className="size-2.5 opacity-50 group-hover:opacity-100 group-hover:text-primary shrink-0 transition" />
                            </Link>
                          ) : (
                            <p className="font-medium text-foreground truncate" title="Unassigned — pending line match">
                              <span className="text-amber-500 font-semibold italic inline-flex items-center gap-1">
                                <Clock className="size-3 shrink-0" /> Unassigned (Pending Match)
                              </span>
                            </p>
                          )}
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

                      {/* Status Dropdown Menu */}
                      <td className="py-2.5 px-3 text-center">
                        {(() => {
                          const st = (b.status || "unpaid").toLowerCase();
                          const isPaid = st === "paid";
                          const isPartial = st === "partial";
                          const isVoid = st === "void";
                          const isCommitted = st === "committed" || st === "po" || st === "subcontract";

                          return (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <button
                                  type="button"
                                  title="Change payment status (Paid, Partial, Committed PO, Unpaid, Void)"
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold transition cursor-pointer border ${
                                    isPaid
                                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/25"
                                      : isCommitted
                                      ? "bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/30 hover:bg-purple-500/25"
                                      : isPartial
                                      ? "bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30 hover:bg-sky-500/25"
                                      : isVoid
                                      ? "bg-muted/80 text-muted-foreground border-border/80 hover:bg-muted line-through"
                                      : "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30 hover:bg-amber-500/25"
                                  }`}
                                >
                                  {isPaid ? (
                                    <CheckCircle2 className="size-2.5" />
                                  ) : isCommitted ? (
                                    <FileText className="size-2.5" />
                                  ) : isPartial ? (
                                    <PieChart className="size-2.5" />
                                  ) : isVoid ? (
                                    <Ban className="size-2.5" />
                                  ) : (
                                    <Clock className="size-2.5" />
                                  )}
                                  <span>
                                    {isPaid
                                      ? "PAID"
                                      : isCommitted
                                      ? "COMMITTED PO"
                                      : isPartial
                                      ? `PARTIAL (${formatUSD(Number(b.paid_amount || 0), { decimals: 0 })})`
                                      : isVoid
                                      ? "VOID"
                                      : "UNPAID"}
                                  </span>
                                  <ChevronDown className="size-2 opacity-60 ml-0.5" />
                                </button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="center" className="min-w-[170px] text-xs font-mono">
                                <DropdownMenuItem
                                  onClick={() => handleSetStatus(b, "paid")}
                                  className="gap-2 cursor-pointer"
                                >
                                  <CheckCircle2 className="size-3.5 text-emerald-500" />
                                  <span>Paid in Full</span>
                                </DropdownMenuItem>

                                <DropdownMenuItem
                                  onClick={() => handleSetStatus(b, "partial")}
                                  className="gap-2 cursor-pointer"
                                >
                                  <PieChart className="size-3.5 text-sky-500" />
                                  <span>Partial Payment…</span>
                                </DropdownMenuItem>

                                <DropdownMenuItem
                                  onClick={() => handleSetStatus(b, "committed")}
                                  className="gap-2 cursor-pointer"
                                >
                                  <FileText className="size-3.5 text-purple-500" />
                                  <span>Committed (PO / Subcontract)</span>
                                </DropdownMenuItem>

                                <DropdownMenuItem
                                  onClick={() => handleSetStatus(b, "unpaid")}
                                  className="gap-2 cursor-pointer"
                                >
                                  <Clock className="size-3.5 text-amber-500" />
                                  <span>Unpaid / Outstanding</span>
                                </DropdownMenuItem>

                                <DropdownMenuSeparator />

                                <DropdownMenuItem
                                  onClick={() => handleSetStatus(b, "void")}
                                  className="gap-2 text-rose-500 focus:text-rose-500 cursor-pointer"
                                >
                                  <Ban className="size-3.5 text-rose-500" />
                                  <span>Void (Exclude from Budget)</span>
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          );
                        })()}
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
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setSelectedBillForEdit(b)}
                            title="Edit bill details (amount, vendor, reference, date, cost line)"
                            className="inline-flex items-center justify-center size-6 rounded text-muted-foreground hover:text-primary hover:bg-primary/10 transition cursor-pointer"
                          >
                            <Pencil className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(b)}
                            title="Delete / Unlink bill"
                            className="inline-flex items-center justify-center size-6 rounded text-muted-foreground hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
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

      {/* Edit Bill Modal */}
      <EstimateEditBillDialog
        bill={selectedBillForEdit}
        initialStatus={initialBillStatus}
        open={!!selectedBillForEdit}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setSelectedBillForEdit(null);
            setInitialBillStatus(undefined);
          }
        }}
        estimateId={estimateId}
        dealId={dealId}
        items={items as any}
        onUpdated={() => {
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
            onNavigate={() => onOpenChange(false)}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
