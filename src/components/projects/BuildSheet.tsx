import React, { useState, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  SpineCategory,
  SPINE_CATEGORIES,
  getSpineCategory,
  getAllSubcategories,
  findCostCodeForSubcategory,
  fmtMoney,
  fmtMoneyExact,
  fmtPct,
} from "@/lib/cost-categories";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";
import { LAUNCH_FLAGS } from "@/lib/feature-flags";
import { useEstimateBills, openBillDocument, type EstimateBill } from "@/hooks/use-estimate-bills";
import {
  FileText,
  DollarSign,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Plus,
  Trash2,
  RefreshCw,
  Edit3,
  Layers,
  ArrowUpRight,
  ShieldAlert,
  Info,
  Calendar,
  Building2,
  Upload,
  X,
  Paperclip,
  ArrowLeft,
} from "lucide-react";

export interface ProjectCostItem {
  id: string;
  project_id: string;
  deal_id?: string | null;
  estimate_id?: string | null;
  owner_id: string;
  spine_category: SpineCategory;
  subcategory: string;
  cost_code?: string | null;
  description: string;
  vendor?: string | null;
  invoice_number?: string | null;
  doc_date?: string | null;
  quantity: number;
  unit: string;
  unit_cost?: number | null;
  amount: number;
  source_type: "extracted" | "manual" | "contract";
  source_doc_name?: string | null;
  source_doc_id?: string | null;
  source_storage_path?: string | null;
  confidence_score?: number | null;
  needs_review?: boolean;
  audit_note?: string | null;
  is_excluded?: boolean;
  created_at: string;
  updated_at: string;
}

interface BuildSheetProps {
  project: {
    id: string;
    name: string;
    contract_value?: number | null;
    budget_allocated?: number | null;
    finished_living_sf?: number | null;
    gross_construction_sf?: number | null;
    estimate_id?: string | null;
    budget_by_category?: Record<string, number> | null;
  };
  projectId: string;
  estimateId?: string | null;
  dealId?: string | null;
  canViewVendorPricing?: boolean;
  canViewMargins?: boolean;
}

