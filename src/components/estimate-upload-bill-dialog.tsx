import { BillPaymentTerms } from "@/components/bill-payment-terms";
import { matchVendorSmart } from "@/lib/vendor-matching";
import React, { useState, useEffect, useMemo } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumericInput } from "@/components/ui/numeric-input";
import { VendorPicker } from "@/components/vendor-picker";
import { getVendorBillTerms, useBillActions } from "@/hooks/use-estimate-bills";
import { useCompanyVendors } from "@/hooks/use-company-vendors";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Upload,
  Paperclip,
  FileText,
  Loader2,
  X,
  CheckCircle2,
  Sparkles,
  Wand2,
  ChevronDown,
  ChevronUp,
  Receipt,
  Calendar as CalendarIcon,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar as CalendarPicker } from "@/components/ui/calendar";
import { resolveItemSpineCategory } from "@/routes/_authenticated/estimates.$estimateId";
import { SPINE_CATEGORIES } from "@/lib/cost-categories";
import {
  SearchableEstimateSelector,
  type EstimateItemSummary,
} from "@/components/document-extraction-modal";

// Format date to local calendar ISO YYYY-MM-DD avoiding UTC date shifts
const today = () => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

function parseDateFlexible(val: string): Date | null {
  if (!val || typeof val !== "string" || !val.trim()) return null;
  const s = val.trim();

  // 1. ISO format YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10) - 1;
    const d = parseInt(isoMatch[3], 10);
    const dt = new Date(y, m, d);
    if (!isNaN(dt.getTime())) return dt;
  }

  // 2. US format MM/DD/YYYY or MM-DD-YYYY or M/D/YY
  const usMatch = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (usMatch) {
    const m = parseInt(usMatch[1], 10) - 1;
    const d = parseInt(usMatch[2], 10);
    let y = parseInt(usMatch[3], 10);
    if (y < 100) y += 2000;
    const dt = new Date(y, m, d);
    if (!isNaN(dt.getTime())) return dt;
  }

  // 3. Fallback standard Date parse
  const dt = new Date(s);
  if (!isNaN(dt.getTime())) return dt;

  return null;
}

function formatDateToIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isInvoiceReference(value: string, reference = "", documentName = ""): boolean {
  const normalized = value.trim().toLowerCase();
  const normalizedReference = reference.trim().toLowerCase();
  const normalizedDocument = documentName.replace(/\.[^/.]+$/, "").trim().toLowerCase();
  return Boolean(
    !normalized ||
    (normalizedReference && normalized === normalizedReference) ||
    (normalizedDocument && normalized === normalizedDocument) ||
    /^(?:inv(?:oice)?|bill|receipt)[\s#._-]*[a-z0-9-]+(?:\s*\(\d+\))?$/i.test(value.trim()),
  );
}

export function EstimateUploadBillDialog({
  estimateId: propEstimateId,
  dealId,
  items: propItems = [],
  trigger,
  preselectedItemId,
  onUploaded,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: {
  estimateId?: string | null;
  dealId?: string | null;
  items?: Array<{
    id: string;
    description: string;
    category_name?: string | null;
    line_type?: string | null;
    cost_code?: string | null;
    quantity?: number;
    unit_cost?: number;
  }>;
  trigger?: React.ReactNode;
  preselectedItemId?: string | null;
  onUploaded?: (itemId: string) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = (val: boolean) => {
    if (isControlled) {
      controlledOnOpenChange?.(val);
    } else {
      setInternalOpen(val);
    }
  };

  // If estimateId is not passed but dealId is, automatically query the active estimate for this deal
  const { data: activeEst } = useQuery({
    queryKey: ["deal-active-estimate", dealId],
    queryFn: async () => {
      if (!dealId) return null;
      const { data } = await supabase
        .from("estimates")
        .select("id, name")
        .eq("deal_id", dealId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      return data;
    },
    enabled: !!dealId && !propEstimateId,
  });

  const effectiveEstimateId = propEstimateId || activeEst?.id || "";

  // If items are not passed, query estimate_items for effectiveEstimateId
  const { data: fetchedItems = [] } = useQuery({
    queryKey: ["estimate-items-for-bill-dialog", effectiveEstimateId],
    queryFn: async () => {
      if (!effectiveEstimateId) return [];
      const { data } = await supabase
        .from("estimate_items")
        .select("id, description, category_name, line_type, quantity, unit_cost")
        .eq("estimate_id", effectiveEstimateId)
        .order("sort_order", { ascending: true });
      return data || [];
    },
    enabled: !!effectiveEstimateId && (!propItems || propItems.length === 0),
  });

  const effectiveItems = propItems && propItems.length > 0 ? propItems : fetchedItems;

  const normalizedItems = useMemo<EstimateItemSummary[]>(() => {
    return effectiveItems.map((it) => {
      const codeMatch = (it.description || "").match(/^\[([a-zA-Z0-9_-]+)\]/);
      const code = (it as any).cost_code || (codeMatch ? codeMatch[1] : null);
      return {
        id: it.id,
        description: it.description,
        category_name: it.category_name,
        line_type: it.line_type,
        cost_code: code,
        quantity: it.quantity,
        unit_cost: it.unit_cost,
      };
    });
  }, [effectiveItems]);

  const { create } = useBillActions(effectiveEstimateId, dealId);
  const { data: companyVendors = [] } = useCompanyVendors();
  const qc = useQueryClient();

  const [selectedItemId, setSelectedItemId] = useState<string>(preselectedItemId || "");
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [vendorName, setVendorName] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDateOverride, setDueDateOverride] = useState<string | undefined>();
  const [billDate, setBillDate] = useState(today());
  const [reference, setReference] = useState("");
  const [paymentStatus, setPaymentStatus] = useState<string>("unpaid");
  const [unmatchedVendorWarning, setUnmatchedVendorWarning] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);

  // Sync selected item when preselectedItemId changes; NEVER silently fallback to first item
  useEffect(() => {
    if (preselectedItemId) {
      setSelectedItemId(preselectedItemId);
    }
  }, [preselectedItemId]);

  // Foreman AI Extraction States
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractedSummary, setExtractedSummary] = useState<string | null>(null);
  const [manualExtractText, setManualExtractText] = useState("");
  const [showManualAiBox, setShowManualAiBox] = useState(false);

  // When dialog opens, reset or initialize
  const handleOpenChange = (isOpen: boolean) => {
    setOpen(isOpen);
    if (isOpen) {
      if (preselectedItemId) setSelectedItemId(preselectedItemId);
    } else {
      setSelectedFile(null);
      setAmount("");
      setReference("");
      setBillDate(today());
      setDueDateOverride(undefined);
      setVendorName("");
      setVendorId(null);
      setExtractedSummary(null);
      setManualExtractText("");
      setShowManualAiBox(false);
      setCalendarOpen(false);
    }
  };

  // Helper to match cost line item based on extracted info
  const matchCostLine = (extracted: any, cleanName?: string) => {
    if (!normalizedItems || normalizedItems.length === 0) return;
    const searchTerms: string[] = [];

    if (extracted?.items?.[0]?.description) {
      searchTerms.push(extracted.items[0].description.toLowerCase());
    }
    if (extracted?.items?.[0]?.subcategory) {
      searchTerms.push(extracted.items[0].subcategory.toLowerCase());
    }
    if (extracted?.vendor) {
      searchTerms.push(extracted.vendor.toLowerCase());
    }
    if (cleanName) {
      searchTerms.push(cleanName.toLowerCase());
    }

    const combinedSearch = searchTerms.join(" ");

    let matched = normalizedItems.find((it) => {
      const descWords = `${it.description} ${it.category_name || ""}`.toLowerCase().split(/[^a-z0-9]+/);
      return descWords.some((w) => w.length > 3 && combinedSearch.includes(w));
    });

    if (!matched) {
      if (/drywall|paint|interior|sheetrock|tape/i.test(combinedSearch)) {
        matched = normalizedItems.find((i) => /paint|drywall|finish|sheetrock/i.test(`${i.description} ${i.category_name}`));
      } else if (/fram|lumber|stud|sheathing/i.test(combinedSearch)) {
        matched = normalizedItems.find((i) => /fram|lumber|wood/i.test(`${i.description} ${i.category_name}`));
      } else if (/concrete|foundation|slab|pour/i.test(combinedSearch)) {
        matched = normalizedItems.find((i) => /concrete|foundation|slab/i.test(`${i.description} ${i.category_name}`));
      } else if (/plumb|pipe|drain/i.test(combinedSearch)) {
        matched = normalizedItems.find((i) => /plumb/i.test(`${i.description} ${i.category_name}`));
      } else if (/roof|shingle/i.test(combinedSearch)) {
        matched = normalizedItems.find((i) => /roof/i.test(`${i.description} ${i.category_name}`));
      } else if (/electr|panel|wire|lighting/i.test(combinedSearch)) {
        matched = normalizedItems.find((i) => /electr|light/i.test(`${i.description} ${i.category_name}`));
      } else if (/hvac|mechanical|heat|cool/i.test(combinedSearch)) {
        matched = normalizedItems.find((i) => /hvac|mech/i.test(`${i.description} ${i.category_name}`));
      }
    }

    if (matched && !preselectedItemId) {
      setSelectedItemId(matched.id);
    }
  };

  // Run Foreman extraction on an uploaded File
  const handleFileChosen = async (file: File) => {
    setSelectedFile(file);
    const cleanName = file.name.replace(/\.[^/.]+$/, "").replace(/[_-]/g, " ");

    // Pre-populate reference with filename initially
    if (!reference) setReference(cleanName);

    setIsExtracting(true);
    setExtractedSummary(null);

    try {
      // Read file to base64
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const res = reader.result as string;
          const base64 = res.split(",")[1] || "";
          resolve(base64);
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const sessionRes = await supabase.auth.getSession();
      const token = sessionRes.data?.session?.access_token;
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) headers["Authorization"] = `Bearer ${token}`;

      const res = await fetch("/api/extract-document", {
        method: "POST",
        headers,
        body: JSON.stringify({
          doc_name: file.name,
          base64_data: base64Data,
          mime_type: file.type || "application/pdf",
        }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.isRelevant === false) {
          toast.info("Manual Entry Ready", {
            description: data.irrelevanceReason || "Please verify the bill amount, vendor, and reference number below.",
          });
          setExtractedSummary(data.vendor ? `File attached: ${data.vendor}` : "File attached — verify details below");
          if (data.vendor && !vendorName) setVendorName(data.vendor);
          if (data.docNumber && !reference) setReference(data.docNumber);
          return;
        }

        if (data.isRelevant !== false) {
          // Amount parsing helper
          const parseMoney = (val: unknown): number | null => {
            if (typeof val === "number" && !isNaN(val)) return val;
            if (typeof val === "string") {
              const cleaned = val.replace(/[^0-9.-]/g, "");
              const n = parseFloat(cleaned);
              return isNaN(n) ? null : n;
            }
            return null;
          };

          const rawTotal = parseMoney(data.grandTotal);
          const rawSubtotal = parseMoney(data.subtotal);
          const rawTax = parseMoney(data.taxAmount);

          let extractedAmount = rawTotal ?? rawSubtotal;
          if (rawTax !== null && extractedAmount !== null && Math.abs(extractedAmount - rawTax) < 1 && rawSubtotal && rawSubtotal > rawTax) {
            extractedAmount = rawSubtotal + rawTax;
          }

          if (typeof extractedAmount === "number" && extractedAmount > 0) {
            setAmount(extractedAmount.toFixed(2));
          }

          // Reference # (e.g. INV0161)
          if (data.docNumber) {
            setReference(String(data.docNumber));
          }

          // Date
          if (data.docDate) {
            setBillDate(data.docDate);
          }

          // Vendor
          if (data.vendor) {
            const cleanVendor = String(data.vendor).replace(/\.pdf$/i, "").trim();
            const foundV = companyVendors.find(
              (v) => v.name.toLowerCase() === cleanVendor.toLowerCase()
            );
            if (foundV) {
              setVendorId(foundV.id);
              setVendorName(foundV.name);
            } else if (isInvoiceReference(cleanVendor, String(data.docNumber || ""), cleanName)) {
              if (!data.docNumber && !reference) setReference(cleanVendor);
              setVendorName("");
            } else {
              setVendorName(cleanVendor);
            }
          }

          // Cost Line Item Match (HVAC, Mechanical, etc.)
          matchCostLine(data, cleanName);

          const summaryParts = [];
          if (data.vendor) summaryParts.push(String(data.vendor).replace(/\.pdf$/i, ""));
          if (extractedAmount) summaryParts.push(`$${extractedAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
          if (data.docNumber) summaryParts.push(`#${data.docNumber}`);

          setExtractedSummary(summaryParts.join(" · ") || "Invoice data extracted");
          toast.success("✨ Foreman extracted invoice details!");
          return;
        }
      }
    } catch (err) {
      console.warn("[Foreman Extract] File extraction error:", err);
    } finally {
      setIsExtracting(false);
    }

    // Fallback regex detection
    const vendorMatch = cleanName.match(/^([A-Za-z0-9\s&]+?)(?:\s+(?:invoice|bill|receipt|statement|sample))/i);
    if (vendorMatch && vendorMatch[1] && !vendorName) {
      setVendorName(vendorMatch[1].trim());
    }
    matchCostLine(null, cleanName);
  };

  // Run Foreman extraction on manual text entry (Requirement 16)
  const handleManualForemanExtract = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = manualExtractText.trim();
    if (!text) {
      toast.error("Please enter invoice text, receipt notes, or paste details to extract.");
      return;
    }

    setIsExtracting(true);
    setExtractedSummary(null);

    try {
      const sessionRes = await supabase.auth.getSession();
      const token = sessionRes.data?.session?.access_token;
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) headers["Authorization"] = `Bearer ${token}`;

      const res = await fetch("/api/extract-document", {
        method: "POST",
        headers,
        body: JSON.stringify({
          raw_text: text,
          doc_name: "Manual Bill Entry",
        }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.isRelevant === false) {
          toast.error("Foreman could not extract bill data", {
            description: data.irrelevanceReason || "The provided text does not contain recognizable invoice amounts or financial items.",
          });
          return;
        }

        const extractedAmount = data.grandTotal ?? data.subtotal;

        if (typeof extractedAmount === "number" && extractedAmount > 0) {
          setAmount(extractedAmount.toFixed(2));
        }

        if (data.docNumber) {
          setReference(String(data.docNumber));
        }

        if (data.docDate) {
          setBillDate(data.docDate);
        }

        if (data.vendor) {
          const extractedVendor = String(data.vendor).trim();
          const foundV = companyVendors.find(
            (v) => v.name.toLowerCase() === extractedVendor.toLowerCase()
          );
          if (foundV) {
            setVendorId(foundV.id);
            setVendorName(foundV.name);
          } else if (isInvoiceReference(extractedVendor, String(data.docNumber || ""))) {
            if (!data.docNumber && !reference) setReference(extractedVendor);
            setVendorName("");
          } else {
            setVendorName(extractedVendor);
          }
        }

        matchCostLine(data, text);

        const summaryParts = [];
        if (data.vendor) summaryParts.push(data.vendor);
        if (extractedAmount) summaryParts.push(`$${extractedAmount.toLocaleString()}`);
        if (data.docNumber) summaryParts.push(`#${data.docNumber}`);

        setExtractedSummary(summaryParts.join(" · ") || "Extracted bill details");
        toast.success("✨ Foreman extracted bill from manual entry!");
        setShowManualAiBox(false);
      } else {
        toast.error("Foreman could not extract bill data from this text.");
      }
    } catch (err) {
      toast.error("Failed to run Foreman extraction.");
    } finally {
      setIsExtracting(false);
    }
  };

  const submit = async () => {
    let activeItemId = selectedItemId;
    if (!activeItemId) {
      if (normalizedItems.length > 0) {
        activeItemId = normalizedItems[0].id;
      } else {
        activeItemId = "NEW";
      }
    }
    const val = Number(amount);
    if (!Number.isFinite(val) || val < 0) {
      toast.error("Please enter a valid bill amount.");
      return;
    }

    setUploading(true);
    try {
      let storagePath: string | null = null;
      let docUrl: string | null = null;
      let docName = selectedFile?.name || (reference ? `${reference}.pdf` : "Manual-Bill-Entry.pdf");

      if (selectedFile) {
        const safe = selectedFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `${dealId || "general"}/bills/${Date.now()}-${safe}`;

        const { error: upErr } = await supabase.storage
          .from("deal-files")
          .upload(path, selectedFile, { upsert: true });

        if (upErr) {
          console.warn("Storage upload error:", upErr);
        } else {
          storagePath = path;
          const { data: signed } = await supabase.storage
            .from("deal-files")
            .createSignedUrl(path, 60 * 60 * 24 * 365);
          docUrl = signed?.signedUrl || null;

          // Register in deal documents
          if (dealId) {
            try {
              const { data: deal } = await supabase
                .from("deals")
                .select("documents")
                .eq("id", dealId)
                .maybeSingle();

              const existing = Array.isArray(deal?.documents) ? deal.documents : [];
              const newDoc = {
                id: `doc_${Date.now()}`,
                name: selectedFile.name,
                size: selectedFile.size,
                type: selectedFile.type,
                folder: "Bills & Invoices",
                category: "Estimates & Invoices",
                storage_path: path,
                added_at: new Date().toISOString(),
                url: docUrl,
              };
              await supabase
                .from("deals")
                .update({ documents: [newDoc, ...existing] })
                .eq("id", dealId);
            } catch {}
          }
        }
      }

      const parsedDate = parseDateFlexible(billDate);
      const normalizedDate = parsedDate ? formatDateToIso(parsedDate) : (billDate.trim() || today());
      const vendorTerms = getVendorBillTerms(
        normalizedDate,
        companyVendors.find((vendor) => vendor.id === vendorId) ?? null,
      );

      let finalItemId: string | null = activeItemId;
      if (activeItemId === "UNASSIGNED") {
        finalItemId = null;
      } else if (finalItemId === "NEW" || !finalItemId) {
        if (!effectiveEstimateId) {
          throw new Error("No active estimate found for this deal. Please create or link an estimate first.");
        }
        const { data: auth } = await supabase.auth.getUser();
        const userId = auth.user?.id;
        if (!userId) {
          throw new Error("You must be signed in to create an estimate item.");
        }
        const { data: newItem, error: newItemErr } = await supabase
          .from("estimate_items")
          .insert({
            estimate_id: effectiveEstimateId,
            owner_id: userId,
            category: "materials",
            description: vendorName ? `${vendorName.trim()} - Bill` : "Manual Bill Line Item",
            category_name: "Standard Hard Costs & Finishes",
            line_type: "material",
            quantity: 1,
            unit: "ea",
            unit_cost: val,
            sort_order: (effectiveItems.length || 0) + 1,
          })
          .select("id, description")
          .single();

        if (newItemErr || !newItem) {
          throw new Error(newItemErr?.message || "Failed to create new estimate cost line.");
        }
        finalItemId = newItem.id;
      }

      await create({
        itemId: finalItemId,
        status: paymentStatus || "unpaid",
        amount: val,
        billDate: normalizedDate,
        dueDate: dueDateOverride === undefined ? vendorTerms.due_date : dueDateOverride || null,
        retainagePct: vendorTerms.retainage_pct,
        paymentTerms: vendorTerms.payment_terms,
        netDays: vendorTerms.net_days,
        depositPct: vendorTerms.deposit_pct,
        vendorId,
        vendorName:
          companyVendors.find((vendor) => vendor.id === vendorId)?.name ||
          (isInvoiceReference(vendorName, reference, docName) ? null : vendorName.trim() || null),
        reference: reference.trim() || null,
        documentName: docName,
        documentUrl: docUrl,
        storagePath: storagePath,
      });

      const matchedDesc =
        finalItemId
          ? normalizedItems.find((i) => i.id === finalItemId)?.description || (vendorName ? `${vendorName.trim()} - Bill` : "cost line")
          : "Unassigned / Pending Match";
      toast.success(finalItemId ? `Bill saved & attached to "${matchedDesc}"!` : `Bill saved as unassigned (pending line match)!`);
      if (finalItemId) onUploaded?.(finalItemId);
      if (effectiveEstimateId) {
        qc.invalidateQueries({ queryKey: ["estimate-bills", effectiveEstimateId] });
        qc.invalidateQueries({ queryKey: ["estimate-items-for-bill-dialog", effectiveEstimateId] });
        qc.invalidateQueries({ queryKey: ["estimate_items", effectiveEstimateId] });
        qc.invalidateQueries({ queryKey: ["estimate", effectiveEstimateId] });
        qc.invalidateQueries({ queryKey: ["estimates"] });
      }
      if (dealId) {
        qc.invalidateQueries({ queryKey: ["deal-documents", dealId] });
        qc.invalidateQueries({ queryKey: ["deal", dealId] });
      }
      setOpen(false);
    } catch (err: any) {
      toast.error(err.message || "Failed to upload bill.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {!isControlled && (
        <DialogTrigger asChild>
          {trigger ?? (
            <Button size="sm" variant="outline" className="h-8 gap-1.5 font-mono text-xs font-semibold">
              <Upload className="size-3.5 text-accent-yellow" />
              <span>Upload Bill</span>
            </Button>
          )}
        </DialogTrigger>
      )}
      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-lg p-5 max-h-[90vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2 pr-6">
            <DialogTitle className="text-base font-display flex items-center gap-2">
              <Receipt className="size-4 text-primary shrink-0" />
              <span>Manual Bill Entry & Attach</span>
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs text-muted-foreground">
            Enter a bill, invoice, or receipt and attach it directly to an estimate cost line without leaving the deal.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2 w-full min-w-0">
          {/* File Picker */}
          <div className="space-y-1.5 w-full min-w-0">
            <div className="flex items-center justify-between">
              <Label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                Select or Drop Bill / Invoice Document
              </Label>
              {isExtracting && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary animate-pulse">
                  <Loader2 className="size-3 animate-spin" />
                  Foreman Extracting…
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 w-full min-w-0">
              <label className="flex h-12 flex-1 min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border-2 border-dashed border-border/80 bg-card px-3 text-xs font-mono text-muted-foreground hover:bg-muted/30 hover:border-primary/50 transition overflow-hidden">
                <Paperclip className="size-4 text-primary shrink-0" />
                <div className="min-w-0 flex-1 truncate">
                  {selectedFile ? (
                    <span className="text-foreground font-semibold flex items-center gap-1.5 min-w-0 truncate">
                      <FileText className="size-3.5 text-emerald-500 shrink-0" />
                      <span className="truncate">{selectedFile.name}</span>
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        ({(selectedFile.size / 1024).toFixed(0)} KB)
                      </span>
                    </span>
                  ) : (
                    <span className="truncate">Click to select bill or drop file here</span>
                  )}
                </div>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFileChosen(f);
                  }}
                />
              </label>
              {selectedFile && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-12 px-2 text-muted-foreground hover:text-destructive shrink-0"
                  onClick={() => {
                    setSelectedFile(null);
                    setExtractedSummary(null);
                  }}
                >
                  <X className="size-4" />
                </Button>
              )}
            </div>
          </div>

          {/* Foreman Extraction Status Banner */}
          {extractedSummary && (
            <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-900 dark:text-emerald-200">
              <div className="flex items-center gap-2 truncate">
                <Sparkles className="size-3.5 text-emerald-600 shrink-0" />
                <span className="font-medium truncate">Foreman Extracted: {extractedSummary}</span>
              </div>
              <button
                type="button"
                onClick={() => setExtractedSummary(null)}
                className="text-muted-foreground hover:text-foreground shrink-0"
              >
                <X className="size-3" />
              </button>
            </div>
          )}

          {/* Foreman Extract for Manual Entry (Requirement 16) */}
          <div className="rounded-xl border border-primary/20 bg-primary/[0.03] p-2.5 space-y-2">
            <button
              type="button"
              onClick={() => setShowManualAiBox((prev) => !prev)}
              className="w-full flex items-center justify-between text-xs font-semibold text-primary hover:text-primary/80 transition"
            >
              <span className="flex items-center gap-1.5">
                <Wand2 className="size-3.5" />
                <span>Foreman Extract for Manual Entry</span>
              </span>
              {showManualAiBox ? (
                <ChevronUp className="size-3.5 text-muted-foreground" />
              ) : (
                <ChevronDown className="size-3.5 text-muted-foreground" />
              )}
            </button>

            {showManualAiBox && (
              <div className="space-y-2 pt-1">
                <p className="text-[11px] text-muted-foreground leading-snug">
                  Paste invoice text, email snippet, or receipt description. Foreman will automatically fill the line item, amount, date, vendor, and reference.
                </p>
                <div className="flex gap-2">
                  <Input
                    value={manualExtractText}
                    onChange={(e) => setManualExtractText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleManualForemanExtract();
                      }
                    }}
                    placeholder='e.g. "Signature Drywall Inv #1143 on 06/26/2026 for $17,332.85 for interior paint"'
                    className="text-xs bg-background h-8 font-mono"
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleManualForemanExtract()}
                    disabled={isExtracting || !manualExtractText.trim()}
                    className="h-8 px-3 text-xs gap-1 font-semibold shrink-0"
                  >
                    {isExtracting ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <Sparkles className="size-3" />
                    )}
                    <span>Extract</span>
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Line item target selection */}
          <div className="space-y-1.5 w-full min-w-0">
            <div className="flex items-center justify-between">
              <Label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                Assign to Estimate Cost Line
              </Label>
              <span className="text-[10px] text-muted-foreground font-mono">
                {normalizedItems.length} lines available
              </span>
            </div>
            <SearchableEstimateSelector
              value={selectedItemId}
              onChange={(newId) => setSelectedItemId(newId)}
              items={normalizedItems}
            />
          </div>

          {/* Amount & Date (Requirement 17: Allow manual typing or calendar selection) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full min-w-0">
            <div className="space-y-1.5 min-w-0">
              <Label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                Bill Amount ($)
              </Label>
              <NumericInput
                value={amount}
                onCommit={setAmount}
                placeholder="0.00"
                className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm font-mono shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring min-w-0"
              />
            </div>
            <div className="space-y-1.5 min-w-0">
              <Label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                Bill Date
              </Label>
              <div className="relative flex items-center w-full min-w-0">
                <Input
                  type="text"
                  value={billDate}
                  onChange={(e) => setBillDate(e.target.value)}
                  placeholder="MM/DD/YYYY or YYYY-MM-DD"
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
                  <PopoverContent className="w-auto p-0 z-[100]" align="end">
                    <CalendarPicker
                      mode="single"
                      selected={parseDateFlexible(billDate) || undefined}
                      onSelect={(d) => {
                        if (d) {
                          setBillDate(formatDateToIso(d));
                          setCalendarOpen(false);
                        }
                      }}
                      className="p-3 pointer-events-auto"
                    />
                  </PopoverContent>
                </Popover>
              </div>
            </div>
          </div>

          {/* Vendor, Reference & Status */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full min-w-0">
            <div className="space-y-1.5 min-w-0">
              <Label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                Vendor
              </Label>
              <div className="rounded-md border border-input bg-card min-w-0 overflow-hidden">
                <VendorPicker
                  value={vendorId}
                  fallbackName={vendorName}
                  onChange={(id) => {
                    setVendorId(id);
                    setVendorName(id ? companyVendors.find((vendor) => vendor.id === id)?.name || "" : "");
                  }}
                  className="w-full min-w-0"
                />
              </div>
            </div>
            <div className="space-y-1.5 min-w-0">
              <Label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                Invoice / Reference #
              </Label>
              <Input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="e.g. INV-2026-081 or PO-001"
                className="font-mono text-xs w-full min-w-0 bg-card"
              />
            </div>
            <div className="space-y-1.5 min-w-0">
              <Label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                Status
              </Label>
              <select
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-xs font-mono shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="unpaid">Unpaid / Bill</option>
                <option value="committed">Committed / PO</option>
                <option value="paid">Paid in Full</option>
              </select>
            </div>
          </div>
        </div>

        {(() => {
          const parsedBillDate = parseDateFlexible(billDate);
          const terms = getVendorBillTerms(
            parsedBillDate ? formatDateToIso(parsedBillDate) : billDate,
            companyVendors.find((vendor) => vendor.id === vendorId),
          );
          return <BillPaymentTerms dueDate={dueDateOverride ?? terms.due_date ?? ""} onDueDateChange={setDueDateOverride} paymentTerms={terms.payment_terms} amount={Number(amount)} retainagePct={terms.retainage_pct} />;
        })()}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-border mt-2 w-full">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setOpen(false)}
            disabled={uploading}
            className="text-xs"
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={submit}
            disabled={uploading}
            className="text-xs gap-1.5 font-mono font-semibold"
          >
            {uploading ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                Uploading…
              </>
            ) : (
              <>
                <CheckCircle2 className="size-3.5" />
                Save & Attach Bill
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
