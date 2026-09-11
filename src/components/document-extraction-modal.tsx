import React, { useEffect, useState } from "react";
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
} from "lucide-react";
import {
  extractDocumentDataWithGeminiPro,
  getStoredExtraction,
  saveStoredExtraction,
  postExtractedLinesToEstimate,
  postExtractedLinesToProjectActuals,
  getOrCreateEstimateForDeal,
  CSI_COST_CODES,
  type ExtractedFinancialLine,
  type ExtractedDocumentData,
} from "@/lib/document-extraction.functions";
import {
  SpineCategory,
  SPINE_CATEGORIES,
  getSpineCategory,
  getAllSubcategories,
  findCostCodeForSubcategory,
} from "@/lib/cost-categories";
import { LAUNCH_FLAGS } from "@/lib/feature-flags";
import { useNavigate } from "@tanstack/react-router";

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
  const [items, setItems] = useState<ExtractedFinancialLine[]>([]);
  const [targetDestination, setTargetDestination] = useState<"project" | "estimate">(
    projectId ? "project" : "estimate"
  );
  const [docMeta, setDocMeta] = useState<{
    detectedType?: string;
    vendor: string | null;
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
  const [isExtracting, setIsExtracting] = useState(false);
  const [isPosting, setIsPosting] = useState(false);

  useEffect(() => {
    if (projectId) setTargetDestination("project");
    else setTargetDestination("estimate");

    if (open && (docId || docName)) {
      // 1. Check if we already have auto-extracted data in cache (instant load)
      const cached = getStoredExtraction(docId) || getStoredExtraction(docName);
      if (cached && cached.items && cached.items.length > 0) {
        setItems(cached.items);
        setDocMeta({
          detectedType: cached.detectedType,
          vendor: cached.vendor,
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
          isRelevant: cached.isRelevant,
          irrelevanceReason: cached.irrelevanceReason,
        });
        setIsExtracting(false);
      } else {
        // 2. Not cached yet: run extraction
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
      saveStoredExtraction(docId, data, docName);
      setItems(data.items);
      setDocMeta({
        detectedType: data.detectedType,
        vendor: data.vendor,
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
      if (field === "quantity" || field === "unitCost") {
        const q = item.quantity || 0;
        const uc = item.unitCost != null ? item.unitCost : 0;
        item.total = q * uc;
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
        description: "New Cost Line Item",
        spineCategory: "CON",
        subcategory: "16-category hard cost structure (existing estimate)",
        costCode: "06-1000",
        categoryName: "Wood, Plastics & Framing",
        quantity: 1,
        unit: "ea",
        unitCost: 500,
        total: 500,
        confidence: 1.0,
        needsReview: false,
        pageNum: 1,
      },
    ]);
  };

  const handleConfirmPost = async () => {
    if (items.length === 0) {
      toast.error("No line items to post.");
      return;
    }
    setIsPosting(true);
    try {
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
        });

        toast.success(`Posted ${res.postedCount} items to Project Actuals (The Build Sheet)!`);
      } else {
        const result = await postExtractedLinesToEstimate({
          dealId,
          docId,
          docName,
          docUrl,
          lines: items,
          taxPct: docMeta.tax,
        });

        toast.success(
          `Posted ${result.postedCount} items to Estimate!`,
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] sm:max-w-5xl lg:max-w-6xl rounded-2xl p-6 bg-card border border-border shadow-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <DialogTitle className="font-display text-xl font-bold flex items-center gap-2">
              <Sparkles className="size-5 text-amber-500" /> Extracted Financial Lines & Spine Routing
            </DialogTitle>
            <div className="flex items-center gap-2">
              {!isExtracting && items.length > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 flex items-center gap-1">
                  <CheckCircle2 className="size-3" /> Auto-Extracted
                </span>
              )}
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
            <span>· Line-level 6-category spine routing & confidence review</span>
          </DialogDescription>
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
        ) : (
          <div className="space-y-4 py-2">
            {/* Irrelevant Document Alert */}
            {docMeta.isRelevant === false && (
              <div className="p-4 rounded-xl border border-destructive/20 text-xs space-y-1.5 bg-red-500/10 dark:bg-red-500/5">
                <div className="flex items-center gap-2 text-destructive dark:text-red-400 font-semibold text-sm">
                  <AlertTriangle className="size-4 shrink-0" />
                  <span>Document Irrelevant / Missing Financial Data</span>
                </div>
                <p className="text-muted-foreground leading-relaxed">
                  {docMeta.irrelevanceReason || "This document does not contain any recognizable financial, permit, or construction lines."}
                </p>
              </div>
            )}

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

                          {/* 2. 6-Category Spine Selector */}
                          <div className="flex items-center gap-1 bg-muted/40 border border-border rounded-lg px-1.5 py-0.5">
                            <span className="text-[9px] font-mono uppercase text-muted-foreground font-bold">Spine:</span>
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
                                  {c} · {SPINE_CATEGORIES[c].shortName}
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
                              value={it.subcategory || it.categoryName}
                              onChange={(e) => {
                                const newSub = e.target.value;
                                updateItem(realIdx, "subcategory", newSub);
                                const targetCat = SPINE_CATEGORIES[it.spineCategory || "CON"];
                                const found = targetCat?.subcategories.find((s) => s.name === newSub);
                                if (found) updateItem(realIdx, "costCode", found.defaultCostCode);
                              }}
                              className="h-6 rounded bg-transparent text-[11px] text-foreground font-medium cursor-pointer focus:outline-none max-w-[280px] sm:max-w-xs md:max-w-sm truncate"
                            >
                              {SPINE_CATEGORIES[it.spineCategory || "CON"]?.subcategories.map((sub) => (
                                <option key={sub.id} value={sub.name} className="bg-card text-foreground text-xs">
                                  {sub.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {/* Top Right Controls */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          {it.needsReview && (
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
                Net Qualified Amount (Excluding non-costs):
              </span>
              <span className="text-base font-bold font-mono text-foreground">
                {formatMoney(totalSum)}
              </span>
            </div>
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center justify-end gap-3 pt-3 border-t border-border">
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
        </div>
      </DialogContent>
    </Dialog>
  );
}