export function BuildSheet({
  project,
  projectId,
  estimateId: propEstimateId,
  dealId,
  canViewVendorPricing = true,
  canViewMargins = true,
}: BuildSheetProps) {
  const qc = useQueryClient();
  const effectiveEstimateId = propEstimateId || project.estimate_id || null;
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({
    CON: true,
    ACQ: true,
  });
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ProjectCostItem | null>(null);

  // Form State for Manual Add
  const [newCategory, setNewCategory] = useState<SpineCategory>("CON");
  const [newSubcategory, setNewSubcategory] = useState<string>("16-category hard cost structure (existing estimate)");
  const [newCostCode, setNewCostCode] = useState<string>("06-1000");
  const [newDescription, setNewDescription] = useState<string>("");
  const [newVendor, setNewVendor] = useState<string>("");
  const [newInvoiceNumber, setNewInvoiceNumber] = useState<string>("");
  const [newDocDate, setNewDocDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [newQuantity, setNewQuantity] = useState<number>(1);
  const [newUnit, setNewUnit] = useState<string>("ea");
  const [newUnitCost, setNewUnitCost] = useState<string>("");
  const [newAmount, setNewAmount] = useState<string>("");
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [attachingItemId, setAttachingItemId] = useState<string | null>(null);
  const rowFileInputRef = React.useRef<HTMLInputElement>(null);
  const [activeUploadTargetItemId, setActiveUploadTargetItemId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // 1. Fetch live Project Cost Items
  const { data: costItems = [], isLoading, refetch } = useQuery({
    queryKey: ["project_cost_items", projectId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("project_cost_items" as any)
        .select("*")
        .eq("project_id", projectId)
        .order("doc_date", { ascending: false });
      if (error) {
        console.warn("[BuildSheet] Query warning:", error.message);
        return [] as ProjectCostItem[];
      }
      return (data ?? []) as unknown as ProjectCostItem[];
    },
  });

  // 2. Fetch linked Estimate Items for category baseline budgets & drill-down
  const { data: estimateItems = [] } = useQuery({
    queryKey: ["project_estimate_items", effectiveEstimateId],
    enabled: !!effectiveEstimateId,
    queryFn: async () => {
      const { data } = await supabase
        .from("estimate_items")
        .select("id, description, category, category_name, cost_code, unit, unit_cost, quantity, markup_pct")
        .eq("estimate_id", effectiveEstimateId!);
      return (data ?? []) as any[];
    },
  });

  // 2b. Fetch recorded Estimate Bills for the project / estimate
  const { bills: estimateBills = [] } = useEstimateBills(effectiveEstimateId || "", dealId);

  // Map estimate items by id for fast lookup
  const estimateItemsById = useMemo(() => {
    const map = new Map<string, any>();
    for (const it of estimateItems) {
      if (it.id) map.set(it.id, it);
    }
    return map;
  }, [estimateItems]);

  // Unified items list: combines explicit project_cost_items with recorded estimate bills
  const allCostItems = useMemo<ProjectCostItem[]>(() => {
    const items = [...costItems];
    const existingBillIds = new Set(
      costItems
        .filter((c) => c.source_doc_id || c.invoice_number)
        .map((c) => c.source_doc_id || c.invoice_number)
    );

    for (const b of estimateBills) {
      if ((b.status || "").toLowerCase() === "void") continue;
      // Skip if this bill is already represented in project_cost_items
      if (existingBillIds.has(b.id) || existingBillIds.has(b.reference)) continue;

      const linkedItem = b.item_id ? estimateItemsById.get(b.item_id) : null;
      const catStr = String(linkedItem?.category || linkedItem?.category_name || "").toUpperCase();
      let spineCat: SpineCategory = "CON";
      if (catStr.includes("ACQ") || catStr.includes("LAND") || catStr.includes("TITLE")) spineCat = "ACQ";
      else if (catStr.includes("PRE") || catStr.includes("PERMIT") || catStr.includes("ARCH")) spineCat = "PRE";
      else if (catStr.includes("FIN") || catStr.includes("LOAN") || catStr.includes("INTEREST")) spineCat = "FIN";
      else if (catStr.includes("HOLD") || catStr.includes("TAX") || catStr.includes("INSUR")) spineCat = "HOLD";
      else if (catStr.includes("DIS") || catStr.includes("SALE") || catStr.includes("COMMISSION")) spineCat = "DIS";

      items.push({
        id: b.id,
        project_id: projectId,
        deal_id: dealId,
        estimate_id: effectiveEstimateId,
        owner_id: project.id,
        spine_category: spineCat,
        subcategory: linkedItem?.line_type || linkedItem?.category_name || "Direct Construction Invoices",
        cost_code: linkedItem?.cost_code || (spineCat === "CON" ? "06-1000" : spineCat),
        description: linkedItem?.description ? `${linkedItem.description} · ${b.reference || "Bill"}` : (b.reference || "Project Bill"),
        vendor: b.vendor_name || null,
        invoice_number: b.reference || null,
        doc_date: b.bill_date ? b.bill_date.slice(0, 10) : b.created_at ? b.created_at.slice(0, 10) : null,
        quantity: 1,
        unit: "ls",
        unit_cost: Number(b.amount) || 0,
        amount: Number(b.amount) || 0,
        source_type: "extracted",
        source_doc_name: b.document_name || (b.document_url ? "Invoice Document" : null),
        source_doc_id: b.id,
        source_storage_path: b.storage_path || null,
        confidence_score: 1.0,
        needs_review: false,
        audit_note: b.notes || null,
        is_excluded: false,
        created_at: b.created_at || new Date().toISOString(),
        updated_at: b.created_at || new Date().toISOString(),
      });
    }

    return items;
  }, [costItems, estimateBills, estimateItemsById, projectId, dealId, effectiveEstimateId, project.id]);

  const livingSf = Number(project.finished_living_sf) || Number(project.gross_construction_sf) || 0;
  const revenue = Number(project.contract_value) || 0;

  // 3. Baseline Budget Allocation per Category (derived from linked estimate, project target, or 0)
  const categoryBudgets = useMemo<Record<SpineCategory, number>>(() => {
    const custom = (project.budget_by_category || {}) as Record<string, number>;

    // If estimateItems exist from linked estimate, calculate dynamically from estimate
    if (estimateItems.length > 0) {
      const estMap: Record<SpineCategory, number> = {
        ACQ: custom.ACQ || 0,
        PRE: custom.PRE || 0,
        CON: custom.CON || 0,
        FIN: custom.FIN || 0,
        HOLD: custom.HOLD || 0,
        DIS: custom.DIS || 0,
        REV: custom.REV ?? revenue,
      };

      for (const item of estimateItems) {
        const qty = Number(item.quantity) || 1;
        const uc = Number(item.unit_cost) || 0;
        const markup = 1 + ((Number(item.markup_pct) || 0) / 100);
        const itemCost = qty * uc * markup;
        const catStr = String(item.category || item.category_name || "").toUpperCase();

        if (catStr.includes("ACQ") || catStr.includes("LAND") || catStr.includes("TITLE")) estMap.ACQ += itemCost;
        else if (catStr.includes("PRE") || catStr.includes("PERMIT") || catStr.includes("ARCH")) estMap.PRE += itemCost;
        else if (catStr.includes("FIN") || catStr.includes("LOAN") || catStr.includes("INTEREST")) estMap.FIN += itemCost;
        else if (catStr.includes("HOLD") || catStr.includes("TAX") || catStr.includes("INSUR")) estMap.HOLD += itemCost;
        else if (catStr.includes("DIS") || catStr.includes("SALE") || catStr.includes("COMMISSION")) estMap.DIS += itemCost;
        else estMap.CON += itemCost;
      }
      return estMap;
    }

    // If explicit project budget_allocated is set
    const baseBudget = Number(project.budget_allocated) || 0;
    if (baseBudget > 0) {
      return {
        ACQ: custom.ACQ ?? Math.round(baseBudget * 0.25),
        PRE: custom.PRE ?? Math.round(baseBudget * 0.08),
        CON: custom.CON ?? Math.round(baseBudget * 0.52),
        FIN: custom.FIN ?? Math.round(baseBudget * 0.07),
        HOLD: custom.HOLD ?? Math.round(baseBudget * 0.04),
        DIS: custom.DIS ?? Math.round(baseBudget * 0.04),
        REV: custom.REV ?? revenue,
      };
    }

    // Clean $0 default for new projects without linked estimates or allocated budget
    return {
      ACQ: custom.ACQ || 0,
      PRE: custom.PRE || 0,
      CON: custom.CON || 0,
      FIN: custom.FIN || 0,
      HOLD: custom.HOLD || 0,
      DIS: custom.DIS || 0,
      REV: custom.REV ?? revenue,
    };
  }, [project.budget_by_category, project.budget_allocated, estimateItems, revenue]);

  // 4. Aggregate Actuals per Category
  const categoryActuals = useMemo(() => {
    const map: Record<SpineCategory, number> = {
      ACQ: 0,
      PRE: 0,
      CON: 0,
      FIN: 0,
      HOLD: 0,
      DIS: 0,
      REV: 0,
    };

    for (const it of allCostItems) {
      if (it.is_excluded) continue;
      const cat = it.spine_category || "CON";
      map[cat] = (map[cat] || 0) + Number(it.amount || 0);
    }
    return map;
  }, [allCostItems]);

  // Overall Financial Totals (Summing the 6 cost categories)
  const spineCostCategories: SpineCategory[] = ["ACQ", "PRE", "CON", "FIN", "HOLD", "DIS"];
  const totalBudget = spineCostCategories.reduce((sum, cat) => sum + (categoryBudgets[cat] || 0), 0);
  const totalActuals = spineCostCategories.reduce(
    (sum, cat) => sum + (categoryActuals[cat] || 0),
    0
  );
  const netVariance = totalBudget > 0 ? totalBudget - totalActuals : totalActuals > 0 ? -totalActuals : 0;
  const netVariancePct = totalBudget > 0 ? ((totalActuals - totalBudget) / totalBudget) * 100 : 0;
  // Bug 6 Fix: Gross margin must reflect committed costs (totalBudget when actuals are 0, or actuals if they exceed budget)
  const committedCosts = totalActuals > 0 ? Math.max(totalActuals, totalBudget) : totalBudget;
  const grossMargin = revenue > 0 ? Math.max(0, revenue - committedCosts) : 0;
  const grossMarginPct = revenue > 0 ? (grossMargin / revenue) * 100 : 0;
  const budgetPerSf = livingSf > 0 ? Math.round(totalBudget / livingSf) : 0;
  const actualPerSf = livingSf > 0 ? Math.round(totalActuals / livingSf) : 0;
  const unverifiedItems = useMemo(
    () => allCostItems.filter((i) => i.needs_review && !i.is_excluded),
    [allCostItems]
  );

  // Toggle Category Accordion
  const toggleCategory = (code: string) => {
    setExpandedCategories((prev) => ({ ...prev, [code]: !prev[code] }));
  };

  // Open Document File
  const handleOpenDoc = async (item: ProjectCostItem) => {
    // Check if item originates from a bill
    const matchedBill = estimateBills.find((b) => b.id === item.id || b.id === item.source_doc_id);
    if (matchedBill) {
      await openBillDocument({
        storage_path: matchedBill.storage_path,
        document_url: matchedBill.document_url,
        document_name: matchedBill.document_name,
        dealId,
        amount: matchedBill.amount,
        vendor_name: matchedBill.vendor_name,
        bill_date: matchedBill.bill_date,
        reference: matchedBill.reference,
        notes: matchedBill.notes,
      });
      return;
    }

    if (item.source_storage_path) {
      try {
        const { data, error } = await supabase.storage
          .from("deal-files")
          .createSignedUrl(item.source_storage_path, 60 * 60);
        if (!error && data?.signedUrl) {
          window.open(data.signedUrl, "_blank");
          return;
        }
      } catch (err: any) {
        console.warn("[handleOpenDoc] Storage download warning:", err.message);
      }
    }
    toast.info(`Source: ${item.source_doc_name || "Invoice Record"} (Linked via Audit Trail)`);
  };

  // Reclassify Line Item Category & Subcategory
  const handleReclassify = async (itemId: string, newSpine: SpineCategory, newSub?: string) => {
    try {
      const targetCategory = SPINE_CATEGORIES[newSpine] || SPINE_CATEGORIES.CON;
      const sub = newSub || targetCategory.subcategories[0]?.name || "General";
      const foundSub = targetCategory.subcategories.find((s) => s.name === sub);
      const costCode = foundSub?.defaultCostCode || newSpine;

      const { error } = await supabase
        .from("project_cost_items" as any)
        .update({
          spine_category: newSpine,
          subcategory: sub,
          cost_code: costCode,
          updated_at: new Date().toISOString(),
        })
        .eq("id", itemId);

      if (error) throw error;
      toast.success(`Updated to ${newSpine} · ${sub}`);
      qc.invalidateQueries({ queryKey: ["project_cost_items", projectId] });
    } catch (err: any) {
      toast.error(err.message || "Reclassification failed");
    }
  };

  // Delete Line Item
  const handleDeleteItem = async (itemId: string) => {
    if (!window.confirm("Are you sure you want to delete this cost item?")) return;
    try {
      const { error } = await supabase
        .from("project_cost_items" as any)
        .delete()
        .eq("id", itemId);
      if (error) throw error;
      toast.success("Cost item removed");
      qc.invalidateQueries({ queryKey: ["project_cost_items", projectId] });
    } catch (err: any) {
      toast.error(err.message || "Delete failed");
    }
  };

  // Attach Document to Existing Line Item
  const handleAttachDocumentToLine = async (itemId: string, file: File) => {
    setAttachingItemId(itemId);
    try {
      const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `projects/${projectId}/${Date.now()}-${cleanName}`;
      const { error: uploadErr } = await supabase.storage
        .from("deal-files")
        .upload(path, file, { upsert: false });

      if (uploadErr) throw uploadErr;

      const { error: updateErr } = await supabase
        .from("project_cost_items" as any)
        .update({
          source_doc_name: file.name,
          source_storage_path: path,
          source_type: "extracted",
          updated_at: new Date().toISOString(),
        })
        .eq("id", itemId);

      if (updateErr) throw updateErr;

      toast.success(`Attached "${file.name}" to line item!`);
      qc.invalidateQueries({ queryKey: ["project_cost_items", projectId] });
    } catch (err: any) {
      toast.error(err.message || "Failed to attach document");
    } finally {
      setAttachingItemId(null);
      setActiveUploadTargetItemId(null);
    }
  };

  // Approve a low-confidence line item in Review Queue
  const handleApproveCostItem = async (itemId: string) => {
    try {
      const { error } = await supabase
        .from("project_cost_items" as any)
        .update({
          needs_review: false,
          audit_note: "Human-verified by project manager",
          updated_at: new Date().toISOString(),
        })
        .eq("id", itemId);

      if (error) throw error;
      toast.success("Cost item approved and verified!");
      qc.invalidateQueries({ queryKey: ["project_cost_items", projectId] });
    } catch (err: any) {
      toast.error(err.message || "Approval failed");
    }
  };

  // Handle Manual Add Submit
  const handleSaveManualCost = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = parseFloat(newAmount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      toast.error("Please enter a valid cost amount");
      return;
    }

    setIsSaving(true);
    try {
      const { data: user } = await supabase.auth.getUser();
      const userId = user?.user?.id;
      if (!userId) throw new Error("Please log in to add expenses");

      const qty = newQuantity > 0 ? newQuantity : 1;
      const unitCost = newUnitCost ? parseFloat(newUnitCost) : parsedAmount / qty;

      let sourceStoragePath: string | null = null;
      let sourceDocName: string | null = null;

      if (attachedFile) {
        const cleanName = attachedFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const uploadPath = `projects/${projectId}/${Date.now()}-${cleanName}`;
        const { error: uploadErr } = await supabase.storage
          .from("deal-files")
          .upload(uploadPath, attachedFile, { upsert: false });

        if (uploadErr) {
          console.warn("[handleSaveManualCost] Storage upload warning:", uploadErr.message);
        } else {
          sourceStoragePath = uploadPath;
          sourceDocName = attachedFile.name;
        }
      }

      const { error } = await supabase.from("project_cost_items" as any).insert({
        project_id: projectId,
        owner_id: userId,
        spine_category: newCategory,
        subcategory: newSubcategory,
        cost_code: newCostCode,
        description: newDescription || newSubcategory,
        vendor: newVendor || null,
        invoice_number: newInvoiceNumber || null,
        doc_date: newDocDate,
        quantity: qty,
        unit: newUnit,
        unit_cost: unitCost,
        amount: parsedAmount,
        source_type: attachedFile ? "extracted" : "manual",
        source_doc_name: sourceDocName,
        source_storage_path: sourceStoragePath,
        confidence_score: 1.0,
        needs_review: false,
        audit_note: attachedFile ? `Uploaded attachment: ${attachedFile.name}` : "Manually entered by user",
      });

      if (error) throw error;

      toast.success(attachedFile ? "Cost item & attached receipt posted!" : "Cost item added to Build Sheet");
      setAddModalOpen(false);
      setNewDescription("");
      setNewVendor("");
      setNewInvoiceNumber("");
      setNewAmount("");
      setNewUnitCost("");
      setAttachedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      qc.invalidateQueries({ queryKey: ["project_cost_items", projectId] });
    } catch (err: any) {
      toast.error(err.message || "Failed to save cost item");
    } finally {
      setIsSaving(false);
    }
  };

  const spineOrder: SpineCategory[] = ["ACQ", "PRE", "CON", "FIN", "HOLD", "DIS"];

  return (
    <section className="bg-card border border-border rounded-3xl p-6 lg:p-8 shadow-sm space-y-6">
      {/* 1. Header & Title Bar */}
      <div className="flex flex-col gap-4 border-b border-border/80 pb-5">
        {/* Navigation & Go Back Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (window.history.length > 1) {
                  window.history.back();
                } else {
                  window.location.href = project.estimate_id ? `/estimates/${project.estimate_id}` : "/projects";
                }
              }}
              className="h-8 text-xs font-mono font-semibold gap-1.5 border-border hover:bg-muted"
            >
              <ArrowLeft className="size-3.5" /> Go Back
            </Button>

            {project.estimate_id && (
              <Link to="/estimates/$estimateId" params={{ estimateId: project.estimate_id }}>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs font-mono gap-1.5 border-primary/30 text-primary hover:bg-primary/10 font-semibold"
                >
                  <FileText className="size-3.5" /> Back to Estimate
                </Button>
              </Link>
            )}

            <Link to="/projects">
              <Button
                variant="ghost"
                size="sm"
                className="h-8 text-xs font-mono gap-1.5 text-muted-foreground hover:text-foreground"
              >
                <Building2 className="size-3.5" /> All Projects
              </Button>
            </Link>

            {(project as any).deal_id && (
              <Link to="/deals/$dealId" params={{ dealId: (project as any).deal_id }}>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs font-mono gap-1.5 text-muted-foreground hover:text-foreground"
                >
                  Deal Card
                </Button>
              </Link>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => refetch()}
              className="text-xs gap-1.5 h-8 font-mono"
            >
              <RefreshCw className="size-3.5" /> Refresh
            </Button>
            <Button
              size="sm"
              onClick={() => setAddModalOpen(true)}
              className="text-xs gap-1.5 h-8 bg-primary text-primary-foreground font-display font-semibold"
            >
              <Plus className="size-3.5" /> Add Cost Item
            </Button>
          </div>
        </div>

        {/* Title and Description */}
        <div className="pt-1">
          <div className="flex items-center gap-2.5">
            <h2 className="font-display font-bold text-2xl tracking-tight text-foreground">
              The Build Sheet <span className="text-xs font-mono text-primary font-semibold px-2 py-0.5 rounded-full bg-primary/10 border border-primary/20">v1</span>
            </h2>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Six-category cost spine, real-time budget vs. actuals, line-level drill-down, and margin variance.
          </p>
        </div>
      </div>

      {/* Review Queue Alert Banner (Sprint 2 / R4) - Gated for L8 Launch Freeze */}
      {LAUNCH_FLAGS.REVIEW_QUEUE && unverifiedItems.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-amber-500 shadow-sm animate-in fade-in">
          <div className="flex items-center gap-2.5 font-medium">
            <AlertTriangle className="size-5 shrink-0 text-amber-500" />
            <div>
              <strong className="text-foreground">Document Review Queue:</strong>{" "}
              <span>{unverifiedItems.length} line item{unverifiedItems.length > 1 ? "s" : ""} require human confirmation (Low-confidence AI extraction).</span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                const ids = unverifiedItems.map((i) => i.id);
                const { error } = await supabase
                  .from("project_cost_items" as any)
                  .update({ needs_review: false, audit_note: "Batch approved by project manager" })
                  .in("id", ids);
                if (error) {
                  toast.error(error.message);
                } else {
                  toast.success(`Approved all ${ids.length} unverified line items!`);
                  qc.invalidateQueries({ queryKey: ["project_cost_items", projectId] });
                }
              }}
              className="h-8 text-xs font-mono bg-amber-500/20 text-amber-400 border-amber-500/40 hover:bg-emerald-500/20 hover:text-emerald-300 font-bold"
            >
              <CheckCircle2 className="size-3.5 mr-1.5" /> Approve All ({unverifiedItems.length})
            </Button>
          </div>
        </div>
      )}

      {/* 2. Top KPI Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {/* Revenue */}
        <div className="bg-muted/20 border border-border rounded-2xl p-4 flex flex-col justify-between">
          <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Contract Revenue</span>
          <div className="text-xl font-bold font-mono text-foreground mt-1">{fmtMoney(revenue)}</div>
          <span className="text-[10px] text-muted-foreground mt-1">
            {livingSf > 0 ? `${livingSf.toLocaleString()} SF living area` : "No SF specified"}
          </span>
        </div>

        {/* Budget vs Actuals */}
        <div className="bg-muted/20 border border-border rounded-2xl p-4 flex flex-col justify-between">
          <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Budget vs. Actuals</span>
          <div className="text-xl font-bold font-mono text-foreground mt-1">
            {fmtMoney(totalActuals)}{" "}
            <span className="text-xs font-normal text-muted-foreground">
              / {totalBudget > 0 ? fmtMoney(totalBudget) : "$0 baseline"}
            </span>
          </div>
          <div className="w-full bg-muted/50 h-1.5 rounded-full mt-2 overflow-hidden">
            <div
              className={`h-full ${totalActuals > totalBudget && totalBudget > 0 ? "bg-rose-500" : "bg-primary"}`}
              style={{
                width: `${
                  totalBudget > 0
                    ? Math.min(100, Math.round((totalActuals / totalBudget) * 100))
                    : totalActuals > 0
                    ? 100
                    : 0
                }%`,
              }}
            />
          </div>
        </div>

        {/* Variance */}
        <div className="bg-muted/20 border border-border rounded-2xl p-4 flex flex-col justify-between">
          <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Net Variance</span>
          {totalBudget === 0 && totalActuals === 0 ? (
            <>
              <div className="text-xl font-bold font-mono mt-1 text-muted-foreground">$0</div>
              <span className="text-[10px] font-mono text-muted-foreground">No baseline budget</span>
            </>
          ) : totalBudget === 0 && totalActuals > 0 ? (
            <>
              <div className="text-xl font-bold font-mono mt-1 text-rose-400">-{fmtMoney(totalActuals)}</div>
              <span className="text-[10px] font-mono text-rose-400">Unbudgeted actuals</span>
            </>
          ) : (
            <>
              <div className={`text-xl font-bold font-mono mt-1 ${netVariance >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                {netVariance >= 0 ? `+${fmtMoney(netVariance)}` : `-${fmtMoney(Math.abs(netVariance))}`}
              </div>
              <span className={`text-[10px] font-mono ${netVariance >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                {netVariance >= 0 ? "Under budget" : `${Math.abs(Math.round(netVariancePct))}% over budget`}
              </span>
            </>
          )}
        </div>

        {/* Gross Margin */}
        <div className="bg-muted/20 border border-border rounded-2xl p-4 flex flex-col justify-between">
          <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Gross Margin</span>
          {canViewMargins ? (
            <>
              <div className={`text-xl font-bold font-mono mt-1 ${grossMarginPct >= 15 ? "text-emerald-400" : "text-amber-400"}`}>
                {fmtMoney(grossMargin)} <span className="text-xs">({fmtPct(grossMarginPct)})</span>
              </div>
              <span className="text-[10px] text-muted-foreground mt-1">
                {totalActuals > 0 ? "Committed margin" : "Projected from budget"} · Target: 18–25%
              </span>
            </>
          ) : (
            <>
              <div className="text-sm font-bold font-mono mt-1 text-muted-foreground italic">
                Masked (Owner View)
              </div>
              <span className="text-[10px] text-muted-foreground mt-1">Contractor margin hidden</span>
            </>
          )}
        </div>

        {/* Cost per SF */}
        <div className="bg-muted/20 border border-border rounded-2xl p-4 flex flex-col justify-between col-span-2 lg:col-span-1">
          <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Cost per SF</span>
          <div className="text-xl font-bold font-mono text-foreground mt-1">
            ${actualPerSf} <span className="text-xs font-normal text-muted-foreground">/ SF {budgetPerSf > 0 ? `(est $${budgetPerSf})` : ""}</span>
          </div>
          <span className="text-[10px] font-mono text-muted-foreground mt-1">
            {livingSf === 0 ? "Specify SF in project" : actualPerSf <= budgetPerSf ? "On target" : `+$${actualPerSf - budgetPerSf}/SF variance`}
          </span>
        </div>
      </div>

      {/* 3. Six-Category Spine Table */}
      <div className="border border-border rounded-2xl overflow-hidden bg-background">
        <div className="overflow-x-auto custom-scrollbar">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/40 border-b border-border text-muted-foreground font-mono uppercase text-[10px] tracking-wider">
              <tr>
                <th className="py-3 px-4 w-8"></th>
                <th className="py-3 px-4">Spine Category</th>
                <th className="py-3 px-4 text-right">Budget ($)</th>
                <th className="py-3 px-4 text-right">Actuals ($)</th>
                <th className="py-3 px-4 text-right">Variance ($)</th>
                <th className="py-3 px-4 text-right">% Cost</th>
                <th className="py-3 px-4 text-right">$/SF</th>
                <th className="py-3 px-4 text-center">Items</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60 font-sans">
              {spineOrder.map((code) => {
                const catDef = SPINE_CATEGORIES[code];
                const budget = categoryBudgets[code] || 0;
                const actual = categoryActuals[code] || 0;
                const variance = budget - actual;
                const costPct = totalActuals > 0 ? (actual / totalActuals) * 100 : totalBudget > 0 ? (budget / totalBudget) * 100 : 0;
                const perSf = livingSf > 0 ? Math.round(actual / livingSf) : 0;
                const isOver = actual > budget;
                const isExpanded = !!expandedCategories[code];
                const itemsInCat = allCostItems.filter((it) => it.spine_category === code && !it.is_excluded);
                const budgetLinesInCat = estimateItems.filter((it: any) => {
                  const catStr = String(it.category || it.category_name || "").toUpperCase();
                  if (code === "ACQ") return catStr.includes("ACQ") || catStr.includes("LAND") || catStr.includes("TITLE");
                  if (code === "PRE") return catStr.includes("PRE") || catStr.includes("PERMIT") || catStr.includes("ARCH");
                  if (code === "FIN") return catStr.includes("FIN") || catStr.includes("LOAN") || catStr.includes("INTEREST");
                  if (code === "HOLD") return catStr.includes("HOLD") || catStr.includes("TAX") || catStr.includes("INSUR");
                  if (code === "DIS") return catStr.includes("DIS") || catStr.includes("SALE") || catStr.includes("COMMISSION");
                  if (code === "CON") {
                    return (
                      !catStr.includes("ACQ") &&
                      !catStr.includes("LAND") &&
                      !catStr.includes("TITLE") &&
                      !catStr.includes("PRE") &&
                      !catStr.includes("PERMIT") &&
                      !catStr.includes("ARCH") &&
                      !catStr.includes("FIN") &&
                      !catStr.includes("LOAN") &&
                      !catStr.includes("INTEREST") &&
                      !catStr.includes("HOLD") &&
                      !catStr.includes("TAX") &&
                      !catStr.includes("INSUR") &&
                      !catStr.includes("DIS") &&
                      !catStr.includes("SALE") &&
                      !catStr.includes("COMMISSION")
                    );
                  }
                  return false;
                });
                const totalItemCount = itemsInCat.length > 0 ? itemsInCat.length : budgetLinesInCat.length;

                return (
                  <React.Fragment key={code}>
                    {/* Category Summary Row */}
                    <tr
                      onClick={() => toggleCategory(code)}
                      className="hover:bg-muted/20 cursor-pointer transition select-none group"
                    >
                      <td className="py-3.5 px-4 text-muted-foreground">
                        {isExpanded ? (
                          <ChevronDown className="size-4 text-foreground" />
                        ) : (
                          <ChevronRight className="size-4 group-hover:text-foreground" />
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <Badge variant="outline" className={`font-mono text-[10px] font-bold uppercase tracking-wider ${catDef.badgeClass}`}>
                            {code}
                          </Badge>
                          <div>
                            <span className="font-display font-bold text-sm text-foreground">{catDef.name}</span>
                            <p className="text-[11px] text-muted-foreground line-clamp-1">{catDef.description}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-medium text-muted-foreground">
                        {fmtMoney(budget)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-bold text-foreground">
                        {fmtMoney(actual)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-medium">
                        {budget === 0 && actual === 0 ? (
                          <span className="text-muted-foreground">$0</span>
                        ) : (
                          <span className={variance >= 0 ? "text-emerald-400" : "text-rose-400 font-bold"}>
                            {variance >= 0 ? `+${fmtMoney(variance)}` : `-${fmtMoney(Math.abs(variance))}`}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-muted-foreground">
                        {fmtPct(costPct)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-muted-foreground">
                        {livingSf > 0 ? `$${perSf}` : "—"}
                      </td>
                      <td className="py-3.5 px-4 text-center font-mono">
                        <span className="px-2 py-0.5 rounded-full bg-muted/60 text-foreground text-[10px]">
                          {totalItemCount}
                        </span>
                      </td>
                    </tr>

                    {/* Drill-Down Line Items */}
                    {isExpanded && (
                      <tr className="bg-muted/10 border-b border-border">
                        <td colSpan={8} className="p-0">
                          <div className="px-6 py-4 space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                                {itemsInCat.length > 0
                                  ? `Line Items in ${catDef.name} (${itemsInCat.length} Incurred)`
                                  : budgetLinesInCat.length > 0
                                  ? `Baseline Budget Items in ${catDef.name} (${budgetLinesInCat.length} Planned)`
                                  : `Line Items in ${catDef.name} (0)`}
                              </span>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setNewCategory(code);
                                  setAddModalOpen(true);
                                }}
                                className="text-[11px] text-primary h-7 gap-1"
                              >
                                <Plus className="size-3" /> Add item to {code}
                              </Button>
                            </div>

                            {code === "FIN" && (
                              <div className="p-3.5 rounded-xl border border-primary/20 bg-primary/5 flex items-center justify-between flex-wrap gap-2 text-xs">
                                <div className="flex items-center gap-2">
                                  <Badge variant="outline" className="bg-primary/10 text-primary border-primary/30 text-[10px] font-mono">
                                    FINANCE DRAWS
                                  </Badge>
                                  <span className="text-muted-foreground">
                                    Looking for incoming lender draws and loan funding setup?
                                  </span>
                                </div>
                                {(project as any)?.deal_id && (
                                  <Link
                                    to="/finance"
                                    search={{ project: (project as any).deal_id, view: "funding" }}
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline font-mono"
                                  >
                                    Open Finance Draws Setup →
                                  </Link>
                                )}
                              </div>
                            )}

                            {itemsInCat.length === 0 && budgetLinesInCat.length === 0 ? (
                              <div className="py-6 text-center text-xs text-muted-foreground border border-dashed border-border/80 rounded-xl">
                                No costs or budget lines posted in {catDef.name} yet. Upload an invoice or add a manual expense.
                              </div>
                            ) : itemsInCat.length === 0 && budgetLinesInCat.length > 0 ? (
                              <div className="border border-border/70 rounded-xl overflow-hidden overflow-x-auto custom-scrollbar bg-card/60">
                                <table className="w-full text-left text-xs">
                                  <thead className="bg-muted/30 border-b border-border/60 text-[10px] font-mono text-muted-foreground uppercase">
                                    <tr>
                                      <th className="py-2 px-3">Cost Code</th>
                                      <th className="py-2 px-3">Description / Line Item</th>
                                      <th className="py-2 px-3">Category / Trade</th>
                                      <th className="py-2 px-3 text-right">Qty × Unit</th>
                                      <th className="py-2 px-3 text-right">Baseline Budget ($)</th>
                                      <th className="py-2 px-3 text-center">Status</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-border/40 font-sans text-xs">
                                    {budgetLinesInCat.map((item: any) => {
                                      const qty = Number(item.quantity) || 1;
                                      const uc = Number(item.unit_cost) || 0;
                                      const markup = 1 + ((Number(item.markup_pct) || 0) / 100);
                                      const lineBudget = qty * uc * markup;
                                      return (
                                        <tr key={item.id} className="hover:bg-muted/20 transition">
                                          <td className="py-2.5 px-3 font-mono font-semibold text-primary">
                                            {item.cost_code || catDef.code}
                                          </td>
                                          <td className="py-2.5 px-3 font-medium text-foreground">
                                            {item.description || "General Construction Item"}
                                          </td>
                                          <td className="py-2.5 px-3 text-muted-foreground">
                                            {item.category_name || item.category || catDef.name}
                                          </td>
                                          <td className="py-2.5 px-3 text-right font-mono text-muted-foreground tabular-nums">
                                            {qty} {item.unit || "ea"} @ {fmtMoney(uc)}
                                          </td>
                                          <td className="py-2.5 px-3 text-right font-mono font-bold text-foreground tabular-nums">
                                            {fmtMoney(lineBudget)}
                                          </td>
                                          <td className="py-2.5 px-3 text-center">
                                            <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-sky-500/15 text-sky-400 border border-sky-500/30">
                                              Planned Budget
                                            </span>
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            ) : (
                              <div className="border border-border/70 rounded-xl overflow-hidden overflow-x-auto custom-scrollbar bg-card/60">
                                <table className="w-full text-left text-xs">
                                  <thead className="bg-muted/30 border-b border-border/60 text-[10px] font-mono text-muted-foreground uppercase">
                                    <tr>
                                      <th className="py-2 px-3">Date</th>
                                      <th className="py-2 px-3">Description / Subcategory</th>
                                      <th className="py-2 px-3">Vendor / Invoice</th>
                                      <th className="py-2 px-3 text-right">Qty × Unit</th>
                                      <th className="py-2 px-3 text-right">Amount ($)</th>
                                      <th className="py-2 px-3 text-center w-12">Doc</th>
                                      <th className="py-2 px-3 text-right">Reclassify / Actions</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-border/40 font-sans text-xs">
                                    {itemsInCat.map((item: ProjectCostItem) => (
                                      <tr key={item.id} className="hover:bg-muted/20 transition">
                                        <td className="py-2.5 px-3 font-mono text-muted-foreground whitespace-nowrap">
                                          {item.doc_date || "—"}
                                        </td>
                                        <td className="py-2.5 px-3">
                                          <div className="flex items-center gap-2">
                                            <span className="font-medium text-foreground">{item.description}</span>
                                            {item.needs_review && (
                                              <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center gap-0.5 shrink-0">
                                                <AlertTriangle className="size-2.5" /> Needs Review ({Math.round((item.confidence_score ?? 0.7) * 100)}%)
                                              </span>
                                            )}
                                          </div>
                                          <div className="flex items-center gap-1.5 mt-0.5">
                                            <span className="text-[10px] font-mono text-primary font-semibold">
                                              {item.cost_code || catDef.code}
                                            </span>
                                            <span className="text-[10px] text-muted-foreground">· {item.subcategory}</span>
                                            {item.audit_note && (
                                              <span className="text-[10px] text-muted-foreground truncate max-w-[200px]" title={item.audit_note}>
                                                · {item.audit_note}
                                              </span>
                                            )}
                                          </div>
                                        </td>
                                        <td className="py-2.5 px-3">
                                          <div className="text-foreground">{item.vendor || "—"}</div>
                                          {item.invoice_number && (
                                            <span className="text-[10px] font-mono text-muted-foreground">
                                              #{item.invoice_number}
                                            </span>
                                          )}
                                        </td>
                                        <td className="py-2.5 px-3 text-right font-mono text-muted-foreground">
                                          {item.quantity} {item.unit}{" "}
                                          {canViewVendorPricing
                                            ? item.unit_cost ? `@ $${item.unit_cost}` : ""
                                            : <span className="text-[10px] italic text-muted-foreground/60">[Rate Masked]</span>}
                                        </td>
                                        <td className="py-2.5 px-3 text-right font-mono font-bold text-foreground whitespace-nowrap">
                                          {fmtMoneyExact(item.amount)}
                                        </td>
                                        {/* 3-CLICK DRILL-DOWN TO DOCUMENT (ICON ONLY OR PLUS BUTTON TO ATTACH) */}
                                        <td className="py-2.5 px-3 text-center">
                                          {item.source_doc_name || item.source_storage_path ? (
                                            <Button
                                              variant="ghost"
                                              size="sm"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                handleOpenDoc(item);
                                              }}
                                              className="h-7 w-7 p-0 rounded-lg text-primary hover:text-primary hover:bg-primary/15 border border-primary/25 mx-auto"
                                              title={item.source_doc_name ? `View Document: ${item.source_doc_name}` : "View Source Document"}
                                            >
                                              <FileText className="size-3.5" />
                                            </Button>
                                          ) : (
                                            <Button
                                              variant="ghost"
                                              size="sm"
                                              disabled={attachingItemId === item.id}
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setActiveUploadTargetItemId(item.id);
                                                rowFileInputRef.current?.click();
                                              }}
                                              className="h-7 w-7 p-0 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 border border-dashed border-border/80 hover:border-primary/40 mx-auto"
                                              title="Attach / Upload Receipt to this cost item"
                                            >
                                              {attachingItemId === item.id ? (
                                                <RefreshCw className="size-3 animate-spin text-primary" />
                                              ) : (
                                                <Plus className="size-3.5" />
                                              )}
                                            </Button>
                                          )}
                                        </td>
                                        {/* Reclassification (Category & Subcategory) & Delete */}
                                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                          <div className="flex items-center justify-end gap-1.5">
                                            {/* Quick Inline Approve Button if Needs Review */}
                                            {item.needs_review && (
                                              <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  handleApproveCostItem(item.id);
                                                }}
                                                className="h-6 text-[10px] font-mono px-2 bg-amber-500/15 border-amber-500/40 text-amber-400 hover:bg-emerald-500/20 hover:text-emerald-300 font-bold"
                                                title="Approve and verify this line item"
                                              >
                                                <CheckCircle2 className="size-3 mr-1" /> Approve
                                              </Button>
                                            )}

                                            {/* Spine Category Dropdown */}
                                            <Select
                                              value={item.spine_category}
                                              onValueChange={(v) => handleReclassify(item.id, v as SpineCategory)}
                                            >
                                              <SelectTrigger className="h-6 text-[10px] font-mono font-bold px-1.5 w-[70px] bg-muted/40">
                                                <SelectValue />
                                              </SelectTrigger>
                                              <SelectContent>
                                                {spineOrder.map((c) => (
                                                  <SelectItem key={c} value={c} className="text-xs">
                                                    <span className="font-bold font-mono text-primary mr-1">{c}</span> {SPINE_CATEGORIES[c].shortName}
                                                  </SelectItem>
                                                ))}
                                              </SelectContent>
                                            </Select>

                                            {/* Subcategory Dropdown */}
                                            <Select
                                              value={item.subcategory}
                                              onValueChange={(subVal) => handleReclassify(item.id, item.spine_category, subVal)}
                                            >
                                              <SelectTrigger className="h-6 text-[10px] px-2 w-40 max-w-[170px] truncate bg-muted/40 text-left">
                                                <SelectValue placeholder="Subcategory" />
                                              </SelectTrigger>
                                              <SelectContent>
                                                {SPINE_CATEGORIES[item.spine_category as SpineCategory]?.subcategories.map((sub: any) => (
                                                  <SelectItem key={sub.id} value={sub.name} className="text-xs">
                                                    <span className="font-mono text-primary text-[10px] mr-1.5">[{sub.defaultCostCode}]</span>
                                                    {sub.name}
                                                  </SelectItem>
                                                ))}
                                              </SelectContent>
                                            </Select>

                                            {/* Delete Button */}
                                            <Button
                                              variant="ghost"
                                              size="sm"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                handleDeleteItem(item.id);
                                              }}
                                              className="h-6 w-6 p-0 text-muted-foreground hover:text-rose-400"
                                              title="Delete item"
                                            >
                                              <Trash2 className="size-3.5" />
                                            </Button>
                                          </div>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Hidden File Input for Line-Item Attachment */}
      <input
        ref={rowFileInputRef}
        type="file"
        accept="*/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && activeUploadTargetItemId) {
            handleAttachDocumentToLine(activeUploadTargetItemId, f);
          }
          e.target.value = "";
        }}
      />

      {/* 4. Manual Cost Entry Dialog */}
      <Dialog open={addModalOpen} onOpenChange={setAddModalOpen}>
        <DialogContent className="max-w-lg bg-card border-border">
          <DialogHeader>
            <DialogTitle className="font-display font-bold text-xl">Add Cost Item to Build Sheet</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Manually post an expense, permit fee, or out-of-pocket cost into the 6-category spine.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveManualCost} className="space-y-4 pt-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-mono uppercase text-muted-foreground block mb-1">Spine Category</label>
                <Select
                  value={newCategory}
                  onValueChange={(val) => {
                    const cat = val as SpineCategory;
                    setNewCategory(cat);
                    const allSubs = getAllSubcategories().filter((s) => s.category === cat);
                    const firstSub = allSubs[0] || SPINE_CATEGORIES[cat]?.subcategories[0];
                    if (firstSub) {
                      setNewSubcategory(firstSub.name);
                      setNewCostCode(firstSub.defaultCostCode);
                    }
                  }}
                >
                  <SelectTrigger className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {spineOrder.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c} — {SPINE_CATEGORIES[c].name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="text-[11px] font-mono uppercase text-muted-foreground block mb-1">Subcategory</label>
                <Select
                  value={newSubcategory}
                  onValueChange={(val) => {
                    setNewSubcategory(val);
                    const autoCode = findCostCodeForSubcategory(newCategory, val);
                    setNewCostCode(autoCode);
                  }}
                >
                  <SelectTrigger className="text-xs truncate">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {getAllSubcategories()
                      .filter((s) => s.category === newCategory)
                      .map((sub) => (
                        <SelectItem key={sub.id} value={sub.name} className="text-xs">
                          <span className="font-mono text-primary text-[10px] mr-1.5">[{sub.defaultCostCode}]</span>
                          {sub.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <label className="text-[11px] font-mono uppercase text-muted-foreground block mb-1">Description</label>
              <Input
                placeholder="e.g. 2x4 Lumber Studs Package or Building Permit Application"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                className="text-xs"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-mono uppercase text-muted-foreground block mb-1">Vendor / Payee</label>
                <Input
                  placeholder="e.g. City Building Dept or Apex Lumber"
                  value={newVendor}
                  onChange={(e) => setNewVendor(e.target.value)}
                  className="text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-mono uppercase text-muted-foreground block mb-1">Invoice / Receipt #</label>
                <Input
                  placeholder="e.g. INV-8821 or PERMIT-2026-9"
                  value={newInvoiceNumber}
                  onChange={(e) => setNewInvoiceNumber(e.target.value)}
                  className="text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] font-mono uppercase text-muted-foreground block mb-1">Date</label>
                <Input
                  type="date"
                  value={newDocDate}
                  onChange={(e) => setNewDocDate(e.target.value)}
                  className="text-xs font-mono"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-mono uppercase text-muted-foreground block">Cost Code</label>
                  <span className="text-[9px] font-mono text-emerald-400 font-semibold px-1 rounded bg-emerald-500/10">Auto-fetched</span>
                </div>
                <Input
                  value={newCostCode}
                  readOnly
                  tabIndex={-1}
                  className="text-xs font-mono font-bold text-primary bg-muted/40 cursor-not-allowed select-none border-border/80"
                  placeholder="Auto-mapped"
                />
              </div>
              <div>
                <label className="text-[11px] font-mono uppercase text-muted-foreground block mb-1">Total Amount ($)</label>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={newAmount}
                  onChange={(e) => setNewAmount(e.target.value)}
                  className="text-xs font-mono font-bold text-primary"
                  required
                />
              </div>
            </div>

            {/* Document / Receipt Attachment */}
            <div>
              <label className="text-[11px] font-mono uppercase text-muted-foreground block mb-1">
                Attach Receipt / Source Document (Optional)
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept="*/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) setAttachedFile(f);
                }}
              />
              {attachedFile ? (
                <div className="flex items-center justify-between p-2.5 rounded-xl bg-primary/10 border border-primary/30 text-xs">
                  <div className="flex items-center gap-2 truncate">
                    <FileText className="size-4 text-primary shrink-0" />
                    <span className="font-semibold text-foreground truncate">{attachedFile.name}</span>
                    <span className="text-[10px] text-muted-foreground font-mono shrink-0">
                      ({Math.round(attachedFile.size / 1024)} KB)
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setAttachedFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                    className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                  >
                    <X className="size-3.5" />
                  </Button>
                </div>
              ) : (
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center justify-center gap-2 p-3 rounded-xl border border-dashed border-border hover:border-primary/50 cursor-pointer bg-muted/20 hover:bg-muted/30 transition text-xs text-muted-foreground"
                >
                  <Upload className="size-3.5 text-primary" />
                  <span>Click to attach PDF, invoice receipt, or photo</span>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-border">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setAddModalOpen(false);
                  setAttachedFile(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isSaving} className="bg-primary text-primary-foreground font-display font-semibold">
                {isSaving ? "Saving…" : "Post to Build Sheet"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
