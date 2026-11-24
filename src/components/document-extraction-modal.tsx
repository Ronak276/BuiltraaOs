import { documentAddressesMatch } from "@/lib/document-posting";
import { confirm } from "@/components/confirm-dialog";
import { isFundingNoticeName, type FundingNotice } from "@/lib/funding-notice";
import React, { useEffect, useState, useMemo } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  Sparkles,
  FileText,
  DollarSign,
  Layers,
  CheckCircle2,
  Loader2,
  Trash2,
  Plus,
  ArrowRight,
  ExternalLink,
  AlertTriangle,
  Building2,
  Calendar,
  Hash,
  ShieldAlert,
  RefreshCw,
  Paperclip,
  Target,
  Search,
  Check,
  ChevronDown,
  Clock,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  extractDocumentDataWithGeminiPro,
  getStoredExtraction,
  saveStoredExtraction,
  postExtractedLinesToEstimate,
  postExtractedLinesToProjectActuals,
  attachDocumentAsInlineBillToEstimate,
  CSI_COST_CODES,
  type ExtractedFinancialLine,
  type ExtractedDocumentData,
} from "@/lib/document-extraction.functions";
import { classifyDocumentLine } from "@/lib/document-rules-engine";
import {
  SpineCategory,
  SPINE_CATEGORIES,
  EXCLUDED_CATEGORIES,
  getSpineCategory,
  getAllSubcategories,
  findCostCodeForSubcategory,
  cleanSubcategoryLabel,
} from "@/lib/cost-categories";
import { LAUNCH_FLAGS } from "@/lib/feature-flags";
import { useNavigate } from "@tanstack/react-router";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export type EstimateItemSummary = {
  id: string;
  description: string;
  category_name?: string | null;
  line_type?: string | null;
  cost_code?: string | null;
  quantity?: number | null;
  unit_cost?: number | null;
};

export function SearchableEstimateSelector({
  value,
  onChange,
  items,
  className,
}: {
  value: string;
  onChange: (id: string, matchedItem?: EstimateItemSummary) => void;
  items: EstimateItemSummary[];
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const selectedItem = items.find((it) => it.id === value);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((it) => {
      const desc = (it.description || "").toLowerCase();
      const cat = (it.category_name || it.line_type || "").toLowerCase();
      const code = (it.cost_code || "").toLowerCase();
      return desc.includes(q) || cat.includes(q) || code.includes(q);
    });
  }, [items, search]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "w-full h-8 rounded-lg bg-card border border-border px-2 text-xs font-mono text-left flex items-center justify-between gap-1.5 focus:outline-none focus:ring-1 focus:ring-primary truncate transition hover:border-primary/50",
            className
          )}
        >
          <div className="flex items-center gap-1.5 truncate">
            {value === "UNASSIGNED" ? (
              <span className="text-amber-500 font-semibold truncate flex items-center gap-1">
                <Clock className="size-3 shrink-0" /> (Unassigned / Pending Line Match)
              </span>
            ) : value === "NEW" || !selectedItem ? (
              <span className="text-primary font-semibold truncate flex items-center gap-1">
                <Plus className="size-3 shrink-0" /> + Create New Estimate Cost Line Item
              </span>
            ) : (
              <span className="text-foreground truncate flex items-center gap-1.5">
                <span className="font-bold text-emerald-500 shrink-0">
                  [{selectedItem.cost_code || "EST"}]
                </span>
                <span className="font-medium truncate">{selectedItem.description}</span>
                <span className="text-muted-foreground text-[10px] shrink-0">
                  ({cleanSubcategoryLabel(selectedItem.category_name || selectedItem.line_type || "Cost Line")})
                </span>
              </span>
            )}
          </div>
          <ChevronDown className="size-3.5 text-muted-foreground shrink-0 opacity-60" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={4}
        onOpenAutoFocus={(e) => {
          // Prevent Radix Dialog focus trap from blocking focus inside the Popover
          e.preventDefault();
        }}
        className="w-[320px] sm:w-[420px] p-2 bg-card border border-border rounded-xl shadow-2xl z-[100] text-xs space-y-2 max-h-[320px] flex flex-col pointer-events-auto"
      >
        <div className="relative">
          <Search className="size-3.5 absolute left-2.5 top-2.5 text-muted-foreground pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Type 'paint', 'ex', code to filter..."
            className="w-full h-8 pl-8 pr-2 text-xs font-mono bg-muted/50 border border-border rounded-md text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            autoFocus
          />
        </div>

        <div className="overflow-y-auto max-h-[220px] space-y-1 pr-1 scrollbar-thin">
          <button
            type="button"
            onClick={() => {
              onChange("NEW");
              setOpen(false);
            }}
            className={cn(
              "w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between text-xs transition",
              value === "NEW" ? "bg-primary/15 text-primary font-bold" : "hover:bg-muted/50 text-foreground"
            )}
          >
            <span className="flex items-center gap-1.5 font-semibold">
              <Plus className="size-3.5 text-primary" /> + Create New Estimate Cost Line for this Bill
            </span>
            {value === "NEW" && <Check className="size-3.5 text-primary" />}
          </button>

          <button
            type="button"
            onClick={() => {
              onChange("UNASSIGNED");
              setOpen(false);
            }}
            className={cn(
              "w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between text-xs transition",
              value === "UNASSIGNED" ? "bg-amber-500/15 text-amber-500 font-bold" : "hover:bg-muted/50 text-foreground"
            )}
          >
            <span className="flex items-center gap-1.5 font-semibold">
              <Clock className="size-3.5 text-amber-500" /> Unassigned / Pending Line Match
            </span>
            {value === "UNASSIGNED" && <Check className="size-3.5 text-amber-500" />}
          </button>

          {filtered.length > 0 ? (
            <div className="pt-1 border-t border-border/50 space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground px-2 py-0.5">
                Existing Estimate Lines ({filtered.length}):
              </div>
              {filtered.map((estItem) => {
                const isSelected = value === estItem.id;
                const budgetAmt =
                  estItem.quantity && estItem.unit_cost
                    ? estItem.quantity * estItem.unit_cost
                    : null;

                return (
                  <button
                    key={estItem.id}
                    type="button"
                    onClick={() => {
                      onChange(estItem.id, estItem);
                      setOpen(false);
                    }}
                    className={cn(
                      "w-full text-left px-2.5 py-1.5 rounded-lg flex items-start justify-between gap-2 text-xs transition",
                      isSelected
                        ? "bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-semibold"
                        : "hover:bg-muted/50 text-foreground"
                    )}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5 truncate">
                        <span className="font-mono font-bold text-[10px] text-primary shrink-0">
                          [{estItem.cost_code || "EST"}]
                        </span>
                        <span className="font-medium truncate text-foreground">
                          {estItem.description}
                        </span>
                      </div>
                      <div className="text-[10px] text-muted-foreground flex items-center gap-2">
                        <span>{cleanSubcategoryLabel(estItem.category_name || estItem.line_type || "Cost Line")}</span>
                        {budgetAmt !== null && (
                          <span className="font-mono text-foreground/80">
                            Budget: ${budgetAmt.toLocaleString()}
                          </span>
                        )}
                      </div>
                    </div>
                    {isSelected && <Check className="size-3.5 text-emerald-400 shrink-0 mt-0.5" />}
                  </button>
                );
              })}
            </div>
          ) : items.length > 0 ? (
            <div className="p-3 text-center text-muted-foreground text-xs font-mono">
              No matching estimate line for "{search}"
            </div>
          ) : (
            <div className="p-3 text-center text-muted-foreground text-xs">
              No existing estimate lines found. Will create a new line upon posting.
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  docName: string;
  docId: string;
  docUrl?: string;
  storagePath?: string;
  dealId?: string;
  projectId?: string;
  category?: string;
  onSuccess?: () => void;
};

export function DocumentExtractionModal({
  open,
  onOpenChange,
  docName,
  docId,
  docUrl,
  storagePath,
  dealId = "",
  projectId,
  category,
  onSuccess,
}: Props) {
  const navigate = useNavigate();
  const [fundingNotice, setFundingNotice] = useState<FundingNotice | null>(null);
  const [savingNotice, setSavingNotice] = useState(false);
  const noticeDocument = Boolean(fundingNotice) || isFundingNoticeName(docName);
  const confirmNotice = async () => {
    if (!fundingNotice?.drawNumber || !fundingNotice.amount || !fundingNotice.date || !dealId) return;
    setSavingNotice(true);
    try {
      const { error } = await supabase.rpc("record_draw_funding_notice", {
        deal_key: dealId, draw_number_arg: fundingNotice.drawNumber,
        document_key_arg: storagePath || docId || docName,
        paid_amount_arg: fundingNotice.amount, paid_date_arg: fundingNotice.date,
        reference_arg: fundingNotice.reference?.trim() || docName,
      });
      if (error) throw new Error(error.message);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["project"] }),
        qc.invalidateQueries({ queryKey: ["finance-deal", dealId] }),
        qc.invalidateQueries({ queryKey: ["finance-portfolio"] }),
      ]);
      toast.success("Funding notice recorded in the draw and payments ledger");
      onSuccess?.();
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not record funding notice.");
    } finally {
      setSavingNotice(false);
    }
  };
  const [items, setItems] = useState<ExtractedFinancialLine[]>([]);
  const [targetDestination, setTargetDestination] = useState<"project" | "estimate">(
    projectId ? "project" : "estimate"
  );
  const [docMeta, setDocMeta] = useState<{
    detectedType?: string;
    vendor: string | null;
    propertyAddress?: string | null;
    docDate: string | null;
    docNumber: string | null;
    subtotal: number | null;
    tax: number | null;
    discount: number | null;
    freight: number | null;
    grandTotal: number | null;
    blueprintSpecs?: any;
    contractSpecs?: any;
    customFields?: Array<{ key: string; value: string }>;
    isRelevant?: boolean;
    irrelevanceReason?: string | null;
  }>({
    detectedType: undefined,
    vendor: null,
    propertyAddress: null,
    docDate: null,
    docNumber: null,
    subtotal: null,
    tax: null,
    discount: null,
    freight: null,
    grandTotal: null,
    blueprintSpecs: null,
    contractSpecs: null,
    customFields: [],
    isRelevant: true,
    irrelevanceReason: null,
  });
  const [agreement, setAgreement] = useState<{ name: string; email: string } | null>(null);
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isPosting, setIsPosting] = useState(false);
  const qc = useQueryClient();
  const matchedNoticeDraw = useQuery({
    queryKey: ["funding-notice-match", dealId, fundingNotice?.drawNumber],
    enabled: open && noticeDocument && Boolean(dealId) && Number.isInteger(fundingNotice?.drawNumber) && Number(fundingNotice?.drawNumber) > 0,
    queryFn: async () => {
      const { data: funding, error: fundingError } = await supabase.from("project_funding")
        .select("id").eq("deal_id", dealId).in("mode", ["loan", "lender"]).maybeSingle();
      if (fundingError) throw new Error(fundingError.message);
      if (!funding) return null;
      const { data, error } = await supabase.from("funding_draws")
        .select("description, amount_requested, amount_funded").eq("funding_id", funding.id)
        .eq("draw_number", fundingNotice!.drawNumber!).limit(2);
      if (error) throw new Error(error.message);
      return data.length === 1 ? data[0] : null;
    },
  });

  // Query existing estimate items for this deal so users can select and attach bills inline
  const { data: existingEstimate } = useQuery({
    queryKey: ["deal-estimate-items", dealId],
    queryFn: async () => {
      if (!dealId) return null;
      const { data: est } = await supabase
        .from("estimates")
        .select("id, name")
        .eq("deal_id", dealId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const estId = est?.id;
      if (!estId) return null;

      const { data: estItems } = await supabase
        .from("estimate_items")
        .select("id, description, category_name, line_type, quantity, unit_cost")
        .eq("estimate_id", estId)
        .order("created_at", { ascending: true });

      const parsedItems: EstimateItemSummary[] = ((estItems || []) as Array<{
        id: string;
        description: string;
        category_name?: string | null;
        line_type?: string | null;
        quantity?: number | null;
        unit_cost?: number | null;
      }>).map((it) => {
        const codeMatch = (it.description || "").match(/^\[([a-zA-Z0-9_-]+)\]/);
        return {
          id: it.id,
          description: it.description,
          category_name: it.category_name,
          line_type: it.line_type,
          cost_code: codeMatch ? codeMatch[1] : null,
          quantity: it.quantity,
          unit_cost: it.unit_cost,
        };
      });

      return { estimateId: estId, items: parsedItems };
    },
    enabled: !!dealId && open,
  });
  const existingEstimateItems: EstimateItemSummary[] = existingEstimate?.items || [];

  const { data: destinationAddress, isFetching: checkingDestination } = useQuery({
    queryKey: ["document-posting-address", dealId, projectId, targetDestination],
    queryFn: async () => {
      if (targetDestination === "project" && projectId) {
        const { data, error } = await supabase.from("projects").select("*").eq("id", projectId).maybeSingle();
        if (error) throw error;
        const address = (data as { address?: string | null } | null)?.address;
        if (address?.trim()) return address;
      }
      if (!dealId) return null;
      const { data, error } = await supabase.from("deals").select("address").eq("id", dealId).maybeSingle();
      if (error) throw error;
      return data?.address ?? null;
    },
    enabled: !!(dealId || projectId) && open,
  });

  const dealAddress = destinationAddress?.trim() ?? "";
  const docAddress = (docMeta.propertyAddress || "").trim();
  const hasAddressMismatch = Boolean(
    dealAddress &&
    docAddress &&
    !documentAddressesMatch(dealAddress, docAddress)
  );

  // Direct Inline Bill Attachment States
  const confirmDealDestination = async () => {
    if (!docAddress) return true;
    if (checkingDestination) {
      toast.error("Wait for the destination address to load, then try again.");
      return false;
    }
    if (dealAddress && !hasAddressMismatch) return true;
    const destination = dealAddress ? `"${dealAddress}"` : "the open deal or project";
    return confirm({
      title: "Confirm posting destination",
      description: `The document lists "${docAddress}". Posting would use ${destination}. Cancel to open the correct deal or project before posting.`,
      confirmLabel: "Post to this destination",
    });
  };

  const isInvoice = docMeta.detectedType === "VENDOR_INVOICE" || /\b(invoice|bill|receipt)\b/i.test(docName);
  const [directTargetItemId, setDirectTargetItemId] = useState<string>("NEW");
  const [directAmount, setDirectAmount] = useState<string>("");
  const [directVendor, setDirectVendor] = useState<string>("");
  const [directDocNumber, setDirectDocNumber] = useState<string>("");
  const [directDocDate, setDirectDocDate] = useState<string>("");
  const [directCostCode, setDirectCostCode] = useState<string>("");
  const [isAttachingDirect, setIsAttachingDirect] = useState(false);
  const [hasManuallyEditedDirect, setHasManuallyEditedDirect] = useState(false);
  const [overrideIrrelevantMode, setOverrideIrrelevantMode] = useState(false);

  useEffect(() => {
    if (!hasManuallyEditedDirect) {
      if (docMeta.vendor && !directVendor) {
        setDirectVendor(docMeta.vendor);
      }
      if (docMeta.docNumber && !directDocNumber) {
        setDirectDocNumber(docMeta.docNumber);
      }
      if (docMeta.docDate && !directDocDate) {
        setDirectDocDate(docMeta.docDate);
      }
      const initialAmt = isInvoice ? docMeta.grandTotal :
        docMeta.grandTotal ??
        docMeta.subtotal ??
        (items.length > 0 ? items.reduce((s, it) => s + (it.total || 0), 0) : null);
      if (initialAmt && (!directAmount || directAmount === "0")) {
        setDirectAmount(initialAmt.toFixed(2));
      }
    }
  }, [docMeta, items, hasManuallyEditedDirect]);

  // Auto-match target estimate item when existing items load
  useEffect(() => {
    if (existingEstimateItems.length > 0 && directTargetItemId === "NEW") {
      const docStr = `${docName} ${docMeta.vendor || ""} ${items[0]?.description || ""}`.toLowerCase();
      const matched = existingEstimateItems.find((e) => {
        const eDesc = (e.description || "").toLowerCase();
        const eCat = (e.category_name || e.line_type || "").toLowerCase();
        if (/paint/i.test(docStr) && (/paint/i.test(eDesc) || /paint/i.test(eCat))) return true;
        if (/drywall/i.test(docStr) && (/drywall/i.test(eDesc) || /drywall/i.test(eCat))) return true;
        if (/fram|lumber/i.test(docStr) && (/fram|lumber/i.test(eDesc) || /fram|lumber/i.test(eCat))) return true;
        if (/electric/i.test(docStr) && (/electric/i.test(eDesc) || /electric/i.test(eCat))) return true;
        if (/plumb/i.test(docStr) && (/plumb/i.test(eDesc) || /plumb/i.test(eCat))) return true;
        if (/alta|title|closing|escrow/i.test(docStr) && (/acq|purchase|title|escrow/i.test(eDesc) || /acq/i.test(eCat))) return true;
        return false;
      });
      if (matched) {
        setDirectTargetItemId(matched.id);
      }
    }
  }, [existingEstimateItems, docName, docMeta, items]);

  const handleDirectAttachBill = async (
    customItemId?: string,
    customAmount?: number | null,
    customDesc?: string,
    customSpineCat?: SpineCategory,
    customSubcat?: string,
    customCostCode?: string
  ) => {
    if (noticeDocument) return;
    const targetId = customItemId || directTargetItemId;
    const rawAmt = customAmount != null ? customAmount : parseFloat(directAmount.replace(/[^0-9.-]/g, ""));
    const finalAmt = isNaN(rawAmt) ? 0 : rawAmt;

    if (!Number.isFinite(finalAmt) || finalAmt <= 0) {
      toast.error("Please enter a valid bill amount greater than $0");
      return;
    }

    if (isInvoice && docMeta.grandTotal != null
      && Math.round(finalAmt * 100) !== Math.round(docMeta.grandTotal * 100)) {
      toast.error("Attach the full invoice total here, or post matching split lines from the review.");
      return;
    }
    setIsAttachingDirect(true);
    try {
      if (!(await confirmDealDestination())) return;
      const res = await attachDocumentAsInlineBillToEstimate({
        dealId,
        targetEstimateItemId: targetId,
        docName,
        docUrl,
        storagePath,
        vendor: directVendor || docMeta.vendor,
        docNumber: directDocNumber || docMeta.docNumber,
        docDate: directDocDate || docMeta.docDate,
        amount: finalAmt,
        notes: `Foreman attached inline from ${docName}`,
        newItemDescription: customDesc || docName.replace(/\.[^/.]+$/, "").replace(/[_-]/g, " "),
        spineCategory: customSpineCat,
        subcategory: customSubcat,
        costCode: customCostCode || (directCostCode.trim() || undefined),
      });

      qc.invalidateQueries({ queryKey: ["estimate-bills"] });
      qc.invalidateQueries({ queryKey: ["deal_uw_estimate", dealId] });
      qc.invalidateQueries({ queryKey: ["deal-activities", dealId] });
      qc.invalidateQueries({ queryKey: ["deal-activity-estimate-bills", dealId] });
      qc.invalidateQueries({ queryKey: ["deal-estimate-items", dealId] });
      qc.invalidateQueries({ queryKey: ["deal-documents", dealId] });
      qc.invalidateQueries({ queryKey: ["deal-document-attached-bills", dealId] });
      qc.invalidateQueries({ queryKey: ["deal", dealId] });

      toast.success(
        `✨ Attached "${docName}" ($${finalAmt.toLocaleString("en-US", { minimumFractionDigits: 2 })}) inline to ${res.targetDescription}!`,
        {
          action: {
            label: "View Estimate →",
            onClick: () =>
              navigate({
                to: "/estimates/$estimateId",
                params: { estimateId: res.estimateId },
              }),
          },
        }
      );

      onOpenChange(false);
      if (onSuccess) onSuccess();
    } catch (err: any) {
      toast.error(err instanceof Error ? err.message : "Failed to attach bill");
    } finally {
      setIsAttachingDirect(false);
    }
  };

  const normalizeItems = (
    raw: ExtractedFinancialLine[],
    estItems: Array<{ id: string; description: string; category_name?: string | null; line_type?: string | null }>
  ): ExtractedFinancialLine[] => {
    return raw.map((item) => {
      let targetId = item.targetEstimateItemId;
      if (!targetId && estItems.length > 0) {
        const itemDesc = (item.description || "").toLowerCase();
        const matched = estItems.find((e) => {
          const eDesc = (e.description || "").toLowerCase();
          const eCat = (e.category_name || e.line_type || "").toLowerCase();
          if (/paint/i.test(itemDesc) && (/paint/i.test(eDesc) || /paint/i.test(eCat))) return true;
          if (/drywall/i.test(itemDesc) && (/drywall/i.test(eDesc) || /drywall/i.test(eCat))) return true;
          if (/fram|lumber/i.test(itemDesc) && (/fram|lumber/i.test(eDesc) || /fram|lumber/i.test(eCat))) return true;
          if (/electric/i.test(itemDesc) && (/electric/i.test(eDesc) || /electric/i.test(eCat))) return true;
          if (/plumb/i.test(itemDesc) && (/plumb/i.test(eDesc) || /plumb/i.test(eCat))) return true;
          return itemDesc.length > 3 && (eDesc.includes(itemDesc) || itemDesc.includes(eDesc));
        });
        if (matched) {
          targetId = matched.id;
        }
      }

      return {
        ...item,
        targetEstimateItemId: targetId || "NEW",
        attachAsBill: item.attachAsBill !== false,
      };
    });
  };

  useEffect(() => {
    if (projectId) setTargetDestination("project");
    else setTargetDestination("estimate");

    if (open && (docId || docName)) {
      // 1. Check if we already have auto-extracted data in cache (instant load)
      const cached = getStoredExtraction(docId || storagePath || docName);
      const isFinancialName = (docName || storagePath || "").toLowerCase().match(/(invoice|bill|receipt|paint|drywall|draw|signature|voyager|finish|supply|contractor)/i);

      setAgreement(cached?.customerAgreement ?? null);
      setFundingNotice(cached?.fundingNotice ?? null);
      if (cached && !isFundingNoticeName(docName) && (cached.isRelevant !== false && cached.items && cached.items.length > 0)) {
        setItems(normalizeItems(cached.items || [], existingEstimateItems));
        setDocMeta({
          detectedType: cached.detectedType,
          vendor: cached.vendor,
          propertyAddress: cached.propertyAddress ?? null,
          docDate: cached.docDate,
          docNumber: cached.docNumber,
          subtotal: cached.subtotal ?? null,
          tax: cached.taxPct ?? null,
          discount: cached.discount ?? null,
          freight: cached.freight ?? null,
          grandTotal: cached.grandTotal ?? null,
          blueprintSpecs: cached.blueprintSpecs,
          contractSpecs: cached.contractSpecs,
          customFields: cached.customFields || [],
          isRelevant: true,
          irrelevanceReason: null,
        });
        setIsExtracting(false);
      } else if (cached && (cached.fundingNotice || cached.customerAgreement || !isFinancialName) && cached.isRelevant === false) {
        setItems([]);
        setDocMeta({
          detectedType: cached.detectedType,
          vendor: cached.vendor,
          propertyAddress: cached.propertyAddress ?? null,
          docDate: cached.docDate,
          docNumber: cached.docNumber,
          subtotal: cached.subtotal ?? null,
          tax: cached.taxPct ?? null,
          discount: cached.discount ?? null,
          freight: cached.freight ?? null,
          grandTotal: cached.grandTotal ?? null,
          blueprintSpecs: cached.blueprintSpecs,
          contractSpecs: cached.contractSpecs,
          customFields: cached.customFields || [],
          isRelevant: false,
          irrelevanceReason: cached.irrelevanceReason,
        });
        setIsExtracting(false);
      } else {
        // 2. Not cached or invalid financial cache: run fresh extraction
        handleRunExtraction();
      }
    }
  }, [open, docId, docName, projectId]);

  const handleRunExtraction = async (forceRefresh = false) => {
    setIsExtracting(true);
    try {
      const data = await extractDocumentDataWithGeminiPro({
        docName,
        docId,
        docUrl,
        storagePath,
        docCategory: category,
      });

      setAgreement(data.customerAgreement ?? null);
      setFundingNotice(data.fundingNotice ?? null);
      saveStoredExtraction(docId || docName, data, docName);
      setItems(
        data.isRelevant === false
          ? []
          : normalizeItems(data.items || [], existingEstimateItems)
      );
      setDocMeta({
        detectedType: data.detectedType,
        vendor: data.vendor,
        propertyAddress: data.propertyAddress ?? null,
        docDate: data.docDate,
        docNumber: data.docNumber,
        subtotal: data.subtotal ?? null,
        tax: data.taxPct ?? null,
        discount: data.discount ?? null,
        freight: data.freight ?? null,
        grandTotal: data.grandTotal ?? null,
        blueprintSpecs: data.blueprintSpecs,
        contractSpecs: data.contractSpecs,
        customFields: data.customFields || [],
        isRelevant: data.isRelevant,
        irrelevanceReason: data.irrelevanceReason,
      });
      if (forceRefresh) {
        toast.success("Document re-extracted");
      }
    } catch (err) {
      toast.error("Failed to extract line items from document.");
    } finally {
      setIsExtracting(false);
    }
  };

  const updateItem = (
    index: number,
    field: keyof ExtractedFinancialLine,
    val: any
  ) => {
    setItems((prev) => {
      const next = [...prev];
      const item = { ...next[index], [field]: val };
      if (field === "quantity" || field === "unitCost" || field === "description") {
        const q = item.quantity || 0;
        const uc = item.unitCost != null ? item.unitCost : 0;
        item.total = q * uc;
        const recheck = classifyDocumentLine(
          item.description || "",
          (docMeta.detectedType as any) || "ALTA_SETTLEMENT",
          item.total,
          docMeta.vendor
        );
        item.confidence = recheck.confidence;
        item.needsReview = recheck.needsReview;
        item.auditNote = recheck.auditNote || null;
      }
      next[index] = item;
      return next;
    });
  };

  const deleteItem = (index: number) => {
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  const addItem = () => {
    setItems((prev) => [
      ...prev,
      {
        id: `ext_custom_${Date.now()}`,
        description: "New invoice line",
        spineCategory: "CON",
        subcategory: "Finishes",
        costCode: "09-9000",
        categoryName: "Finishes",
        quantity: 1,
        unit: "ea",
        unitCost: 0,
        total: 0,
        confidence: 1.0,
        needsReview: false,
        pageNum: 1,
        targetEstimateItemId: "NEW",
        attachAsBill: true,
      },
    ]);
  };

  const handleConfirmPost = async () => {
    if (noticeDocument) return;
    if (items.length === 0) {
      toast.error("Please add at least one line item to post.");
      return;
    }
    if (isInvoice && docMeta.grandTotal == null) {
      toast.error("Verify the total on the original invoice and enter it in Attach Bill.");
      return;
    }
    setIsPosting(true);
    try {
      if (!(await confirmDealDestination())) return;
      const expectedInvoiceTotal = isInvoice ? docMeta.grandTotal ?? undefined : undefined;
      if (targetDestination === "project" && projectId) {
        const res = await postExtractedLinesToProjectActuals({
          projectId,
          dealId: dealId || null,
          docId,
          docName,
          storagePath,
          vendor: docMeta.vendor,
          invoiceNumber: docMeta.docNumber,
          docDate: docMeta.docDate,
          lines: items,
          expectedInvoiceTotal,
        });

        toast.success(`Posted ${res.postedCount} items to Project Actuals (The Build Sheet)!`);
      } else {
        const result = await postExtractedLinesToEstimate({
          dealId,
          docId,
          docName,
          docUrl,
          storagePath,
          vendor: docMeta.vendor,
          docNumber: docMeta.docNumber,
          docDate: docMeta.docDate,
          lines: items,
          taxPct: docMeta.tax,
          expectedInvoiceTotal,
        });

        qc.invalidateQueries({ queryKey: ["estimate-bills"] });
        qc.invalidateQueries({ queryKey: ["deal_uw_estimate", dealId] });
        qc.invalidateQueries({ queryKey: ["deal-activities", dealId] });
        qc.invalidateQueries({ queryKey: ["deal-activity-estimate-bills", dealId] });
        qc.invalidateQueries({ queryKey: ["deal-estimate-items", dealId] });
        qc.invalidateQueries({ queryKey: ["deal-documents", dealId] });
        qc.invalidateQueries({ queryKey: ["deal-document-attached-bills", dealId] });
        qc.invalidateQueries({ queryKey: ["deal", dealId] });

        toast.success(
          `Posted ${result.postedCount} line(s) with ${result.attachedBillsCount} inline bill(s) attached to Estimate!`,
          {
            action: {
              label: "View Estimate →",
              onClick: () =>
                navigate({
                  to: "/estimates/$estimateId",
                  params: { estimateId: result.estimateId },
                }),
            },
          }
        );
      }

      onOpenChange(false);
      if (onSuccess) onSuccess();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Posting failed.";
      toast.error(msg);
    } finally {
      setIsPosting(false);
    }
  };

  const totalSum = items
    .filter((x) => !x.isExcluded)
    .reduce((acc, it) => {
      const rawVal = it.total != null ? it.total : (it.quantity && it.unitCost ? it.quantity * it.unitCost : 0);
      const num = typeof rawVal === "number" ? rawVal : parseFloat(String(rawVal).replace(/[^0-9.-]/g, ""));
      return acc + (isNaN(num) ? 0 : num);
    }, 0);

  const taxPct = docMeta.tax != null ? Number(docMeta.tax) : 0;
  const taxAmount = (totalSum * taxPct) / 100;
  const computedGrandTotal = docMeta.grandTotal != null ? docMeta.grandTotal : (totalSum + taxAmount);

  const formatMoney = (n: number | null) => {
    if (n == null) return "N/A";
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 2,
    }).format(n);
  };

  const spineOrder: SpineCategory[] = ["ACQ", "PRE", "CON", "FIN", "HOLD", "DIS"];
  const [queueFilter, setQueueFilter] = useState<"ALL" | "REVIEW" | "HIGH_CONFIDENCE" | "EXCLUDED">("ALL");

  const needsReviewCount = items.filter((i) => i.needsReview).length;
  const highConfidenceCount = items.filter((i) => !i.needsReview && !i.isExcluded && (i.confidence == null || i.confidence >= 0.85)).length;
  const excludedCount = items.filter((i) => i.isExcluded).length;

  const filteredItems = items.filter((it) => {
    if (queueFilter === "REVIEW") return it.needsReview;
    if (queueFilter === "HIGH_CONFIDENCE") return !it.needsReview && !it.isExcluded && (it.confidence == null || it.confidence >= 0.85);
    if (queueFilter === "EXCLUDED") return it.isExcluded;
    return true;
  });

  const handleApproveLine = (index: number) => {
    setItems((prev) => {
      const next = [...prev];
      next[index] = {
        ...next[index],
        needsReview: false,
        auditNote: "Human-verified by developer in Review Queue",
      };
      return next;
    });
    toast.success("Line item approved!");
  };

  const handleApproveAllHighConfidence = () => {
    setItems((prev) =>
      prev.map((it) =>
        !it.isExcluded && (it.confidence == null || it.confidence >= 0.85)
          ? { ...it, needsReview: false, auditNote: `Auto-verified by Document Rules Engine (${Math.round((it.confidence ?? 0.95) * 100)}% confidence)` }
          : it
      )
    );
    toast.success(`Approved all ${highConfidenceCount} high-confidence lines!`);
  };

  if (noticeDocument) return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Review funding notice</DialogTitle>
          <DialogDescription>Confirm the lender draw and disbursement to record a received payment.</DialogDescription>
        </DialogHeader>
        {isExtracting ? <p>Reading funding notice…</p> : (
          <div className="grid gap-3">
            {!dealId && <p>Open this notice from its linked project to record funding.</p>}
            <label>Draw number<Input type="number" min="1" step="1" value={fundingNotice?.drawNumber ?? ""}
              onChange={(e) => setFundingNotice({ drawNumber: Number(e.target.value), amount: fundingNotice?.amount ?? null, date: fundingNotice?.date ?? null, reference: fundingNotice?.reference ?? null })} /></label>
            <label>Disbursement amount<Input type="number" min="0.01" step="0.01" value={fundingNotice?.amount ?? ""}
              onChange={(e) => setFundingNotice({ drawNumber: fundingNotice?.drawNumber ?? null, amount: Number(e.target.value), date: fundingNotice?.date ?? null, reference: fundingNotice?.reference ?? null })} /></label>
            <label>Funded date<Input type="date" value={fundingNotice?.date ?? ""}
              onChange={(e) => setFundingNotice({ drawNumber: fundingNotice?.drawNumber ?? null, amount: fundingNotice?.amount ?? null, date: e.target.value, reference: fundingNotice?.reference ?? null })} /></label>
            <label>Reference<Input value={fundingNotice?.reference ?? ""} placeholder={docName}
              onChange={(e) => setFundingNotice({ drawNumber: fundingNotice?.drawNumber ?? null, amount: fundingNotice?.amount ?? null, date: fundingNotice?.date ?? null, reference: e.target.value })} /></label>
            {matchedNoticeDraw.data && <p className="text-sm">
              Matched draw #{fundingNotice?.drawNumber}{matchedNoticeDraw.data.description ? ` · ${matchedNoticeDraw.data.description}` : ""}
            </p>}
            {matchedNoticeDraw.isFetched && !matchedNoticeDraw.data && <p role="alert" className="text-sm">
              {matchedNoticeDraw.error?.message ?? "No unique lender draw matches. Review Funding Setup."}
            </p>}
            <Button onClick={confirmNotice} disabled={savingNotice || !matchedNoticeDraw.data || !dealId || !Number.isInteger(fundingNotice?.drawNumber) ||
              !(Number(fundingNotice?.drawNumber) > 0) || !(Number(fundingNotice?.amount) > 0) || !fundingNotice?.date}>Record received payment</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={`w-[95vw] ${docMeta.isRelevant === false ? "sm:max-w-xl" : "sm:max-w-5xl lg:max-w-6xl"} rounded-2xl p-6 bg-card border border-border shadow-2xl max-h-[90vh] overflow-y-auto`}>
        <DialogHeader>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <DialogTitle className="font-display text-xl font-bold flex items-center gap-2">
              <Sparkles className="size-5 text-amber-500" />
              {docMeta.isRelevant === false ? "Document Review & Details" : "Extracted Financial Lines & Estimate Routing"}
            </DialogTitle>
            <div className="flex items-center gap-2">
              {!isExtracting && docMeta.isRelevant === false && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-muted text-muted-foreground border border-border flex items-center gap-1">
                  <FileText className="size-3" /> Project Document / Media
                </span>
              )}
              {!isExtracting && docMeta.isRelevant !== false && items.length > 0 && (() => {
                const confs = items.map((i) => i.confidence).filter((v): v is number => typeof v === "number");
                const avgConf = confs.length > 0 ? Math.round((confs.reduce((a, b) => a + b, 0) / confs.length) * 100) : null;
                return (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 flex items-center gap-1">
                    <CheckCircle2 className="size-3" /> Auto-Extracted{avgConf != null ? ` · ${avgConf}% Confidence` : ""}
                  </span>
                );
              })()}
              {docMeta.detectedType && (
                <Badge variant="outline" className="font-mono text-[10px] uppercase text-primary border-primary/30">
                  {docMeta.detectedType.replace(/_/g, " ")}
                </Badge>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleRunExtraction(true)}
                disabled={isExtracting}
                className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
                title="Re-run AI extraction"
              >
                <RefreshCw className={`size-3 ${isExtracting ? "animate-spin" : ""}`} />
                <span>Re-extract</span>
              </Button>
            </div>
          </div>
          <DialogDescription className="text-xs text-muted-foreground flex items-center gap-1.5 pt-1">
            <FileText className="size-3.5 text-primary shrink-0" />
            <span className="font-semibold text-foreground truncate">{docName}</span>
            <span>· {docMeta.isRelevant === false ? "Document classification completed" : "Review lines, verify trades, and attach bill to estimate"}</span>
          </DialogDescription>
          {hasAddressMismatch && (
            <div className="mt-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex items-start gap-2.5 text-xs text-amber-600 dark:text-amber-400">
              <AlertTriangle className="size-4 shrink-0 mt-0.5 text-amber-500" />
              <div className="space-y-0.5 min-w-0">
                <div className="font-semibold text-foreground">Property Address Mismatch Warning</div>
                <p className="text-muted-foreground leading-relaxed">
                  The property address on this document (<span className="font-mono font-medium text-foreground">{docAddress}</span>) does not match the active deal address (<span className="font-mono font-medium text-foreground">{dealAddress}</span>). Confirm the destination before posting costs.
                </p>
              </div>
            </div>
          )}
        </DialogHeader>

        {isExtracting ? (
          <div className="py-12 text-center space-y-3">
            <Loader2 className="size-8 text-primary animate-spin mx-auto" />
            <div className="text-sm font-semibold text-foreground">
              Parsing document structure & line items…
            </div>
            <div className="text-xs text-muted-foreground">
              Running line-level classification across ACQ, PRE, CON, FIN, HOLD, and DIS spine
            </div>
          </div>
        ) : agreement ? (
          <form className="space-y-3 py-3" onSubmit={async (event) => {
            event.preventDefault();
            if (!dealId || !agreement.name.trim()) return;
            setCreatingCustomer(true);
            try {
              const { error } = await (supabase as any).rpc("create_customer_from_agreement", {
                target_deal: dealId, customer_name: agreement.name, customer_email: agreement.email,
              });
              if (error) throw error;
              await Promise.all([
                qc.invalidateQueries({ queryKey: ["company-contacts"] }),
                qc.invalidateQueries({ queryKey: ["deal", dealId] }),
                qc.invalidateQueries({ queryKey: ["deals"] }),
                qc.invalidateQueries({ queryKey: ["deal-customer", dealId] }),
              ]);
              toast.success("Customer created and linked to the deal.");
              onOpenChange(false);
            } catch (error) {
              toast.error(error && typeof error === "object" && "message" in error ? String(error.message) : "Customer could not be created.");
            } finally { setCreatingCustomer(false); }
          }}>
            <h3 className="font-semibold">Customer agreement</h3>
            <p className="text-sm text-muted-foreground">Confirm the customer details to add them to this deal.</p>
            <Input required aria-label="Customer name" placeholder="Customer name" value={agreement.name} onChange={(event) => setAgreement({ ...agreement, name: event.target.value })} />
            <Input type="email" aria-label="Customer email" placeholder="Customer email" value={agreement.email} onChange={(event) => setAgreement({ ...agreement, email: event.target.value })} />
            <Button type="submit" disabled={!dealId || creatingCustomer}>Create customer</Button>
          </form>
        ) : (docMeta.isRelevant === false && !overrideIrrelevantMode) ? (
          <div className="space-y-4 py-3">
            {/* Non-financial document info banner */}
            <div className="p-5 rounded-2xl border border-border bg-muted/30 space-y-2.5">
              <div className="flex flex-col sm:flex-row items-center sm:items-start gap-3.5">
                <div className="p-2.5 rounded-xl bg-primary/10 text-primary shrink-0">
                  <FileText className="size-5" />
                </div>
                <div className="space-y-1 flex-1 text-center sm:text-left">
                  <h3 className="text-sm font-bold text-foreground">
                    No Financial Line Items Found
                  </h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {docMeta.irrelevanceReason ||
                      "This document appears to be a site photo, drawing, or project document rather than a vendor invoice or bill."}
                  </p>
                </div>
              </div>
            </div>

            {/* Foreman Manual Bill Entry & Inline Attachment Override */}
            <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-500/10 via-emerald-500/10 to-primary/10 border border-amber-500/30 space-y-3">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-amber-500/20 text-amber-500">
                  <Paperclip className="size-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <span>Foreman Override: Manually Enter Bill &amp; Attach Inline</span>
                    <Badge variant="outline" className="text-[9px] font-mono border-amber-500/40 text-amber-500 bg-amber-500/10">
                      Foreman Tool
                    </Badge>
                  </h4>
                  <p className="text-[11px] text-muted-foreground">
                    Manually specify the cost line item, vendor, and amount to attach <span className="font-mono text-foreground font-semibold">{docName}</span> inline on the estimate.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-12 gap-2.5 pt-1 text-xs">
                {/* Target Estimate Item Dropdown */}
                <div className="md:col-span-5 space-y-1">
                  <label className="text-[10px] font-mono uppercase font-bold text-muted-foreground flex items-center gap-1">
                    <Target className="size-3 text-primary" /> Target Estimate Line / Category:
                  </label>
                  <SearchableEstimateSelector
                    value={directTargetItemId}
                    onChange={(id, matched) => {
                      setDirectTargetItemId(id);
                      setHasManuallyEditedDirect(true);
                      if (matched && !directAmount && matched.unit_cost && matched.quantity) {
                        setDirectAmount(String(matched.unit_cost * matched.quantity));
                      }
                    }}
                    items={existingEstimateItems}
                  />
                </div>

                {/* Amount Input */}
                <div className="md:col-span-2 space-y-1">
                  <label className="text-[10px] font-mono uppercase font-bold text-muted-foreground flex items-center gap-1">
                    <DollarSign className="size-3 text-emerald-500" /> Bill Amount ($):
                  </label>
                  <div className="relative">
                    <span className="absolute left-2 top-2 text-xs text-muted-foreground font-mono">$</span>
                    <Input
                      type="number"
                      step="any"
                      value={directAmount}
                      onChange={(e) => {
                        setDirectAmount(e.target.value);
                        setHasManuallyEditedDirect(true);
                      }}
                      placeholder="0.00"
                      className="h-8 pl-5 text-xs font-mono font-bold bg-card border-border"
                    />
                  </div>
                </div>

                {/* Vendor Input */}
                <div className="md:col-span-2 space-y-1">
                  <label className="text-[10px] font-mono uppercase font-bold text-muted-foreground flex items-center gap-1">
                    <Building2 className="size-3 text-primary" /> Vendor:
                  </label>
                  <Input
                    value={directVendor}
                    onChange={(e) => {
                      setDirectVendor(e.target.value);
                      setHasManuallyEditedDirect(true);
                    }}
                    placeholder="Vendor Name"
                    className="h-8 text-xs bg-card border-border truncate"
                  />
                </div>

                {/* Invoice # Input */}
                <div className="md:col-span-2 space-y-1">
                  <label className="text-[10px] font-mono uppercase font-bold text-muted-foreground flex items-center gap-1">
                    <Hash className="size-3 text-primary" /> Inv #:
                  </label>
                  <Input
                    value={directDocNumber}
                    onChange={(e) => {
                      setDirectDocNumber(e.target.value);
                      setHasManuallyEditedDirect(true);
                    }}
                    placeholder="INV#"
                    className="h-8 text-xs font-mono bg-card border-border"
                  />
                </div>

                {/* Date Input */}
                <div className="md:col-span-3 space-y-1">
                  <label className="text-[10px] font-mono uppercase font-bold text-muted-foreground flex items-center gap-1">
                    <Calendar className="size-3 text-primary" /> Bill Date:
                  </label>
                  <Input
                    type="date"
                    value={directDocDate}
                    onChange={(e) => {
                      setDirectDocDate(e.target.value);
                      setHasManuallyEditedDirect(true);
                    }}
                    className="h-8 text-xs font-mono bg-card border-border"
                  />
                </div>

                {/* Cost Code Override */}
                <div className="md:col-span-4 space-y-1">
                  <label className="text-[10px] font-mono uppercase font-bold text-muted-foreground flex items-center gap-1">
                    <Sparkles className="size-3 text-primary" /> Cost Code (Optional):
                  </label>
                  <Input
                    value={directCostCode}
                    onChange={(e) => setDirectCostCode(e.target.value)}
                    placeholder="e.g. CON-320 or PRE-210"
                    className="h-8 text-xs font-mono bg-card border-border"
                  />
                </div>

                {/* Attach Button */}
                <div className="md:col-span-4 flex items-end">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleDirectAttachBill()}
                    disabled={isAttachingDirect || !directAmount || parseFloat(directAmount) <= 0}
                    className="w-full h-8 text-xs font-bold brand-gradient text-white shadow-sm gap-1 hover:brightness-110"
                  >
                    {isAttachingDirect ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Paperclip className="size-3.5" />
                    )}
                    <span>Attach Bill Inline</span>
                  </Button>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1 border-t border-border/50 text-[11px] text-muted-foreground">
                <span>Want to build multiple custom line items instead?</span>
                <button
                  type="button"
                  onClick={() => {
                    setOverrideIrrelevantMode(true);
                    addItem();
                  }}
                  className="text-primary hover:underline font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="size-3" /> Add Lines in Queue Editor
                </button>
              </div>
            </div>

            {/* Metadata Bar if available */}
            {(docMeta.vendor || docMeta.docDate || docMeta.docNumber) && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-3 rounded-xl bg-muted/40 border border-border text-xs">
                {docMeta.vendor && (
                  <div>
                    <span className="text-[10px] text-muted-foreground font-mono flex items-center gap-1">
                      <Building2 className="size-3 text-primary" /> VENDOR / ISSUER
                    </span>
                    <span className="font-semibold text-foreground truncate block mt-0.5">
                      {docMeta.vendor}
                    </span>
                  </div>
                )}
                {docMeta.docDate && (
                  <div>
                    <span className="text-[10px] text-muted-foreground font-mono flex items-center gap-1">
                      <Calendar className="size-3 text-primary" /> DATE
                    </span>
                    <span className="font-semibold text-foreground truncate block mt-0.5">
                      {docMeta.docDate}
                    </span>
                  </div>
                )}
                {docMeta.docNumber && (
                  <div>
                    <span className="text-[10px] text-muted-foreground font-mono flex items-center gap-1">
                      <Hash className="size-3 text-primary" /> DOC / INVOICE #
                    </span>
                    <span className="font-semibold text-foreground truncate block mt-0.5 font-mono">
                      {docMeta.docNumber}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4 py-2">
            {/* Quick Inline Bill Attachment Panel — Instant 1-Click Inline Bill Linking */}
            <div className="p-3.5 rounded-2xl bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-primary/10 border border-emerald-500/30 shadow-sm space-y-2.5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <div className="p-1 rounded-lg bg-emerald-500/20 text-emerald-500">
                    <Paperclip className="size-3.5" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <span>Quick Inline Bill Attachment</span>
                      <Badge variant="outline" className="text-[9px] font-mono border-emerald-500/40 text-emerald-500 bg-emerald-500/10">
                        Instant
                      </Badge>
                    </h4>
                    <p className="text-[11px] text-muted-foreground">
                      Attach <span className="font-mono text-foreground font-semibold">{docName}</span> directly into the estimate's Bills column right now.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-12 gap-2 text-xs">
                {/* Target Estimate Item Dropdown */}
                <div className="md:col-span-5 space-y-1">
                  <label className="text-[10px] font-mono uppercase font-bold text-muted-foreground flex items-center gap-1">
                    <Target className="size-3 text-primary" /> Target Estimate Line / Category:
                  </label>
                  <SearchableEstimateSelector
                    value={directTargetItemId}
                    onChange={(id, matched) => {
                      setDirectTargetItemId(id);
                      setHasManuallyEditedDirect(true);
                      if (matched && !directAmount && matched.unit_cost && matched.quantity) {
                        setDirectAmount(String(matched.unit_cost * matched.quantity));
                      }
                    }}
                    items={existingEstimateItems}
                  />
                </div>

                {/* Amount Input */}
                <div className="md:col-span-2 space-y-1">
                  <label className="text-[10px] font-mono uppercase font-bold text-muted-foreground flex items-center gap-1">
                    <DollarSign className="size-3 text-emerald-500" /> Bill Amount ($):
                  </label>
                  <div className="relative">
                    <span className="absolute left-2 top-2 text-xs text-muted-foreground font-mono">$</span>
                    <Input
                      type="number"
                      step="any"
                      value={directAmount}
                      onChange={(e) => {
                        setDirectAmount(e.target.value);
                        setHasManuallyEditedDirect(true);
                      }}
                      placeholder="0.00"
                      className="h-8 pl-5 text-xs font-mono font-bold bg-card border-border"
                    />
                  </div>
                </div>

                {/* Vendor Input */}
                <div className="md:col-span-2 space-y-1">
                  <label className="text-[10px] font-mono uppercase font-bold text-muted-foreground flex items-center gap-1">
                    <Building2 className="size-3 text-primary" /> Vendor:
                  </label>
                  <Input
                    value={directVendor}
                    onChange={(e) => {
                      setDirectVendor(e.target.value);
                      setHasManuallyEditedDirect(true);
                    }}
                    placeholder="Vendor Name"
                    className="h-8 text-xs bg-card border-border truncate"
                  />
                </div>

                {/* Invoice # Input */}
                <div className="md:col-span-2 space-y-1">
                  <label className="text-[10px] font-mono uppercase font-bold text-muted-foreground flex items-center gap-1">
                    <Hash className="size-3 text-primary" /> Inv #:
                  </label>
                  <Input
                    value={directDocNumber}
                    onChange={(e) => {
                      setDirectDocNumber(e.target.value);
                      setHasManuallyEditedDirect(true);
                    }}
                    placeholder="INV#"
                    className="h-8 text-xs font-mono bg-card border-border"
                  />
                </div>

                {/* Date Input */}
                <div className="md:col-span-3 space-y-1">
                  <label className="text-[10px] font-mono uppercase font-bold text-muted-foreground flex items-center gap-1">
                    <Calendar className="size-3 text-primary" /> Bill Date:
                  </label>
                  <Input
                    type="date"
                    value={directDocDate}
                    onChange={(e) => {
                      setDirectDocDate(e.target.value);
                      setHasManuallyEditedDirect(true);
                    }}
                    className="h-8 text-xs font-mono bg-card border-border"
                  />
                </div>

                {/* Cost Code Override */}
                <div className="md:col-span-4 space-y-1">
                  <label className="text-[10px] font-mono uppercase font-bold text-muted-foreground flex items-center gap-1">
                    <Sparkles className="size-3 text-primary" /> Cost Code (Optional):
                  </label>
                  <Input
                    value={directCostCode}
                    onChange={(e) => setDirectCostCode(e.target.value)}
                    placeholder="e.g. CON-320 or PRE-210"
                    className="h-8 text-xs font-mono bg-card border-border"
                  />
                </div>

                {/* Attach Button */}
                <div className="md:col-span-4 flex items-end">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleDirectAttachBill()}
                    disabled={isAttachingDirect || !directAmount || parseFloat(directAmount) <= 0}
                    className="w-full h-8 text-xs font-bold brand-gradient text-white shadow-sm gap-1 hover:brightness-110"
                  >
                    {isAttachingDirect ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Paperclip className="size-3.5" />
                    )}
                    <span>Attach Bill Inline</span>
                  </Button>
                </div>
              </div>
            </div>

            {/* Metadata Bar */}
            {(docMeta.vendor || docMeta.docDate || docMeta.docNumber) && (
              <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-muted/40 border border-border text-xs">
                <div>
                  <span className="text-[10px] text-muted-foreground font-mono flex items-center gap-1">
                    <Building2 className="size-3 text-primary" /> VENDOR / ISSUER
                  </span>
                  <span className="font-semibold text-foreground truncate block mt-0.5">
                    {docMeta.vendor || "Unknown Vendor"}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground font-mono flex items-center gap-1">
                    <Calendar className="size-3 text-primary" /> DATE
                  </span>
                  <span className="font-semibold text-foreground truncate block mt-0.5">
                    {docMeta.docDate || "—"}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground font-mono flex items-center gap-1">
                    <Hash className="size-3 text-primary" /> DOC / INVOICE #
                  </span>
                  <span className="font-semibold text-foreground truncate block mt-0.5 font-mono">
                    {docMeta.docNumber || "—"}
                  </span>
                </div>
              </div>
            )}

            {/* Review Queue Alerts Banner - Gated for L8 Launch Freeze */}
            {LAUNCH_FLAGS.REVIEW_QUEUE && needsReviewCount > 0 && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between text-xs text-amber-500">
                <div className="flex items-center gap-2 font-medium">
                  <AlertTriangle className="size-4 shrink-0" />
                  <span>{needsReviewCount} line item{needsReviewCount > 1 ? "s" : ""} flagged for review or confidence check.</span>
                </div>
                <span className="text-[10px] font-mono uppercase font-bold">Review Queue Active</span>
              </div>
            )}

            {excludedCount > 0 && (
              <div className="p-3 rounded-xl bg-purple-500/10 border border-purple-500/30 flex items-center gap-2 text-xs text-purple-400">
                <ShieldAlert className="size-4 shrink-0" />
                <span>{excludedCount} balance sheet / loan payoff line item(s) recognized and excluded from cost totals.</span>
              </div>
            )}

            {/* Destination Selection */}
            {projectId && (
              <div className="flex items-center gap-4 p-3 rounded-xl bg-muted/20 border border-border text-xs">
                <span className="text-muted-foreground font-mono uppercase text-[10px]">Posting Target:</span>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="dest"
                    checked={targetDestination === "project"}
                    onChange={() => setTargetDestination("project")}
                    className="accent-primary"
                  />
                  <span className="font-semibold text-foreground">The Build Sheet (Project Actuals)</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="dest"
                    checked={targetDestination === "estimate"}
                    onChange={() => setTargetDestination("estimate")}
                    className="accent-primary"
                  />
                  <span className="text-muted-foreground">Deal Baseline Estimate</span>
                </label>
              </div>
            )}

            {/* Review Queue Filter Tabs & Batch Approval */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-2">
                <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
                  <button
                    type="button"
                    onClick={() => setQueueFilter("ALL")}
                    className={`px-2.5 py-1 rounded-lg text-xs font-mono font-semibold transition ${
                      queueFilter === "ALL"
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted/40 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    All ({items.length})
                  </button>
                  {needsReviewCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setQueueFilter("REVIEW")}
                      className={`px-2.5 py-1 rounded-lg text-xs font-mono font-semibold transition flex items-center gap-1 ${
                        queueFilter === "REVIEW"
                          ? "bg-amber-500 text-black font-bold"
                          : "bg-amber-500/15 text-amber-500 hover:bg-amber-500/25 border border-amber-500/30"
                      }`}
                    >
                      <AlertTriangle className="size-3" /> Needs Review ({needsReviewCount})
                    </button>
                  )}
                  {highConfidenceCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setQueueFilter("HIGH_CONFIDENCE")}
                      className={`px-2.5 py-1 rounded-lg text-xs font-mono font-semibold transition flex items-center gap-1 ${
                        queueFilter === "HIGH_CONFIDENCE"
                          ? "bg-emerald-500 text-white font-bold"
                          : "bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25 border border-emerald-500/30"
                      }`}
                    >
                      <CheckCircle2 className="size-3" /> High Confidence ({highConfidenceCount})
                    </button>
                  )}
                  {excludedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setQueueFilter("EXCLUDED")}
                      className={`px-2.5 py-1 rounded-lg text-xs font-mono font-semibold transition ${
                        queueFilter === "EXCLUDED"
                          ? "bg-purple-500 text-white font-bold"
                          : "bg-purple-500/15 text-purple-400 hover:bg-purple-500/25 border border-purple-500/30"
                      }`}
                    >
                      Excluded ({excludedCount})
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {highConfidenceCount > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleApproveAllHighConfidence}
                      className="text-[11px] font-mono h-7 px-2 text-emerald-400 hover:bg-emerald-500/10 border-emerald-500/30"
                    >
                      <CheckCircle2 className="size-3 mr-1" /> Approve High-Conf ({highConfidenceCount})
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={addItem}
                    className="text-xs text-primary font-semibold h-7 px-2"
                  >
                    <Plus className="size-3.5 mr-1" /> Add Line
                  </Button>
                </div>
              </div>

              {filteredItems.length === 0 ? (
                <div className="p-6 text-center border border-dashed border-border rounded-xl text-muted-foreground text-xs">
                  No line items in this queue tab.
                </div>
              ) : (
                filteredItems.map((it) => {
                  const idx = items.findIndex((orig) => orig.id === it.id);
                  const realIdx = idx >= 0 ? idx : 0;
                  const catDef = getSpineCategory(it.spineCategory);

                  return (
                    <div
                      key={it.id || realIdx}
                      className={`p-4 rounded-2xl border ${
                        it.isExcluded
                          ? "border-purple-500/40 bg-purple-500/5 opacity-80"
                          : it.needsReview
                          ? "border-amber-500/50 bg-amber-500/10 shadow-sm"
                          : "border-border bg-card shadow-xs"
                      } space-y-3 transition`}
                    >
                      {/* Top Row: Confidence Score Badge, Spine Category, Cost Code & Subcategory */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          {/* 1. Confidence Meter Badge */}
                          {it.isExcluded ? (
                            <span className="px-2.5 py-1 rounded-full bg-purple-500/20 text-purple-400 text-[10px] font-mono font-bold shrink-0 border border-purple-500/30 flex items-center gap-1">
                              <ShieldAlert className="size-3" /> Excluded Non-Cost
                            </span>
                          ) : it.needsReview ? (
                            <span
                              title="Confidence < 85%: Human verification requested"
                              className="px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-500 text-[10px] font-mono font-bold shrink-0 flex items-center gap-1 border border-amber-500/40 animate-pulse"
                            >
                              <AlertTriangle className="size-3 text-amber-500" />
                              {Math.round((it.confidence ?? 0.7) * 100)}% Needs Review
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-mono font-bold shrink-0 flex items-center gap-1 border border-emerald-500/30">
                              <CheckCircle2 className="size-3" />
                              {Math.round((it.confidence ?? 0.95) * 100)}% High Confidence
                            </span>
                          )}

                          {/* 2. Category Selector */}
                          <div className="flex items-center gap-1 bg-muted/40 border border-border rounded-lg px-1.5 py-0.5">
                            <span className="text-[9px] font-mono uppercase text-muted-foreground font-bold">Category:</span>
                            <select
                              value={it.spineCategory || "CON"}
                              onChange={(e) => {
                                const newCat = e.target.value as SpineCategory;
                                updateItem(realIdx, "spineCategory", newCat);
                                const firstSub = SPINE_CATEGORIES[newCat]?.subcategories[0]?.name;
                                if (firstSub) updateItem(realIdx, "subcategory", firstSub);
                              }}
                              className="h-6 rounded bg-transparent text-[11px] font-mono font-bold text-primary cursor-pointer focus:outline-none"
                            >
                              {spineOrder.map((c) => (
                                <option key={c} value={c} className="bg-card text-foreground">
                                  {SPINE_CATEGORIES[c].shortName}
                                </option>
                              ))}
                            </select>
                          </div>

                          {/* 3. CSI Cost Code & Subcategory */}
                          <div className="flex items-center gap-1 bg-muted/40 border border-border rounded-lg px-2 py-0.5">
                            <span className="text-[10px] font-mono font-bold text-primary">
                              [{it.costCode || catDef.code}]
                            </span>
                            <select
                              value={
                                it.isExcluded
                                  ? cleanSubcategoryLabel(
                                      EXCLUDED_CATEGORIES.find((s) => s.defaultCostCode === it.costCode)?.name ||
                                        it.subcategory ||
                                        it.categoryName ||
                                        "Escrow impounds and reserves"
                                    )
                                  : cleanSubcategoryLabel(it.subcategory || it.categoryName)
                              }
                              onChange={(e) => {
                                const newSub = e.target.value;
                                updateItem(realIdx, "subcategory", newSub);
                                const excl = EXCLUDED_CATEGORIES.find(
                                  (s) => cleanSubcategoryLabel(s.name) === newSub || s.name === newSub
                                );
                                if (excl) {
                                  updateItem(realIdx, "costCode", excl.defaultCostCode);
                                  updateItem(realIdx, "isExcluded", true);
                                  return;
                                }
                                const targetCat = SPINE_CATEGORIES[it.spineCategory || "CON"];
                                const found = targetCat?.subcategories.find(
                                  (s) => cleanSubcategoryLabel(s.name) === newSub || s.name === newSub
                                );
                                if (found) {
                                  updateItem(realIdx, "costCode", found.defaultCostCode);
                                  if (it.isExcluded) updateItem(realIdx, "isExcluded", false);
                                }
                              }}
                              className="h-6 rounded bg-transparent text-[11px] text-foreground font-medium cursor-pointer focus:outline-none max-w-[280px] sm:max-w-xs md:max-w-sm truncate"
                            >
                              {(it.isExcluded || it.spineCategory === "FIN") &&
                                EXCLUDED_CATEGORIES.map((sub) => (
                                  <option
                                    key={sub.id}
                                    value={cleanSubcategoryLabel(sub.name)}
                                    className="bg-card text-foreground text-xs"
                                  >
                                    {cleanSubcategoryLabel(sub.name)} (Excluded)
                                  </option>
                                ))}
                              {SPINE_CATEGORIES[it.spineCategory || "CON"]?.subcategories.map((sub) => (
                                <option
                                  key={sub.id}
                                  value={cleanSubcategoryLabel(sub.name)}
                                  className="bg-card text-foreground text-xs"
                                >
                                  {cleanSubcategoryLabel(sub.name)}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {/* Top Right Controls */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          {!it.isExcluded && it.needsReview && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleApproveLine(realIdx)}
                              className="h-7 text-[10px] font-mono px-2 bg-amber-500/15 border-amber-500/40 text-amber-400 hover:bg-emerald-500/20 hover:text-emerald-300 font-bold"
                              title="Confirm and verify this line item"
                            >
                              <CheckCircle2 className="size-3 mr-1" /> Confirm Line
                            </Button>
                          )}

                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => deleteItem(realIdx)}
                            className="size-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0"
                            title="Delete line"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </div>

                      {/* Target Estimate Line Selection (skipped for Excluded Non-Cost items) */}
                      {it.isExcluded ? (
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-purple-500/10 border border-purple-500/25 text-[11px] text-purple-300 font-mono">
                          <span>Excluded Non-Cost — will not post to Estimate, Build Sheet, or Bill Ledger</span>
                          <button
                            type="button"
                            onClick={() => updateItem(realIdx, "isExcluded", false)}
                            className="text-[10px] underline hover:text-purple-100 shrink-0"
                          >
                            Include as cost
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2 rounded-xl bg-muted/40 border border-border/80 text-xs">
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Target className="size-3.5 text-primary" />
                            <span className="text-[10px] font-mono uppercase font-bold text-muted-foreground">
                              Estimate Line Target:
                            </span>
                          </div>
                          <div className="flex-1 min-w-0">
                            <SearchableEstimateSelector
                              value={it.targetEstimateItemId || "NEW"}
                              onChange={(newId, estItem) => {
                                updateItem(realIdx, "targetEstimateItemId", newId);
                                if (estItem) {
                                  if (estItem.description) updateItem(realIdx, "description", estItem.description);
                                  if (estItem.cost_code) updateItem(realIdx, "costCode", estItem.cost_code);
                                  if (estItem.category_name) updateItem(realIdx, "categoryName", estItem.category_name);
                                  if (estItem.line_type) updateItem(realIdx, "subcategory", cleanSubcategoryLabel(estItem.line_type));
                                }
                              }}
                              items={existingEstimateItems}
                            />
                          </div>
                        </div>
                      )}

                      {/* Line Item Description Input */}
                      <div>
                        <Input
                          value={it.description}
                          onChange={(e) => updateItem(realIdx, "description", e.target.value)}
                          placeholder="Line item description"
                          className="text-xs font-semibold h-8 bg-card border-border/80"
                        />
                      </div>

                      {/* Quantity, Unit Cost, and Total Amount Row */}
                      <div className="grid grid-cols-3 gap-3 pt-1 border-t border-border/50 text-xs items-center">
                        <div>
                          <span className="text-[10px] text-muted-foreground block mb-0.5 font-mono">
                            QUANTITY ({it.unit || "ea"})
                          </span>
                          <Input
                            type="number"
                            value={it.quantity}
                            onChange={(e) => updateItem(realIdx, "quantity", parseFloat(e.target.value) || 0)}
                            className="h-7 text-xs bg-card font-mono"
                          />
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground block mb-0.5 font-mono">
                            UNIT COST ($)
                          </span>
                          <Input
                            type="number"
                            value={it.unitCost != null ? it.unitCost : ""}
                            onChange={(e) => updateItem(realIdx, "unitCost", e.target.value ? parseFloat(e.target.value) : null)}
                            placeholder="N/A"
                            className="h-7 text-xs bg-card font-mono"
                          />
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-muted-foreground block mb-0.5 font-mono">
                            TOTAL AMOUNT
                          </span>
                          <span className={`font-display font-bold text-sm ${it.isExcluded ? "text-muted-foreground line-through" : "text-emerald-400"}`}>
                            {formatMoney(it.total)}
                          </span>
                        </div>
                      </div>

                      {/* Inline Bill Attachment Box (hidden for Excluded Non-Cost items) */}
                      {!it.isExcluded && (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-950 dark:text-emerald-200">
                        <div className="flex items-center gap-2 min-w-0">
                          <Paperclip className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <div className="min-w-0 truncate">
                            <span className="font-semibold text-[11px] block truncate">
                              Inline Bill Attachment: <span className="font-mono text-foreground">{docName}</span>
                            </span>
                            <span className="text-[10px] text-muted-foreground block truncate">
                              {docMeta.vendor ? `Vendor: ${docMeta.vendor}` : "Auto-extracted invoice"}
                              {docMeta.docNumber ? ` · Ref: #${docMeta.docNumber}` : ""}
                              {docMeta.docDate ? ` · ${docMeta.docDate}` : ""}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto flex-wrap">
                          <span className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            {formatMoney(it.total)}
                          </span>
                          <label className="flex items-center gap-1.5 cursor-pointer text-[10px] font-mono font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/25 px-2 py-0.5 rounded-md border border-emerald-500/30 transition">
                            <input
                              type="checkbox"
                              checked={it.attachAsBill !== false}
                              onChange={(e) => updateItem(realIdx, "attachAsBill", e.target.checked)}
                              className="size-3 rounded border-border accent-emerald-500"
                            />
                            <span>Attach Inline</span>
                          </label>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isAttachingDirect}
                            onClick={() =>
                              handleDirectAttachBill(
                                it.targetEstimateItemId !== "NEW" ? (it.targetEstimateItemId as string) : undefined,
                                it.total,
                                it.description,
                                it.spineCategory,
                                it.subcategory,
                                it.costCode
                              )
                            }
                            className="h-6 text-[10px] font-mono px-2 bg-emerald-500/20 border-emerald-500/40 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500/30 font-bold"
                            title="Attach this line item directly as an inline bill to estimate"
                          >
                            <Paperclip className="size-3 mr-1" /> Attach Now
                          </Button>
                        </div>
                      </div>
                      )}

                      {/* 4. Dedicated AI Audit Note Callout */}
                      {it.auditNote && (
                        <div className="flex items-start gap-2 p-2.5 rounded-xl bg-muted/40 border border-border/80 text-[11px] text-foreground">
                          <Sparkles className="size-3.5 text-amber-500 shrink-0 mt-0.5" />
                          <div className="flex-1 leading-snug">
                            <span className="font-mono font-bold text-primary uppercase text-[9px] mr-1.5 tracking-wider">
                              [AI Audit Note]
                            </span>
                            <span className="text-muted-foreground font-mono text-[10px]">
                              {it.auditNote}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Total Summary Footer */}
            <div className="p-3.5 rounded-xl bg-muted/40 border border-border flex items-center justify-between text-xs">
              <span className="text-muted-foreground font-mono uppercase text-[10px]">
                Total Bill / Cost Amount:
              </span>
              <span className="text-base font-bold font-mono text-foreground">
                {formatMoney(totalSum)}
              </span>
            </div>
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center justify-end gap-3 pt-3 border-t border-border">
          {docMeta.isRelevant === false && !isExtracting ? (
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="px-6 font-semibold brand-gradient text-white shadow-md shadow-primary/20"
            >
              Close
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
                disabled={isPosting}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleConfirmPost}
                disabled={isExtracting || isPosting || items.length === 0}
                className="brand-gradient text-white font-semibold shadow-md shadow-primary/20"
              >
                {isPosting ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin mr-1.5" /> Posting…
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="size-3.5 mr-1.5" />
                    {targetDestination === "project" ? "Confirm & Post to Build Sheet" : "Confirm & Post to Estimate"}
                  </>
                )}
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
