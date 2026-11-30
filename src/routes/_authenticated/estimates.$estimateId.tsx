import { useDealUnderwriting } from "@/lib/use-deal-underwriting";
import { DealCustomer } from "@/components/deal-customer";
import { RequestBids } from "@/components/bid-workflow";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { TopBar } from "@/components/app-shell";
import { EstimateExtras } from "@/components/estimate-extras";
import { DeveloperMetrics } from "@/components/developer-metrics";
import { EstimateAttach } from "@/components/estimate-attach";
import { usePermissions } from "@/hooks/use-permissions";
import { ScheduleTrigger } from "@/components/schedule-trigger";
import { ScheduleBuilderChat } from "@/components/schedule-builder-chat";
import * as React from "react";
import { useEffect, useMemo, useState, useCallback, useRef } from "react";

import { toast } from "sonner";
import {
  Copy,
  Trash2,
  ChevronDown,
  ChevronRight,
  Plus,
  SlidersHorizontal,
  FileDown,
  FileSpreadsheet,
  GripVertical,
  Receipt,
  Sparkles,
  Layers,
  CheckCircle2,
  FileText,
  ExternalLink,
  Loader2,
  Check,
  ChevronsUpDown,
  Paperclip,
  CalendarDays,
  Percent,
  Search,
  X,
  Upload,
  Pencil,
  Lock,
  LockOpen,
  GitPullRequestArrow,
  AlertTriangle,
} from "lucide-react";
import { ChangeOrderDialog } from "@/components/change-order-dialog";
import { ChangeOrdersPanel } from "@/components/change-orders-panel";
import { formatUSD, formatDateUS, formatDateTimeUS, formatNumber } from "@/lib/formatters";
import { BudgetSummaryLocked } from "@/components/budget-summary-locked";
import { useEstimateLock, useLockActions, useChangeOrders, computeBudgetTotals } from "@/hooks/use-change-orders";
import { useCompanyVendors } from "@/hooks/use-company-vendors";
import {
  updateEstimateItem,
  batchUpdateEstimateItems,
  addEstimateItem,
  deleteEstimateItem,
  deleteEstimateItemsBatch,
} from "@/lib/estimates.functions";
import { exportEstimateToPdf, exportEstimateToExcel } from "@/lib/estimate-export";
import { loadCompanyBranding, type CompanyBranding } from "@/lib/company-branding";
import { Popover, PopoverContent, PopoverTrigger, PopoverAnchor } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  SpineCategory,
  SPINE_CATEGORIES,
  getSpineCategory,
  getAllSubcategories,
  findCostCodeForSubcategory,
  getCustomCostCodes,
  CSI_COST_CODES,
  type SubcategoryDef,
} from "@/lib/cost-categories";
import { useCompanyConfiguration } from "@/hooks/use-company-configuration";
import {
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  closestCenter,
  useDroppable,
  type DragEndEvent,
  type DragOverEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { VendorPicker } from "@/components/vendor-picker";
import { EstimateBillsDialog } from "@/components/estimate-bills-dialog";
import { EstimateUploadBillDialog } from "@/components/estimate-upload-bill-dialog";
import { EstimateCostSummary } from "@/components/estimate-cost-summary";
import { ProjectBillsLedgerDialog } from "@/components/project-bills-ledger";
import { useEstimateBills, useBillActions, openBillDocument } from "@/hooks/use-estimate-bills";
import { deriveLineCosting, rollupCosting, money } from "@/lib/estimate-costing";
import { NumericInput } from "@/components/ui/numeric-input";

type Category = "labor" | "materials" | "equipment";

const SPINE_ORDER: SpineCategory[] = ["ACQ", "PRE", "CON", "FIN", "HOLD", "DIS", "REV"];
// A construction estimate can add pre-development, construction and disposition
// lines. Deal-level acquisition, financing and holding costs stay on the deal.
const ESTIMATE_CATEGORY_ORDER: SpineCategory[] = ["PRE", "CON", "DIS", "REV"];

export function resolveItemSpineCategory(it: any): SpineCategory {
  const catName = String(it.category_name || "").trim();
  const lineType = String(it.line_type || "").trim();
  const desc = String(it.description || "").trim();

  // 1. Explicit Category Name always takes absolute top priority
  if (catName) {
    for (const code of SPINE_ORDER) {
      const def = SPINE_CATEGORIES[code];
      if (
        catName.toUpperCase() === code ||
        catName.toUpperCase().startsWith(`${code} `) ||
        catName.toUpperCase().startsWith(`${code}·`) ||
        catName.toUpperCase().startsWith(`${code} ·`) ||
        catName.toUpperCase().startsWith(`${code} -`) ||
        catName.toUpperCase().startsWith(`${code}:`) ||
        catName.toUpperCase().startsWith(`[${code}`) ||
        catName.toLowerCase() === def.name.toLowerCase() ||
        catName.toLowerCase().startsWith(def.name.toLowerCase())
      ) {
        return code;
      }
    }
  }

  // 2. Line Type / Subcategory matching against known taxonomy
  if (lineType) {
    const allSubs = getAllSubcategories();
    const foundSub = allSubs.find((s) => s.name.toLowerCase() === lineType.toLowerCase());
    if (foundSub) return foundSub.category;
  }

  // 3. Description cost-code tag (e.g. "[ACQ-100]" or "[FIN-400]")
  for (const code of SPINE_ORDER) {
    if (desc.toUpperCase().startsWith(`[${code}`)) {
      return code;
    }
  }

  // 4. Keyword heuristics fallback
  const combined = `${catName} ${lineType} ${desc}`.toUpperCase();
  if (/ACQUISITION|LAND PURCHASE|TITLE|ESCROW|DEED|COMMISSION.*BUY/i.test(combined)) return "ACQ";
  if (/PRE-DEV|PRE-DEVELOPMENT|ARCHITECT|ENGINEER|PERMIT|IMPACT FEE|ENTITLE|SURVEY|GEOTECH/i.test(combined)) return "PRE";
  if (/FINANCING|LOAN|ORIGINATION|LENDER|INTEREST|APPRAISAL|DRAW/i.test(combined)) return "FIN";
  if (/HOLDING|PROPERTY TAX|TAX.*BILL|INSURANCE|BUILDER.*RISK|UTILITIES|HOA|SECURITY/i.test(combined)) return "HOLD";
  if (/DISPOSITION|SELLER.*CLOSING|LISTING|STAGING|WARRANTY/i.test(combined)) return "DIS";
  if (/REVENUE|CONTRACT PRICE|SALE PRICE|GROSS SALE/i.test(combined)) return "REV";
  if (/CONSTRUCTION|HARD COST|FRAMING|CONCRETE|PLUMBING|ELECTRICAL|HVAC|ROOF|DRYWALL|PAINT|FINISH|MASONRY|SITE WORK|EARTHWORK/i.test(combined)) return "CON";

  return "CON";
}

type ColKey =
  | "cost_code"
  | "description"
  | "category"
  | "subcategory"
  | "vendor"
  | "qty"
  | "unit"
  | "unit_cost"
  | "cost_total"
  | "markup"
  | "total"
  | "bills"
  | "committed"
  | "actual_cost"
  | "variance"
  | "actual_remaining"
  | "cost_to_complete"
  | "complete"
  | "projected_cost"
  | "projected_remaining";

/** `tracking` columns are the live budget columns, hidden until cost tracking is switched on. */
const ALL_COLUMNS: { key: ColKey; label: string; construction_only?: boolean; tracking?: boolean }[] = [
  { key: "cost_code", label: "Cost Code" },
  { key: "description", label: "Description" },
  { key: "category", label: "Category" },
  { key: "subcategory", label: "Subcategory" },
  { key: "vendor", label: "Vendor" },
  { key: "qty", label: "Qty" },
  { key: "unit", label: "Unit" },
  { key: "unit_cost", label: "Unit Cost" },
  { key: "cost_total", label: "Cost Total" },
  { key: "markup", label: "Markup %" },
  { key: "total", label: "Total" },
  { key: "bills", label: "Bills & Invoices", tracking: true },
  { key: "committed", label: "Committed", tracking: true },
  { key: "actual_cost", label: "Actual Cost", tracking: true },
  { key: "variance", label: "Variance", tracking: true },
  { key: "actual_remaining", label: "Actual Budget Rem.", tracking: true },
  { key: "cost_to_complete", label: "Cost To Complete", tracking: true },
  { key: "complete", label: "Complete", tracking: true },
  { key: "projected_cost", label: "Projected Cost", tracking: true },
  { key: "projected_remaining", label: "Projected Budget Rem.", tracking: true },
];

const TRACKING_COLS = ALL_COLUMNS.filter((c) => c.tracking).map((c) => c.key);

export const Route = createFileRoute("/_authenticated/estimates/$estimateId")({
  head: () => ({ meta: [{ title: "Builtraa — Estimate" }] }),
  component: EstimateDetail,
});


const EMPTY_ITEMS_CONST: any[] = [];

function EstimateDetail() {
  const { estimateId } = Route.useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { can } = usePermissions();
  const duplicateEstimate = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("duplicate_estimate_as_draft", {
        source_estimate_id: estimateId,
      });
      if (error?.code === "PGRST202") {
        throw new Error("Copy as draft is unavailable until the database update is applied.");
      }
      if (error) throw error;
      return data;
    },
    onSuccess: (draftId) => {
      void qc.invalidateQueries({ queryKey: ["estimates"] });
      toast.success("Draft copy created");
      void navigate({ to: "/estimates/$estimateId", params: { estimateId: draftId } });
    },
    onError: (error) => toast.error(error.message || "Could not copy the estimate."),
  });

  const { data: lockState } = useEstimateLock(estimateId);
  const { data: changeOrdersList = [] } = useChangeOrders(estimateId);

  const { data: estimate } = useQuery({
    queryKey: ["estimate", estimateId],
    queryFn: async () => {
      const { data, error } = await supabase.from("estimates").select("*").eq("id", estimateId).single();
      if (error) throw error;
      return data;
    },
  });

  const isBudgetOrLocked = Boolean(
    lockState?.is_locked ||
    (estimate as any)?.status === "approved" ||
    (estimate as any)?.status === "budget"
  );

  const { data: items = EMPTY_ITEMS_CONST } = useQuery({
    queryKey: ["estimate_items", estimateId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("estimate_items")
        .select("*")
        .eq("estimate_id", estimateId)
        .order("sort_order")
        .order("created_at");
      if (error) throw error;

      // Read current assignments from estimate_items. Fall back to the legacy settings map
      // so estimates created before vendor_id became a first-class column keep their values.
      let vMap: Record<string, string | null> = {};
      try {
        const { data: sdata } = await (supabase as any)
          .from("app_settings")
          .select("key, value")
          .in("key", [`estimate_item_vendors:${estimateId}`, `estimate_vendor_assignments:${estimateId}`]);
        if (sdata && Array.isArray(sdata)) {
          for (const row of sdata) {
            try {
              const parsed = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
              if (parsed && typeof parsed === "object") {
                Object.assign(vMap, parsed);
              }
            } catch {}
          }
        }
      } catch {}

      return (data ?? []).map((it) => ({
        ...it,
        vendor_id: (it as any).vendor_id ?? vMap[it.id] ?? null,
      }));
    },
  });

  // Local mirror so drag-and-drop can reorder optimistically.
  const [localItems, setLocalItems] = useState<typeof items>(items);
  const itemsKey = useMemo(() => {
    return items.map((i: any) => `${i.id}_${i.sort_order}_${i.unit_cost}_${i.quantity}_${i.vendor_id}`).join("|");
  }, [items]);
  const prevItemsKeyRef = useRef<string>(itemsKey);

  useEffect(() => {
    if (prevItemsKeyRef.current !== itemsKey) {
      prevItemsKeyRef.current = itemsKey;
      setLocalItems(items);
    }
  }, [itemsKey, items]);

  const { data: creator } = useQuery({
    queryKey: ["profile", (estimate as any)?.owner_id],
    enabled: !!(estimate as any)?.owner_id,
    queryFn: async () => {
      const { data } = await supabase
        .from("profiles")
        .select("display_name")
        .eq("id", (estimate as any).owner_id)
        .maybeSingle();
      return data;
    },
  });
  const { data: editor } = useQuery({
    queryKey: ["profile", (estimate as any)?.updated_by],
    enabled: !!(estimate as any)?.updated_by,
    queryFn: async () => {
      const { data } = await supabase
        .from("profiles")
        .select("display_name")
        .eq("id", (estimate as any).updated_by)
        .maybeSingle();
      return data;
    },
  });

  const isConstruction = estimate?.estimate_type === "construction";

  const { data: attachedDeal } = useQuery({
    queryKey: ["attached-deal", estimateId, (estimate as any)?.deal_id, (estimate as any)?.project_id],
    enabled: !!((estimate as any)?.deal_id || (estimate as any)?.project_id),
    queryFn: async () => {
      let dealId = (estimate as any)?.deal_id;
      if (!dealId && (estimate as any)?.project_id) {
        const { data: proj } = await supabase
          .from("projects")
          .select("deal_id, source_deal_id")
          .eq("id", (estimate as any).project_id)
          .maybeSingle();
        dealId = (proj as any)?.deal_id || (proj as any)?.source_deal_id || null;
      }
      if (!dealId) return null;
      const { data } = await supabase
        .from("deals")
        .select("*")
        .eq("id", dealId)
        .maybeSingle();
      return data;
    },
  });

  const resolvedDealId = (estimate as any)?.deal_id || attachedDeal?.id || null;
  const { uw: dealUw, estimateFacts: dealEstimateFacts } = useDealUnderwriting({
    dealId: attachedDeal?.id ?? "",
    feasibilityData: attachedDeal?.feasibility_data,
    maxBuildableSf: attachedDeal?.max_buildable_sf ?? null,
    arvEstimate: attachedDeal?.arv_estimate ?? null,
    dealPurchasePrice: (attachedDeal as { purchase_price?: number | null } | null | undefined)?.purchase_price,
    strategyKey: attachedDeal?.strategy ?? "build_sell",
  });

  const { data: branding } = useQuery({
    queryKey: ["company_branding"],
    queryFn: async () => {
      return await loadCompanyBranding();
    },
    staleTime: 60_000,
  });

  const { data: existingSchedule } = useQuery({
    queryKey: ["schedule_by_estimate", estimateId],
    enabled: !!estimateId,
    queryFn: async () => {
      const { data } = await supabase
        .from("schedules")
        .select("id, title")
        .eq("estimate_id", estimateId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      return data;
    },
  });

  const [builderOpen, setBuilderOpen] = useState(false);
  const [activeSpineFilter, setActiveSpineFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Track deleted / hidden cost code categories (stored in estimate params if available)
  const [deletedCategories, setDeletedCategories] = useState<string[]>(() => {
    try {
      const p = (estimate as any)?.params;
      if (p?.deleted_categories && Array.isArray(p.deleted_categories)) {
        return p.deleted_categories;
      }
    } catch {}
    return [];
  });

  const [categoryToDelete, setCategoryToDelete] = useState<{ code: string; name: string; itemCount: number } | null>(null);
  const [deletingCategory, setDeletingCategory] = useState(false);

  const handleDeleteCategory = async (code: string) => {
    if (isBudgetOrLocked) {
      toast.error("This budget baseline is locked.");
      return;
    }
    const catItems = localItems.filter((it) => resolveItemSpineCategory(it) === code);
    setDeletingCategory(true);
    try {
      if (catItems.length > 0) {
        await deleteEstimateItemsBatch({
          data: {
            estimateId,
            itemIds: catItems.map((i) => i.id),
          },
        });
      }
      const nextDeleted = Array.from(new Set([...deletedCategories, code]));
      setDeletedCategories(nextDeleted);
      const currentParams = (estimate as any)?.params || {};
      await supabase
        .from("estimates")
        .update({ params: { ...currentParams, deleted_categories: nextDeleted } as never })
        .eq("id", estimateId);

      qc.invalidateQueries({ queryKey: ["estimate_items", estimateId] });
      qc.invalidateQueries({ queryKey: ["estimate", estimateId] });
      toast.success(`Removed category ${code}${catItems.length ? ` and ${catItems.length} line items` : ""}`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to remove category");
    } finally {
      setDeletingCategory(false);
      setCategoryToDelete(null);
    }
  };

  const handleRestoreCategory = async (code: string) => {
    const nextDeleted = deletedCategories.filter((c) => c !== code);
    setDeletedCategories(nextDeleted);
    const currentParams = (estimate as any)?.params || {};
    await supabase
      .from("estimates")
      .update({ params: { ...currentParams, deleted_categories: nextDeleted } as never })
      .eq("id", estimateId);
    qc.invalidateQueries({ queryKey: ["estimate", estimateId] });
    // Also add an initial placeholder item so the category is immediately visible and ready
    await addItem(code as SpineCategory);
    toast.success(`Added ${code} category`);
  };

  const { config: companyConfig } = useCompanyConfiguration();
  const { data: companyVendors = [] } = useCompanyVendors();
  const { index: billsIndex, byItem: billsByItem, bills: allEstimateBills = [] } = useEstimateBills(estimateId, (estimate as any)?.deal_id);
  const { remove: removeBill } = useBillActions(estimateId, (estimate as any)?.deal_id);
  const [billsLedgerOpen, setBillsLedgerOpen] = useState(false);

  // Suggestions for activity / description input from canonical taxonomy & company uploaded cost codes
  const costCodeSuggestions: ActivitySuggestion[] = useMemo(() => {
    const customCodes: SubcategoryDef[] = Array.isArray(companyConfig?.cost_codes)
      ? (companyConfig.cost_codes as SubcategoryDef[])
      : getCustomCostCodes();

    const canonical: SubcategoryDef[] = [];
    for (const cat of Object.values(SPINE_CATEGORIES)) {
      canonical.push(...cat.subcategories);
    }

    const seen = new Set<string>();
    const suggestions: ActivitySuggestion[] = [];

    // 1. First add company uploaded custom cost codes
    for (const c of customCodes) {
      const key = (c.name || "").toLowerCase().trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const code = c.defaultCostCode || `${c.category}-100`;
      suggestions.push({
        code,
        name: c.name,
        category: c.category,
        display: c.name,
        description: c.description,
        isUploaded: true,
      });
    }

    // 2. Add CSI MasterFormat construction trades (Concrete, Paving, Framing, Plumbing, etc.)
    for (const csi of CSI_COST_CODES) {
      const key = csi.category.toLowerCase().trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      suggestions.push({
        code: csi.code,
        name: csi.category,
        category: "CON",
        display: csi.category,
        description: `CSI Division ${csi.division} Trade (${csi.code})`,
        isUploaded: false,
      });
    }

    // 3. Add common construction scopes / activities
    const commonActivities: Array<{ name: string; category: SpineCategory; code: string; desc: string }> = [
      { name: "Concrete Driveway & Apron", category: "CON", code: "32-1000", desc: "Exterior concrete driveway, apron and flatwork" },
      { name: "Driveway & Walkway Paving", category: "CON", code: "32-1000", desc: "Concrete, pavers, or asphalt driveway flatwork" },
      { name: "Concrete Foundation & Footings", category: "CON", code: "03-3000", desc: "Stem wall, slab on grade, monolithic foundation" },
      { name: "Rough Framing & Lumber", category: "CON", code: "06-1000", desc: "Studs, plates, trusses, and wall framing lumber" },
      { name: "Roofing Dry-In & Shingles", category: "CON", code: "07-2000", desc: "Architectural shingles, underlayment, drip edge" },
      { name: "Plumbing Rough-In & Piping", category: "CON", code: "22-1000", desc: "Water supply, DWV drainage piping, gas lines" },
      { name: "HVAC Rough & Ductwork", category: "CON", code: "23-0000", desc: "Air conditioning, furnace, supply/return ducts" },
      { name: "Electrical Rough & Service Panel", category: "CON", code: "26-0000", desc: "200A service, wiring, junction boxes, breakers" },
      { name: "Drywall Hang, Tape & Texture", category: "CON", code: "09-2000", desc: "1/2 inch drywall, level 4 finish, orange peel texture" },
      { name: "Interior & Exterior Painting", category: "CON", code: "09-2000", desc: "Primer, two coats acrylic latex wall and trim paint" },
      { name: "Site Clearing & Earthwork Excavation", category: "CON", code: "31-2000", desc: "Grading, pad compaction, site clearing, fill dirt" },
    ];

    for (const act of commonActivities) {
      const key = act.name.toLowerCase().trim();
      if (seen.has(key)) continue;
      seen.add(key);
      suggestions.push({
        code: act.code,
        name: act.name,
        category: act.category,
        display: act.name,
        description: act.desc,
        isUploaded: false,
      });
    }

    // 4. Then add standard canonical categories
    for (const c of canonical) {
      const key = (c.name || "").toLowerCase().trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const code = c.defaultCostCode || `${c.category}-100`;
      suggestions.push({
        code,
        name: c.name,
        category: c.category,
        display: c.name,
        description: c.description,
        isUploaded: false,
      });
    }

    return suggestions;
  }, [companyConfig?.cost_codes]);

  const vendorNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const v of companyVendors) {
      map[v.id] = v.name;
    }
    return map;
  }, [companyVendors]);

  const getBillPayeeName = useCallback((bill: any) => {
    // A bill's vendor_id is authoritative. Older/imported bills can have the
    // invoice reference copied into vendor_name, so don't display that as a payee.
    const canonicalName = bill.vendor_id ? vendorNameMap[bill.vendor_id] : null;
    if (canonicalName) return canonicalName;

    const vendorName = typeof bill.vendor_name === "string" ? bill.vendor_name.trim() : "";
    const reference = typeof bill.reference === "string" ? bill.reference.trim() : "";
    const documentName = typeof bill.document_name === "string"
      ? bill.document_name.replace(/\.[^/.]+$/, "").trim()
      : "";
    const normalizedName = vendorName.toLowerCase();
    if (
      !vendorName ||
      (reference && normalizedName === reference.toLowerCase()) ||
      (documentName && normalizedName === documentName.toLowerCase()) ||
      /^(inv(?:oice)?|bill|receipt)[\s#._-]*[\w-]+(?:\s*\(\d+\))?$/i.test(vendorName)
    ) return "";

    return vendorName;
  }, [vendorNameMap]);

  const getItemVendorId = useCallback((item: any) => {
    if (item.vendor_id) return item.vendor_id;
    return (billsByItem[item.id] ?? []).find((bill) => bill.vendor_id && vendorNameMap[bill.vendor_id])?.vendor_id ?? null;
  }, [billsByItem, vendorNameMap]);

  const getItemVendorName = useCallback((item: any) => {
    const inferredVendorId = getItemVendorId(item);
    const assignedName =
      (inferredVendorId && vendorNameMap[inferredVendorId]) ||
      (typeof item.vendor === "string" ? item.vendor.trim() : "") ||
      (typeof item.vendor_name === "string" ? item.vendor_name.trim() : "");
    if (assignedName) return assignedName;

    const linkedBills = billsByItem[item.id] ?? [];
    return linkedBills.map(getBillPayeeName).find(Boolean) || "Unassigned";
  }, [billsByItem, getBillPayeeName, getItemVendorId, vendorNameMap]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const isItemMatchingSearch = useCallback(
    (it: any) => {
      if (!normalizedQuery) return true;
      const vendorId = (it as any).vendor_id;
      const itemBills = billsByItem?.[it.id] || [];
      const billVendorName = itemBills.map((b) => b.vendor_name || (b.vendor_id ? vendorNameMap[b.vendor_id] : null)).find(Boolean) || "";
      const vendorName = (vendorId && vendorNameMap[vendorId]) || (it as any).vendor_name || billVendorName || "";
      const description = it.description || "";
      const categoryName = it.category_name || "";
      const lineType = it.line_type || "";
      const details = it.details || "";
      const spine = resolveItemSpineCategory(it);
      const spineDef = SPINE_CATEGORIES[spine] || SPINE_CATEGORIES.CON;
      const subcatDef = spineDef.subcategories?.find((s) => s.name === lineType || s.name === categoryName);
      const costCode = subcatDef?.defaultCostCode || "";

      // Also search bills associated with item
      const billsText = itemBills
        .map((b) => `${b.document_name || ""} ${b.reference || ""} ${b.vendor_name || ""}`)
        .join(" ");

      const fullSearchText = `${description} ${categoryName} ${lineType} ${details} ${vendorName} ${costCode} ${spineDef.code} ${spineDef.name} ${billsText}`.toLowerCase();

      const words = normalizedQuery.split(/\s+/).filter(Boolean);
      return words.every((w) => fullSearchText.includes(w));
    },
    [normalizedQuery, vendorNameMap, billsByItem]
  );

  const groupKeyOf = (it: any) => resolveItemSpineCategory(it);

  const spineGroups = useMemo(() => {
    const map: Record<SpineCategory, typeof localItems> = {
      ACQ: [],
      PRE: [],
      CON: [],
      FIN: [],
      HOLD: [],
      DIS: [],
      REV: [],
    };

    for (const it of localItems) {
      const spine = resolveItemSpineCategory(it);
      map[spine].push(it);
    }

    return SPINE_ORDER.map((code) => {
      const def = SPINE_CATEGORIES[code];
      const allCategoryItems = map[code];
      const matchingItems = normalizedQuery ? allCategoryItems.filter(isItemMatchingSearch) : allCategoryItems;
      return {
        code,
        name: `${def.code} · ${def.name.toUpperCase()}`,
        title: def.name,
        shortName: def.shortName,
        def,
        allItems: allCategoryItems,
        items: matchingItems,
      };
    });
  }, [localItems, normalizedQuery, isItemMatchingSearch]);

  const totalMatchingItems = useMemo(() => {
    if (!normalizedQuery) return localItems.length;
    return spineGroups.reduce((acc, g) => acc + g.items.length, 0);
  }, [normalizedQuery, spineGroups, localItems.length]);

  const groups = useMemo(() => {
    const visibleSpineGroups = spineGroups.filter((g) => !deletedCategories.includes(g.code));
    if (activeSpineFilter === "ALL") {
      if (normalizedQuery) {
        // When searching, show categories with matches
        return visibleSpineGroups.filter((g) => g.items.length > 0);
      }
      return visibleSpineGroups.filter(
        (g) => ESTIMATE_CATEGORY_ORDER.includes(g.code) || g.items.length > 0,
      );
    }
    return visibleSpineGroups.filter((g) => g.code === activeSpineFilter);
  }, [spineGroups, activeSpineFilter, normalizedQuery, deletedCategories]);

  // ---------- Cost tracking (bills, actuals, projections) ----------
  const costing = (i: any) => deriveLineCosting(i, billsIndex);
  const rollup = useMemo(() => rollupCosting(localItems as never, billsIndex), [localItems, billsIndex]);
  const rollupFor = (list: typeof items) => rollupCosting(list as never, billsIndex);

  // Column visibility state
  const [visibleCols, setVisibleCols] = useState<Record<ColKey, boolean>>({
    cost_code: true,
    description: true,
    category: true,
    subcategory: true,
    vendor: true,
    qty: true,
    unit: true,
    unit_cost: true,
    cost_total: true,
    markup: true,
    total: true,
    bills: true,
    committed: true,
    actual_cost: true,
    variance: true,
    actual_remaining: true,
    cost_to_complete: true,
    complete: true,
    projected_cost: true,
    projected_remaining: true,
  });

  // Cost tracking / budget columns are strictly available ONLY in Budget view (approved/locked).
  // In Draft Estimate view, only the 10 core estimate fields are rendered.
  const [trackingOn, setTrackingOn] = useState(() => isBudgetOrLocked);
  useEffect(() => {
    setTrackingOn(isBudgetOrLocked);
  }, [isBudgetOrLocked]);

  const isVisible = (k: ColKey) => {
    if (!visibleCols[k]) return false;
    // Tracking columns (Bills, Actual, Variance, etc.) MUST NEVER show in Estimate view
    if (TRACKING_COLS.includes(k)) {
      return isBudgetOrLocked && trackingOn;
    }
    return true;
  };

  // Collapsed categories state
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const allCollapsed = groups.length > 0 && groups.every((g) => collapsed[g.code]);
  const toggleAll = () => {
    const next: Record<string, boolean> = {};
    for (const g of groups) next[g.code] = !allCollapsed;
    setCollapsed(next);
  };

  const lineCost = (i: any) => Number(i.quantity) * Number(i.unit_cost);
  const lineTotal = (i: any) => lineCost(i) * (1 + Number(i.markup_pct ?? 0) / 100);
  const subtotalFor = (list: typeof items) => list.reduce((s, i) => s + lineCost(i), 0);
  const totalWithMarkupFor = (list: typeof items) => list.reduce((s, i) => s + lineTotal(i), 0);

  // Approved Change Orders calculation & mapping
  const approvedCOs = changeOrdersList.filter((co) => co.status === "approved");
  const approvedCOTotal = approvedCOs.reduce((sum, co) => sum + (Number(co.cost_impact) || 0), 0);

  // Map each line item to its approved change order delta
  const lineCOImpactMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const co of approvedCOs) {
      if (co.line_item_id) {
        map[co.line_item_id] = (map[co.line_item_id] || 0) + (Number(co.cost_impact) || 0);
      } else if (co.line_item_description || co.description) {
        const q = (co.line_item_description || co.description || "").toLowerCase();
        const matched = localItems.find((it) => {
          const d = (it.description || "").toLowerCase();
          return d && (q.includes(d) || q.split(/\s+/).some((w) => w.length > 3 && d.includes(w)));
        });
        if (matched) {
          map[matched.id] = (map[matched.id] || 0) + (Number(co.cost_impact) || 0);
        }
      }
    }
    return map;
  }, [approvedCOs, localItems]);

  const subtotal = spineGroups.reduce((s, g) => s + subtotalFor(g.allItems), 0);
  const markedUpSubtotal = spineGroups.reduce((s, g) => s + totalWithMarkupFor(g.allItems), 0);
  const effectiveBase = markedUpSubtotal + approvedCOTotal;
  const tax = effectiveBase * (Number(estimate?.tax_pct ?? 0) / 100);
  const margin = (effectiveBase + tax) * (Number(estimate?.margin_pct ?? 0) / 100);
  const total = effectiveBase + tax + margin;

  const stampEdit = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) await supabase.from("estimates").update({ updated_by: user.id }).eq("id", estimateId);
    qc.invalidateQueries({ queryKey: ["estimate", estimateId] });
    qc.invalidateQueries({ queryKey: ["deal_uw_estimate", resolvedDealId] });
    qc.invalidateQueries({ queryKey: ["deal-activities", resolvedDealId] });
    qc.invalidateQueries({ queryKey: ["projects", "pnl"] });
  };

  // Item selection & batch margin state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchMarginInput, setBatchMarginInput] = useState<string>("15");
  const [batchMarginPending, setBatchMarginPending] = useState(false);
  const [batchVendorId, setBatchVendorId] = useState<string | null>(null);
  const [batchVendorPending, setBatchVendorPending] = useState(false);

  const applyBatchMargin = async (targetItemIds?: string[], targetMargin?: number) => {
    const marginToApply = targetMargin !== undefined ? targetMargin : (Number(batchMarginInput) || 0);
    setBatchMarginPending(true);
    try {
      setLocalItems((prev) =>
        prev.map((it) => {
          if (!targetItemIds || targetItemIds.includes(it.id)) {
            return { ...it, markup_pct: marginToApply };
          }
          return it;
        })
      );

      await batchUpdateEstimateItems({
        data: {
          estimateId,
          itemIds: targetItemIds && targetItemIds.length > 0 ? targetItemIds : undefined,
          patch: {
            markup_pct: marginToApply,
          },
        },
      });

      qc.invalidateQueries({ queryKey: ["estimate_items", estimateId] });
      await stampEdit();
      toast.success(
        targetItemIds && targetItemIds.length > 0
          ? `Updated margin to ${marginToApply}% on ${targetItemIds.length} selected lines`
          : `Updated margin to ${marginToApply}% across all lines`
      );
    } catch (err: any) {
      toast.error(err?.message || "Failed to apply margin");
    } finally {
      setBatchMarginPending(false);
    }
  };

  const applyBatchVendor = async () => {
    if (isBudgetOrLocked) {
      toast.error("This budget baseline is locked. Vendor assignments must be made through a Change Order.");
      return;
    }
    if (!batchVendorId || selectedIds.size === 0) return;

    const itemIds = Array.from(selectedIds);
    setBatchVendorPending(true);
    try {
      // Reuse the single-line assignment path once so legacy directory entries
      // are materialized in company_vendors before the remaining rows are saved.
      const [firstId, ...remainingIds] = itemIds;
      await updateEstimateItem({
        data: { id: firstId, estimateId, patch: { vendor_id: batchVendorId } },
      });
      if (remainingIds.length > 0) {
        await batchUpdateEstimateItems({
          data: {
            estimateId,
            itemIds: remainingIds,
            patch: { vendor_id: batchVendorId },
          },
        });
      }

      setLocalItems((prev) => prev.map((item) =>
        selectedIds.has(item.id) ? { ...item, vendor_id: batchVendorId } : item,
      ));
      qc.invalidateQueries({ queryKey: ["estimate_items", estimateId] });
      qc.invalidateQueries({ queryKey: ["company-vendors"] });
      await stampEdit();
      toast.success(`Assigned vendor to ${itemIds.length} estimate ${itemIds.length === 1 ? "line" : "lines"}`);
      setSelectedIds(new Set());
      setBatchVendorId(null);
    } catch (err: any) {
      qc.invalidateQueries({ queryKey: ["estimate_items", estimateId] });
      toast.error(err?.message || "Could not assign vendor to the selected estimate lines");
    } finally {
      setBatchVendorPending(false);
    }
  };

  const addItem = async (spineCode: SpineCategory, subcategoryName?: string, customDesc?: string, initialCost?: number) => {
    const catDef = SPINE_CATEGORIES[spineCode] || SPINE_CATEGORIES.CON;
    const subcat = subcategoryName || catDef.subcategories[0]?.name || "General";
    const defaultCostCode = catDef.subcategories.find((s) => s.name === subcat)?.defaultCostCode || `${spineCode}-100`;

    // Benchmark default unit costs for standard trades to avoid starting at $0 when not specified
    const DEFAULT_TRADE_BENCHMARKS: Record<string, number> = {
      Framing: 15000,
      Concrete: 12500,
      Plumbing: 9500,
      Electrical: 8500,
      HVAC: 11000,
      Roofing: 8000,
      Drywall: 7500,
      Painting: 5500,
      Foundation: 14000,
      Site: 6500,
    };
    let unitCost = initialCost ?? 0;
    if (unitCost === 0) {
      for (const [trade, cost] of Object.entries(DEFAULT_TRADE_BENCHMARKS)) {
        if (subcat.toLowerCase().includes(trade.toLowerCase())) {
          unitCost = cost;
          break;
        }
      }
      if (unitCost === 0 && spineCode === "CON") unitCost = 2500;
    }

    try {
      await addEstimateItem({
        data: {
          estimateId,
          category: "materials",
          category_name: `${catDef.code} · ${catDef.name}`,
          line_type: subcat,
          description: customDesc || `[${defaultCostCode}] New ${subcat} item`,
          quantity: 1,
          unit: "ea",
          unit_cost: unitCost,
          markup_pct: Number(estimate?.margin_pct || 0),
        },
      });
      qc.invalidateQueries({ queryKey: ["estimate_items", estimateId] });
      await stampEdit();
      toast.success("Added new line item");
    } catch (err: any) {
      toast.error(err?.message || "Failed to add line item");
    }
  };

  const updateItem = async (
    id: string,
    patch: Partial<{
      description: string;
      details: string;
      quantity: number;
      unit: string;
      unit_cost: number;
      markup_pct: number;
      category: "labor" | "materials" | "equipment";
      line_type: string;
      category_name: string;
      actual_cost: number;
      cost_to_complete: number | null;
      is_complete: boolean;
      vendor_id?: string | null;
    }>
  ) => {
    const trackingOnlyKeys = new Set(["actual_cost", "cost_to_complete", "is_complete", "vendor_id"]);
    const patchKeys = Object.keys(patch);
    const isTrackingOnlyPatch = patchKeys.length > 0 && patchKeys.every((k) => trackingOnlyKeys.has(k));
    if (isBudgetOrLocked && !isTrackingOnlyPatch) {
      toast.error("This budget baseline is locked. Changes must be made through a Change Order.");
      return;
    }
    setLocalItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, ...patch } : it))
    );

    if (Object.keys(patch).length > 0) {
      try {
        await updateEstimateItem({
          data: {
            id,
            estimateId,
            patch,
          },
        });
      } catch (err: any) {
        console.error("updateEstimateItem error:", err);
        toast.error(err?.message || "Could not save estimate line");
        qc.invalidateQueries({ queryKey: ["estimate_items", estimateId] });
        return;
      }
    }
    qc.invalidateQueries({ queryKey: ["estimate_items", estimateId] });
    await stampEdit();
  };

  const deleteItem = async (id: string) => {
    if (isBudgetOrLocked) {
      toast.error("This budget baseline is locked. Line items cannot be deleted directly.");
      return;
    }
    try {
      await deleteEstimateItem({ data: { id, estimateId } });
      qc.invalidateQueries({ queryKey: ["estimate_items", estimateId] });
      await stampEdit();
      toast.success("Line item removed");
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete line item");
    }
  };

  // ---------- Requirement 34: Editable estimate name ----------
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const nameInputRef = useRef<HTMLInputElement>(null);

  const startEditingName = () => {
    setNameDraft(estimate?.name ?? "");
    setEditingName(true);
    setTimeout(() => nameInputRef.current?.focus(), 50);
  };

  const commitName = async () => {
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== estimate?.name) {
      await updateEstimate({ name: trimmed });
      toast.success("Estimate renamed");
    }
    setEditingName(false);
  };

  // ---------- Requirement 31: Excel / CSV import ----------
  const importRef = useRef<HTMLInputElement>(null);

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isBudgetOrLocked) {
      toast.error("This budget baseline is locked. Direct import is disabled.");
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const XLSX = await import("xlsx");
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      if (!ws) throw new Error("No sheet found in file");
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: "" });
      if (!rows.length) throw new Error("No data rows found");

      // Auto-detect column headers (case-insensitive, flexible)
      const keys = Object.keys(rows[0]);
      const find = (patterns: RegExp[]) =>
        keys.find((k) => patterns.some((p) => p.test(k.toLowerCase())));

      const descCol = find([/desc/, /item/, /name/, /line/]);
      const qtyCol = find([/qty/, /quantity/, /count/]);
      const unitCol = find([/unit(?!.*cost)/, /uom/, /measure/]);
      const unitCostCol = find([/unit.?cost/, /unit.?price/, /rate/, /price/]);
      const markupCol = find([/markup/, /margin/]);
      const categoryCol = find([/category/, /cat/, /division/, /type/]);

      if (!descCol) throw new Error("Could not find a Description/Item/Name column");

      let imported = 0;
      let skippedNonConstruction = 0;
      for (const row of rows) {
        const description = String(row[descCol] ?? "").trim();
        if (!description) continue;

        const qty = Number(qtyCol ? row[qtyCol] : 1) || 1;
        const unit = String(unitCol ? row[unitCol] : "ea").trim() || "ea";
        const unitCost = Number(unitCostCol ? row[unitCostCol] : 0) || 0;
        const markup = Number(markupCol ? row[markupCol] : (estimate?.margin_pct ?? 0)) || 0;
        const catRaw = String(categoryCol ? row[categoryCol] : "").trim();

        // Construction estimates accept pre-development, construction,
        // disposition, and revenue lines. Deal-level acquisition, financing,
        // and holding lines remain in the underwriting model.
        let categoryName = "CON · Construction";
        const catUp = catRaw.toUpperCase();
        let resolvedCode: SpineCategory | null = null;
        for (const code of SPINE_ORDER) {
          const def = SPINE_CATEGORIES[code];
          if (
            catUp === code ||
            catUp.startsWith(`${code} `) ||
            catUp.startsWith(`${code}·`) ||
            catRaw.toLowerCase().startsWith(def.name.toLowerCase())
          ) {
            resolvedCode = code;
            break;
          }
        }
        if (resolvedCode && !ESTIMATE_CATEGORY_ORDER.includes(resolvedCode)) {
          skippedNonConstruction++;
          continue;
        }
        if (resolvedCode) {
          const def = SPINE_CATEGORIES[resolvedCode];
          categoryName = `${def.code} · ${def.name}`;
        }

        try {
          await addEstimateItem({
            data: {
              estimateId,
              category: "materials",
              category_name: categoryName,
              line_type: catRaw || "General",
              description,
              quantity: qty,
              unit,
              unit_cost: unitCost,
              markup_pct: markup,
            },
          });
          imported++;
        } catch (err) {
          console.warn(`[import] Failed to import row "${description}":`, err);
        }
      }

      qc.invalidateQueries({ queryKey: ["estimate_items", estimateId] });
      await stampEdit();
      toast.success(
        `Imported ${imported} line item${imported === 1 ? "" : "s"}${skippedNonConstruction ? `; skipped ${skippedNonConstruction} deal-level acquisition/financing/holding line${skippedNonConstruction === 1 ? "" : "s"}` : ""} from ${file.name}`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Import failed");
    } finally {
      if (importRef.current) importRef.current.value = "";
    }
  };

  const updateEstimate = async (patch: Partial<{ name: string; status: string; tax_pct: number; margin_pct: number }>) => {
    const { data: { user } } = await supabase.auth.getUser();
    await supabase.from("estimates").update({ ...patch, ...(user ? { updated_by: user.id } : {}) }).eq("id", estimateId);
    qc.invalidateQueries({ queryKey: ["estimate", estimateId] });
    qc.invalidateQueries({ queryKey: ["estimates"] });
    qc.invalidateQueries({ queryKey: ["projects", "pnl"] });  };

  // ---------- Drag & drop ----------
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const findContainer = (id: string): string | null => {
    if (id.startsWith("group:")) return id.slice("group:".length);
    const it = localItems.find((x) => x.id === id);
    return it ? resolveItemSpineCategory(it) : null;
  };

  const handleDragOver = (e: DragOverEvent) => {
    if (isBudgetOrLocked) return;
    const { active, over } = e;
    if (!over) return;
    const activeId = String(active.id);
    const overId = String(over.id);
    const activeContainer = findContainer(activeId);
    const overContainer = findContainer(overId);
    if (!activeContainer || !overContainer || activeContainer === overContainer) return;

    setLocalItems((prev) => {
      const active = prev.find((x) => x.id === activeId);
      if (!active) return prev;
      const targetCatDef = SPINE_CATEGORIES[overContainer as SpineCategory] || SPINE_CATEGORIES.CON;
      const patched: any = {
        ...active,
        category_name: `${targetCatDef.code} · ${targetCatDef.name}`,
      };
      const without = prev.filter((x) => x.id !== activeId);
      const overIndex = overId.startsWith("group:")
        ? without.length
        : without.findIndex((x) => x.id === overId);
      const insertAt = overIndex >= 0 ? overIndex : without.length;
      return [...without.slice(0, insertAt), patched, ...without.slice(insertAt)];
    });
  };

  const handleDragEnd = async (e: DragEndEvent) => {
    if (isBudgetOrLocked) return;
    const { active, over } = e;
    if (!over) return;
    const activeId = String(active.id);
    const overId = String(over.id);
    const activeItem = localItems.find((x) => x.id === activeId);
    if (!activeItem) return;
    const activeContainer = groupKeyOf(activeItem);
    const overContainer = findContainer(overId) ?? activeContainer;

    let updated = localItems;
    if (!overId.startsWith("group:") && activeId !== overId) {
      const containerItems = localItems.filter((x) => groupKeyOf(x) === overContainer);
      const oldIdx = containerItems.findIndex((x) => x.id === activeId);
      const newIdx = containerItems.findIndex((x) => x.id === overId);
      if (oldIdx >= 0 && newIdx >= 0 && oldIdx !== newIdx) {
        const reordered = arrayMove(containerItems, oldIdx, newIdx);
        const others = localItems.filter((x) => groupKeyOf(x) !== overContainer);
        updated = [...others, ...reordered];
        setLocalItems(updated);
      }
    }

    const affected = new Set<string>([activeContainer, overContainer]);
    const updates: Promise<unknown>[] = [];
    for (const container of affected) {
      const list = updated.filter((x) => groupKeyOf(x) === container);
      list.forEach((it, idx) => {
        const targetCatDef = SPINE_CATEGORIES[container as SpineCategory] || SPINE_CATEGORIES.CON;
        const patch: Record<string, unknown> = {
          sort_order: idx,
          category_name: `${targetCatDef.code} · ${targetCatDef.name}`,
        };
        updates.push(Promise.resolve(supabase.from("estimate_items").update(patch as never).eq("id", it.id)));
      });
    }
    try {
      await Promise.all(updates);
    } catch (err) {
      toast.error("Failed to save order");
    }
    qc.invalidateQueries({ queryKey: ["estimate_items", estimateId] });
    await stampEdit();
  };

  if (!estimate) return <div className="p-8 text-muted-foreground">Loading...</div>;

  return (
    <>
      <TopBar
        title={
          editingName ? (
            <input
              ref={nameInputRef}
              type="text"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={() => void commitName()}
              onKeyDown={(e) => {
                if (e.key === "Enter") void commitName();
                if (e.key === "Escape") setEditingName(false);
              }}
              className="bg-transparent border-b border-primary text-foreground font-display font-bold text-base focus:outline-none w-full max-w-md"
            />
          ) : (
            <span className="inline-flex items-center gap-2 group cursor-pointer" onClick={startEditingName}>
              {estimate.name}
              <Pencil className="size-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
            </span>
          )
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            {can.edit && <button
              type="button"
              disabled={duplicateEstimate.isPending}
              onClick={() => duplicateEstimate.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-semibold hover:bg-muted disabled:opacity-50"
            >
              {duplicateEstimate.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Copy className="size-3.5" />}
              {duplicateEstimate.isPending ? "Creating draft…" : "Copy as draft"}
            </button>}
            {existingSchedule ? (
              <Link
                to="/schedules/$scheduleId"
                params={{ scheduleId: existingSchedule.id }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-display font-bold uppercase tracking-wider bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition shadow-sm"
              >
                <CalendarDays className="size-3.5 text-white" />
                View Schedule →
              </Link>
            ) : (
              <button
                onClick={() => setBuilderOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-display font-bold uppercase tracking-wider bg-accent-yellow text-black hover:bg-accent-yellow/90 rounded-lg transition shadow-md shadow-accent-yellow/10"
              >
                <Sparkles className="size-3.5" />
                Generate Schedule with Foreman
              </button>
            )}
          </div>
        }
      />
      <style>{`
        @media print {
          @page { margin: 12mm 10mm; size: letter portrait; }
          .no-print,
          nav,
          aside,
          header,
          [role="status"],
          .blueprint-grid > header,
          .TopBar,
          button[type="button"] {
            display: none !important;
          }
          .print-open { display: block !important; }
          .print-card { break-inside: avoid; page-break-inside: avoid; box-shadow: none !important; border: 1px solid #e2e8f0 !important; background: #fff !important; }
          .print-shell { background: #fff !important; padding: 0 !important; max-width: none !important; margin: 0 !important; width: 100% !important; }
          .print-input { background: transparent !important; border: 0 !important; padding: 0 !important; }
          input, textarea, select, button { color: #111 !important; }
          body, html { background: #fff !important; color: #111 !important; font-size: 11px !important; }

          /* Force tables to fit printable letter width without cutoffs or overlapping */
          .overflow-x-auto {
            overflow: visible !important;
          }
          table {
            min-width: 100% !important;
            width: 100% !important;
            table-layout: auto !important;
          }
          table colgroup {
            display: none !important;
          }
          th, td {
            min-width: 0 !important;
            padding: 4px 6px !important;
            font-size: 10px !important;
          }
          th {
            background-color: #f8fafc !important;
            color: #475569 !important;
            border-bottom: 1px solid #cbd5e1 !important;
          }
          tr {
            break-inside: avoid;
            page-break-inside: avoid;
          }
        }
      `}</style>
      <div className="print-shell w-full px-4 sm:px-6 lg:px-10 py-6 space-y-6 min-w-0">
        {/* Dedicated Branded Print Header (Shown only on print / PDF print view) */}
        <div className="hidden print:block border-b border-border/80 pb-4 mb-6">
          <div className="flex items-start justify-between gap-8 pb-3 border-b border-border/60">
            {/* Left Column: Brand Logo + Company Name & Subtitle */}
            <div className="flex items-center gap-3.5 max-w-[55%]">
              <img
                src={branding?.logoDataUrl || "/builtraa-logo.png"}
                alt="Logo"
                className="h-10 max-w-[120px] object-contain shrink-0"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = "none";
                }}
              />
              <div className="min-w-0">
                <h1 className="font-display font-bold text-lg text-foreground tracking-tight leading-snug truncate">
                  {branding?.name || "BUILTRAA"}
                </h1>
                <p className="text-xs text-muted-foreground font-mono mt-0.5 tracking-wider uppercase font-semibold">
                  {isConstruction ? "CONSTRUCTION ESTIMATE" : "PROJECT ESTIMATE"}
                  {branding?.license ? ` · ${branding.license}` : ""}
                </p>
              </div>
            </div>

            {/* Right Column: Estimate Name, Address, & Metadata */}
            <div className="text-right shrink-0 max-w-[45%]">
              <h2 className="font-display font-bold text-base text-foreground leading-snug line-clamp-1">
                {estimate.name || "Estimate"}
              </h2>
              <DealCustomer dealId={resolvedDealId} estimateId={estimateId} />
              {attachedDeal?.address && (
                <p className="text-xs text-muted-foreground font-mono mt-0.5 truncate">
                  {attachedDeal.address}{attachedDeal.city ? `, ${attachedDeal.city}` : ""}
                </p>
              )}
              <p className="text-[10px] text-muted-foreground font-mono mt-0.5">
                Generated {new Date().toLocaleDateString("en-US")} · {localItems.length} line item{localItems.length === 1 ? "" : "s"}
              </p>
            </div>
          </div>

          {/* Bottom Strip: Company Contact Info Lines */}
          {branding?.contactLines && branding.contactLines.length > 0 && (
            <div className="pt-2">
              <p className="text-[10px] text-muted-foreground font-mono tracking-tight leading-relaxed">
                {branding.contactLines.join("   ·   ")}
              </p>
            </div>
          )}
        </div>

        {/* Metadata bar */}
        <div className="no-print print-card bg-card border border-border rounded-xl px-4 sm:px-6 py-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-[11px] font-mono text-muted-foreground">
          <span>
            CREATED <span className="text-foreground">{fmtDate((estimate as any).created_at)}</span>
            {creator?.display_name && <> BY <span className="text-foreground">{creator.display_name}</span></>}
          </span>
          <span>
            LAST EDITED <span className="text-foreground">{fmtDate((estimate as any).updated_at)}</span>
            {editor?.display_name && <> BY <span className="text-foreground">{editor.display_name}</span></>}
          </span>
          <div className="ml-auto no-print flex items-center gap-2">
            {existingSchedule ? (
              <Link
                to="/schedules/$scheduleId"
                params={{ scheduleId: existingSchedule.id }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono font-medium border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition"
              >
                <CalendarDays className="size-3 text-emerald-600 dark:text-emerald-400" />
                View Schedule →
              </Link>
            ) : (
              <button
                onClick={() => setBuilderOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-display font-bold uppercase tracking-wider bg-accent-yellow text-black hover:bg-accent-yellow/90 rounded-md transition shadow-xs"
              >
                <Sparkles className="size-3 mr-0.5" />
                Generate Schedule
              </button>
            )}
            {/* S2 Lock Budget Button */}
            <LockBudgetButton estimateId={estimateId} />
            <EstimateAttach
              estimateId={estimateId}
              dealId={(estimate as any).deal_id ?? null}
              projectId={(estimate as any).project_id ?? null}
              onChanged={() => {
                qc.invalidateQueries({ queryKey: ["estimate", estimateId] });
                qc.invalidateQueries({ queryKey: ["estimates"] });
                qc.invalidateQueries({ queryKey: ["attached-deal", estimateId] });
              }}
            />
          </div>
        </div>

        {attachedDeal && (
          <div className="no-print px-4 py-2 bg-accent-yellow/5 border border-accent-yellow/30 text-[11px] font-mono text-accent-yellow rounded-md">
            Pulled from linked deal: <span className="font-semibold">{attachedDeal.address}</span>
            {(attachedDeal.city || attachedDeal.state) && (
              <span className="text-muted-foreground"> · {[attachedDeal.city, attachedDeal.state].filter(Boolean).join(", ")}</span>
            )}
            {" — Buildable SF, dev budget and ARV stay in sync with the deal card. Anything you type here overrides it."}
          </div>
        )}

        <div className="no-print">
          <DeveloperMetrics
            key={`${estimateId}-${resolvedDealId ?? (estimate as any).project_id ?? "none"}`}
            estimateId={estimateId}
            items={localItems as never}
            taxPct={Number(estimate.tax_pct ?? 0)}
            marginPct={Number(estimate.margin_pct ?? 0)}
            dealId={resolvedDealId}
          />
        </div>

        {trackingOn && (
          <div className="no-print">
            <EstimateCostSummary
              rollup={rollup}
              revenue={(estimate as any)?.contract_value || (estimate as any)?.total_price || total}
              livingSf={(attachedDeal as any)?.max_buildable_sf || (estimate as any)?.living_area_sf}
              marginPct={Number(estimate?.margin_pct || 0)}
              projectId={(estimate as any)?.project_id}
            />
          </div>
        )}

        {isBudgetOrLocked && (
          <div className="no-print flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 font-mono text-xs shadow-2xs">
            <div className="flex items-center gap-3">
              <div className="size-8 rounded-lg bg-emerald-500/20 flex items-center justify-center shrink-0">
                <Lock className="size-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div>
                <p className="font-bold uppercase tracking-wider text-sm flex items-center gap-2">
                  <span>Approved Budget · Baseline Locked</span>
                  <span className="text-[10px] font-normal px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40">
                    Active State
                  </span>
                </p>
                <p className="text-muted-foreground text-xs mt-0.5">
                  {lockState?.locked_by_name ? `Approved by ${lockState.locked_by_name}` : "Approved"}
                  {lockState?.locked_at ? ` on ${new Date(lockState.locked_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}` : ""}.
                  Direct line editing is locked. All scope or cost updates must go through <strong>Change Orders</strong>.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-semibold px-2.5 py-1 rounded-md bg-background/80 border border-border text-foreground font-mono">
                Locked Baseline: {formatUSD(Math.round(total), { decimals: 0 })}
              </span>
            </div>
          </div>
        )}

        <div className="no-print grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
          <Field
            label="Tax %"
            value={String(estimate.tax_pct)}
            disabled={isBudgetOrLocked}
            onChange={(v) => updateEstimate({ tax_pct: Number(v) })}
          />
          <div className="print-card bg-card border border-border rounded-xl p-4 shadow-sm flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Margin %</p>
              {batchMarginPending && <Loader2 className="size-3 animate-spin text-primary" />}
            </div>
            <div className="flex items-baseline gap-1.5 my-1">
              {isBudgetOrLocked ? (
                <span className="text-2xl font-display font-bold tabular-nums text-foreground">
                  {estimate.margin_pct ?? 0}%
                </span>
              ) : (
                <>
                  <NumericInput
                    value={String(estimate.margin_pct ?? 0)}
                    onCommit={(plain) => {
                      updateEstimate({ margin_pct: Number(plain) });
                      setBatchMarginInput(plain);
                    }}
                    className="print-input w-28 bg-transparent text-2xl font-display font-bold tabular-nums focus:outline-none"
                  />
                  <span className="text-sm font-mono text-muted-foreground">%</span>
                </>
              )}
            </div>
            {!isBudgetOrLocked && (
              <div className="no-print pt-2 border-t border-border/50 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono">
                <button
                  type="button"
                  disabled={batchMarginPending}
                  onClick={() => applyBatchMargin(undefined, Number(estimate.margin_pct || 0))}
                  className="inline-flex items-center gap-1 text-primary hover:underline hover:text-primary/90 font-semibold cursor-pointer disabled:opacity-50"
                  title="Apply this margin % to all line items"
                >
                  <Percent className="size-3" /> Apply to All Lines
                </button>
                {selectedIds.size > 0 && (
                  <button
                    type="button"
                    disabled={batchMarginPending}
                    onClick={() => applyBatchMargin(Array.from(selectedIds), Number(estimate.margin_pct || 0))}
                    className="inline-flex items-center gap-1 text-accent-yellow hover:underline font-semibold cursor-pointer disabled:opacity-50"
                    title={`Apply this margin % to ${selectedIds.size} selected line items`}
                  >
                    Apply to Selected ({selectedIds.size})
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="print-card bg-gradient-to-br from-accent-yellow/10 to-transparent border border-accent-yellow/40 rounded-xl p-4 shadow-sm">
            <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">Estimate Grand Total</p>
            <p className="text-2xl sm:text-3xl font-display font-extrabold text-accent-yellow tabular-nums leading-none">
              {formatUSD(total, { decimals: 2 })}
            </p>
          </div>
        </div>

        {dealEstimateFacts?.estimateId === estimateId && (
          <div className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-3">
            <div>
              <div className="text-xs text-muted-foreground">Deal construction forecast</div>
              <strong>{formatUSD(dealUw.constructionTotal, { decimals: 2 })}</strong>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Total deal cost</div>
              <strong>{formatUSD(dealUw.totalCost, { decimals: 2 })}</strong>
            </div>
            {dealUw.arv > 0 && (
              <div>
                <div className="text-xs text-muted-foreground">Deal margin on ARV</div>
                <strong>{dealUw.margin.toFixed(1)}%</strong>
              </div>
            )}
          </div>
        )}

        {/* Spine Categories Filter Bar (R1 / R2 Framework) */}
        <div className="no-print flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
          <button
            type="button"
            onClick={() => setActiveSpineFilter("ALL")}
            className={`px-3 py-1.5 rounded-full text-xs font-mono font-semibold transition border flex items-center gap-2 shrink-0 ${
              activeSpineFilter === "ALL"
                ? "bg-primary text-primary-foreground border-primary shadow-xs"
                : "bg-card text-muted-foreground hover:text-foreground border-border/80"
            }`}
          >
            <span>All</span>
            <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono ${activeSpineFilter === "ALL" ? "bg-white/20 text-white" : "bg-muted text-muted-foreground"}`}>
              {localItems.length}
            </span>
          </button>
          {ESTIMATE_CATEGORY_ORDER.map((code) => {
            const def = SPINE_CATEGORIES[code];
            const count = spineGroups.find((g) => g.code === code)?.items.length ?? 0;
            const isActive = activeSpineFilter === code;
            return (
              <button
                key={code}
                type="button"
                onClick={() => setActiveSpineFilter(code)}
                className={`px-3 py-1.5 rounded-full text-xs font-mono font-semibold transition border flex items-center gap-2 shrink-0 ${
                  isActive
                    ? "bg-primary text-primary-foreground border-primary shadow-xs"
                    : "bg-card text-foreground hover:bg-muted/30 border-border/80"
                }`}
              >
                <span className={isActive ? "text-white" : def.colorClass}>{code}</span>
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono ${isActive ? "bg-white/20 text-white" : "bg-muted text-muted-foreground"}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Toolbar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Search filter input (Requirement 18) */}
            <div className="relative flex items-center min-w-[200px] sm:min-w-[260px]">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
              <Input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search line items, cost codes, trades..."
                className="h-8 pl-8 pr-7 text-xs font-mono w-full bg-card border-border/80 focus-visible:ring-1 focus-visible:ring-primary placeholder:text-muted-foreground/70"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5"
                  title="Clear search"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            {searchQuery && (
              <span className="text-xs font-mono text-muted-foreground bg-muted/60 px-2.5 py-1 rounded-md border border-border/60">
                {totalMatchingItems} {totalMatchingItems === 1 ? "match" : "matches"}
              </span>
            )}

            <Button size="sm" variant="outline" onClick={toggleAll}>
              {allCollapsed ? "Expand all" : "Collapse all"}
            </Button>
            {isBudgetOrLocked && (
              <Button
                size="sm"
                variant={trackingOn ? "default" : "outline"}
                onClick={() => setTrackingOn((v) => !v)}
                className={trackingOn ? "bg-primary text-primary-foreground font-semibold" : "font-semibold"}
                title="Toggle Cost-to-Complete & Live Cost Tracking view (2.22)"
              >
                <Layers className="size-3.5 mr-1.5" />
                {trackingOn ? "Cost-to-Complete On" : "Cost Tracking / CTC"}
              </Button>
            )}

            <Button
              size="sm"
              variant="outline"
              onClick={() => setBillsLedgerOpen(true)}
              className="font-semibold gap-1.5 bg-card hover:bg-muted/40 border-border/80"
              title="View consolidated bills & invoices ledger and export to Excel"
            >
              <Receipt className="size-3.5 text-primary" />
              <span>Bills & Invoices</span>
              {allEstimateBills.length > 0 && (
                <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-mono bg-primary/10 text-primary">
                  {allEstimateBills.length}
                </Badge>
              )}
            </Button>

            <Popover>
              <PopoverTrigger asChild>
                <Button size="sm" variant="outline">
                  <SlidersHorizontal className="size-3.5 mr-1.5" /> Columns
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-64 p-2 space-y-1.5">
                {isBudgetOrLocked && (
                  <div className="pb-2 mb-1 border-b border-border/60 flex items-center justify-between gap-1.5 px-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="h-6 px-2 text-[10px] font-mono font-semibold"
                      onClick={() => {
                        setVisibleCols((prev) => ({
                          ...prev,
                          category: false,
                          subcategory: false,
                          unit: false,
                          unit_cost: false,
                          markup: false,
                          description: true,
                          vendor: true,
                          qty: true,
                          cost_total: true,
                          total: true,
                          bills: true,
                          committed: true,
                          actual_cost: true,
                          variance: true,
                          actual_remaining: true,
                          cost_to_complete: true,
                          complete: true,
                          projected_cost: true,
                          projected_remaining: true,
                        }));
                      }}
                    >
                      Cost-to-Complete
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-[10px] font-mono text-muted-foreground"
                      onClick={() => {
                        const allOn: any = {};
                        ALL_COLUMNS.forEach((c) => { allOn[c.key] = true; });
                        setVisibleCols(allOn);
                      }}
                    >
                      Show All
                    </Button>
                  </div>
                )}
                {ALL_COLUMNS.filter(
                  (c) => !c.tracking || (isBudgetOrLocked && trackingOn),
                ).map((c) => (
                  <label key={c.key} className="flex items-center gap-2 px-2 py-1 rounded hover:bg-muted cursor-pointer text-xs">
                    <Checkbox
                      checked={visibleCols[c.key]}
                      onCheckedChange={(v) => setVisibleCols((s) => ({ ...s, [c.key]: !!v }))}
                    />
                    {c.label}
                  </label>
                ))}
              </PopoverContent>
            </Popover>
          </div>
          <div className="flex items-center gap-2">
            <Popover>
              <PopoverTrigger asChild>
                <Button size="sm" variant="outline" className="font-semibold gap-1.5 cursor-pointer">
                  <Percent className="size-3.5 text-accent-yellow" /> Margin
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-72 p-4 space-y-3 bg-popover border border-border shadow-xl">
                <div className="space-y-1">
                  <h4 className="font-display font-bold text-xs uppercase tracking-wider text-foreground">Update Line Margins</h4>
                  <p className="text-[11px] text-muted-foreground">
                    Apply a markup % across lines to recalculate totals.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <NumericInput
                      value={batchMarginInput}
                      onCommit={(v) => setBatchMarginInput(v)}
                      className="w-full text-xs font-mono px-2.5 py-1.5 rounded-md bg-muted/50 border border-border focus:outline-none focus:border-primary pr-6 tabular-nums"
                      placeholder="15"
                    />
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-mono text-muted-foreground">%</span>
                  </div>
                  <div className="flex gap-1">
                    {["10", "15", "20", "25"].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setBatchMarginInput(pct)}
                        className={`px-1.5 py-1 text-[11px] font-mono rounded border transition cursor-pointer ${
                          batchMarginInput === pct
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-muted/40 hover:bg-muted border-border/70 text-foreground"
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-1.5 pt-1">
                  {selectedIds.size > 0 && (
                    <Button
                      size="sm"
                      className="w-full text-xs font-semibold justify-center cursor-pointer"
                      disabled={batchMarginPending}
                      onClick={() => applyBatchMargin(Array.from(selectedIds))}
                    >
                      {batchMarginPending ? <Loader2 className="size-3.5 animate-spin mr-1.5" /> : <Percent className="size-3.5 mr-1.5" />}
                      Apply to Selected ({selectedIds.size} lines)
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant={selectedIds.size > 0 ? "outline" : "default"}
                    className="w-full text-xs font-semibold justify-center cursor-pointer"
                    disabled={batchMarginPending}
                    onClick={() => applyBatchMargin()}
                  >
                    {batchMarginPending ? <Loader2 className="size-3.5 animate-spin mr-1.5" /> : <Percent className="size-3.5 mr-1.5" />}
                    Apply to All Lines ({localItems.length})
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
            <Button size="sm" variant="outline" onClick={() => window.print()}>
              <FileDown className="size-3.5 mr-1.5" /> Print
            </Button>
            <Button size="sm" variant="outline" onClick={() => exportEstimateToPdf(estimate as never, items as never)}>
              <FileDown className="size-3.5 mr-1.5" /> PDF
            </Button>
            <Button size="sm" variant="outline" onClick={() => exportEstimateToExcel(estimate as never, items as never)}>
              <FileSpreadsheet className="size-3.5 mr-1.5" /> Excel
            </Button>
            <input
              ref={importRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={handleImportExcel}
            />
            {!isBudgetOrLocked ? (
              <>
                <Button size="sm" variant="outline" onClick={() => importRef.current?.click()}>
                  <Upload className="size-3.5 mr-1.5" /> Import Excel
                </Button>
                <AddItemDialog
                  onAdd={(spine, sub, desc) => addItem(spine, sub, desc)}
                />
                <ManageCategoriesDialog
                  deletedCategories={deletedCategories}
                  onRestoreCategory={handleRestoreCategory}
                  onAddNewCategory={(code) => handleRestoreCategory(code)}
                />
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/30">
                <Lock className="size-3" /> Baseline Locked
              </span>
            )}
            {isBudgetOrLocked && (
              <EstimateUploadBillDialog
                estimateId={estimateId}
                dealId={(estimate as any)?.deal_id ?? null}
                items={items as any}
              />
            )}
          </div>
        </div>

        {(() => {
          const high = items.filter((i: any) => i.benchmark_flag === "high").length;
          const low = items.filter((i: any) => i.benchmark_flag === "low").length;
          const inRange = items.filter((i: any) => i.benchmark_flag === "in_range").length;
          if (high + low + inRange === 0) return null;
          return (
            <div className="no-print print-card bg-card border border-border rounded-xl px-4 sm:px-5 py-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-mono">
              <span className="text-[10px] uppercase tracking-widest text-muted-foreground">Benchmark</span>
              <span className="inline-flex items-center gap-1.5 text-foreground"><span className="size-2 rounded-full bg-amber-400" /><b className="text-amber-500 tabular-nums">{high}</b> above</span>
              <span className="inline-flex items-center gap-1.5 text-foreground"><span className="size-2 rounded-full bg-blue-400" /><b className="text-blue-500 tabular-nums">{low}</b> below</span>
              <span className="inline-flex items-center gap-1.5 text-foreground"><span className="size-2 rounded-full bg-emerald-500" /><b className="text-emerald-600 tabular-nums">{inRange}</b> in range</span>
            </div>
          );
        })()}

        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragOver={handleDragOver} onDragEnd={handleDragEnd}>
        {normalizedQuery && groups.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-card/60 p-8 text-center space-y-2.5">
            <Search className="size-6 text-muted-foreground mx-auto opacity-40" />
            <p className="text-sm font-display font-medium text-foreground">
              No line items found matching "{searchQuery}"
            </p>
            <p className="text-xs font-mono text-muted-foreground">
              Try searching for a different trade keyword, CSI masterformat code, or vendor.
            </p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setSearchQuery("")}
              className="mt-2 text-xs font-mono"
            >
              Clear Search Filter
            </Button>
          </div>
        ) : (
          groups.map((grp) => {
            const isOpen = normalizedQuery ? true : !collapsed[grp.code];
            const itemIds = grp.items.map((i) => i.id);
            return (
              <div key={grp.code} className="print-card bg-card border border-border rounded-xl overflow-hidden shadow-sm">
                <div className="relative pl-4 sm:pl-5 pr-4 sm:pr-6 py-3.5 border-b border-border flex flex-wrap gap-3 justify-between items-center bg-muted/20">
                  <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${grp.def.colorClass.replace("text-", "bg-")}`} />
                  <button
                    onClick={() => setCollapsed((s) => ({ ...s, [grp.code]: !s[grp.code] }))}
                    className="flex items-center gap-2.5 text-left hover:opacity-80 min-w-0"
                  >
                    <span className="no-print">
                      {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                    </span>
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border ${grp.def.badgeClass}`}>
                      {grp.code}
                    </span>
                    <h3 className="font-display font-bold text-sm uppercase tracking-wider text-foreground truncate">{grp.def.name}</h3>
                    <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                      ({grp.items.length}{normalizedQuery && grp.allItems && grp.items.length !== grp.allItems.length ? ` of ${grp.allItems.length}` : ""})
                    </span>
                  </button>
                <div className="flex items-center gap-4">
                  {trackingOn && (() => {
                    const g = rollupFor(grp.items);
                    const catVar = g.variance;
                    return (
                      <span className="hidden md:inline font-mono text-[11px] tabular-nums text-muted-foreground">
                        Actual <span className="text-foreground">{money(g.actual)}</span>
                        <span className="mx-2">·</span>
                        Variance{" "}
                        <span className={catVar < 0 ? "text-destructive font-semibold" : catVar > 0 ? "text-emerald-500 font-semibold" : "text-muted-foreground"}>
                          {catVar === 0 ? "$0.00" : `${catVar > 0 ? "+" : ""}${money(catVar)}`}
                        </span>
                        <span className="mx-2">·</span>
                        Projected{" "}
                        <span className={g.projectedRemaining < 0 ? "text-destructive" : "text-foreground"}>
                          {money(g.projectedCost)}
                        </span>
                      </span>
                    );
                  })()}
                  <span className="text-sm font-mono text-accent-yellow tabular-nums">
                    Subtotal <span className="text-muted-foreground">·</span> {formatUSD(subtotalFor(grp.items), { decimals: 2 })}
                  </span>
                  {!isBudgetOrLocked && (
                    <div className="no-print flex items-center gap-2">
                      <button
                        onClick={() => addItem(grp.code)}
                        className="text-[10px] font-mono uppercase text-primary hover:underline flex items-center gap-1 font-semibold"
                        title={`Add line item to ${grp.def.name}`}
                      >
                        <Plus className="size-3" /> Add
                      </button>
                      <button
                        onClick={() => setCategoryToDelete({ code: grp.code, name: grp.def.name, itemCount: grp.items.length })}
                        className="text-[10px] font-mono uppercase text-muted-foreground hover:text-destructive flex items-center gap-1 transition-colors px-1 py-0.5 rounded hover:bg-destructive/10"
                        title={`Delete ${grp.def.name} category`}
                      >
                        <Trash2 className="size-3" /> Delete
                      </button>
                    </div>
                  )}
                </div>
              </div>
              {(isOpen || true) && (
                <div className={`space-y-0 ${isOpen ? "" : "hidden print-open"}`}>
                  {/* Top Synchronized Scrollbar so user can scroll left/right directly from the top */}
                  <div
                    id={`top-scroll-${grp.code}`}
                    className="no-print overflow-x-auto custom-scrollbar border-b border-border/40 bg-muted/30 py-0.5 px-1"
                    onScroll={(e) => {
                      const target = e.currentTarget;
                      const bottom = document.getElementById(`table-scroll-${grp.code}`);
                      if (bottom && Math.abs(bottom.scrollLeft - target.scrollLeft) > 1) {
                        bottom.scrollLeft = target.scrollLeft;
                      }
                    }}
                  >
                    <div style={{ width: trackingOn ? "1550px" : "1150px", height: "1px" }} />
                  </div>

                  <div
                    id={`table-scroll-${grp.code}`}
                    className="overflow-x-auto custom-scrollbar relative"
                    onScroll={(e) => {
                      const target = e.currentTarget;
                      const top = document.getElementById(`top-scroll-${grp.code}`);
                      if (top && Math.abs(top.scrollLeft - target.scrollLeft) > 1) {
                        top.scrollLeft = target.scrollLeft;
                      }
                    }}
                  >
                  <table className={`w-full text-left text-xs table-fixed ${trackingOn ? "min-w-[1550px]" : "min-w-[1150px]"}`}>
                    <colgroup>
                      <col className="w-8 no-print" style={{ width: "32px" }} />
                      <col className="w-8 no-print" style={{ width: "32px" }} />
                      {isVisible("cost_code") && <col className="w-28" style={{ width: "115px" }} />}
                      {isVisible("description") && <col className="w-72 sm:w-80 md:w-96" style={{ width: "320px", minWidth: "220px" }} />}
                      {isVisible("category") && <col className="w-28 sm:w-32" style={{ width: "120px" }} />}
                      {isVisible("subcategory") && <col className="w-32 sm:w-36" style={{ width: "135px" }} />}
                      {isVisible("vendor") && <col className="w-28 sm:w-32" style={{ width: "120px" }} />}
                      {isVisible("qty") && <col className="w-16" style={{ width: "68px" }} />}
                      {isVisible("unit") && <col className="w-16" style={{ width: "68px" }} />}
                      {isVisible("unit_cost") && <col className="w-24" style={{ width: "95px" }} />}
                      {isVisible("cost_total") && <col className="w-24" style={{ width: "95px" }} />}
                      {isVisible("markup") && <col className="w-20" style={{ width: "80px" }} />}
                      {isVisible("total") && <col className="w-24" style={{ width: "100px" }} />}
                      {isVisible("bills") && <col className="w-48 sm:w-56" style={{ width: "200px" }} />}
                      {isVisible("actual_cost") && <col className="w-24" style={{ width: "95px" }} />}
                      {isVisible("variance") && <col className="w-24" style={{ width: "95px" }} />}
                      {isVisible("actual_remaining") && <col className="w-24" style={{ width: "95px" }} />}
                      {isVisible("cost_to_complete") && <col className="w-24" style={{ width: "95px" }} />}
                      {isVisible("complete") && <col className="w-14" style={{ width: "55px" }} />}
                      {isVisible("projected_cost") && <col className="w-24" style={{ width: "95px" }} />}
                      {isVisible("projected_remaining") && <col className="w-24" style={{ width: "95px" }} />}
                      <col className="w-8 no-print" style={{ width: "32px" }} />
                    </colgroup>

                    <thead className="text-muted-foreground font-mono text-[10px] uppercase tracking-wider bg-muted/20 border-b border-border/60">
                      <tr>
                        <th className="sticky left-0 z-30 bg-card/95 backdrop-blur px-1 py-1.5 no-print text-center w-8" style={{ width: "32px", minWidth: "32px" }}>
                          <Checkbox
                            checked={
                              grp.items.length > 0 &&
                              grp.items.every((i) => selectedIds.has(i.id))
                            }
                            onCheckedChange={(checked) => {
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (checked) {
                                  grp.items.forEach((i) => next.add(i.id));
                                } else {
                                  grp.items.forEach((i) => next.delete(i.id));
                                }
                                return next;
                              });
                            }}
                            aria-label={`Select all in ${grp.def.name}`}
                          />
                        </th>
                        <th className="sticky left-8 z-30 bg-card/95 backdrop-blur px-1 py-1.5 no-print w-8" style={{ width: "32px", minWidth: "32px" }}></th>
                        {isVisible("cost_code") && (
                          <th className="px-1.5 py-1.5 font-medium text-left whitespace-nowrap" style={{ width: "115px", minWidth: "115px" }}>
                            Cost Code
                          </th>
                        )}
                        {isVisible("description") && (
                          <th className="sticky left-16 z-30 bg-card/95 backdrop-blur px-2 py-1.5 font-medium text-left whitespace-nowrap shadow-[2px_0_4px_-1px_rgba(0,0,0,0.1)] border-r border-border/40" style={{ width: "320px", minWidth: "220px" }}>
                            Description
                          </th>
                        )}
                        {isVisible("category") && <th className="px-1.5 py-1.5 font-medium text-left whitespace-nowrap" style={{ width: "120px", minWidth: "120px" }}>Category</th>}
                        {isVisible("subcategory") && <th className="px-1.5 py-1.5 font-medium text-left whitespace-nowrap" style={{ width: "135px", minWidth: "135px" }}>Subcategory</th>}
                        {isVisible("vendor") && <th className="px-1.5 py-1.5 font-medium text-left whitespace-nowrap" style={{ width: "120px", minWidth: "120px" }}>Vendor</th>}
                        {isVisible("qty") && <th className="px-2 py-1.5 font-medium text-right whitespace-nowrap" style={{ width: "68px", minWidth: "68px" }}>Qty</th>}
                        {isVisible("unit") && <th className="px-2 py-1.5 font-medium text-left whitespace-nowrap" style={{ width: "68px", minWidth: "68px" }}>Unit</th>}
                        {isVisible("unit_cost") && <th className="px-2 py-1.5 font-medium text-right whitespace-nowrap" style={{ width: "95px", minWidth: "95px" }}>Unit Cost</th>}
                        {isVisible("cost_total") && <th className="px-2 py-1.5 font-medium text-right whitespace-nowrap" style={{ width: "95px", minWidth: "95px" }}>Cost Total</th>}
                        {isVisible("markup") && <th className="px-2 py-1.5 font-medium text-right whitespace-nowrap" style={{ width: "80px", minWidth: "80px" }}>Markup %</th>}
                        {isVisible("total") && <th className="px-2 py-1.5 font-medium text-right whitespace-nowrap" style={{ width: "100px", minWidth: "100px" }}>Total</th>}
                        {isVisible("bills") && (
                          <th className="px-2 py-1.5 font-medium text-center whitespace-nowrap" style={{ width: "200px", minWidth: "200px" }}>
                            <span className="inline-flex items-center justify-center gap-1 font-mono text-[10px] uppercase tracking-wider whitespace-nowrap">
                              <Receipt className="size-3 text-primary shrink-0" /> Bills & Invoices
                            </span>
                          </th>
                        )}
                        {isVisible("committed") && <th className="px-2 py-1.5 font-medium text-right whitespace-nowrap" style={{ width: "95px", minWidth: "95px" }}>Committed</th>}
                        {isVisible("actual_cost") && <th className="px-2 py-1.5 font-medium text-right whitespace-nowrap" style={{ width: "95px", minWidth: "95px" }}>Actual Cost</th>}
                        {isVisible("variance") && <th className="px-2 py-1.5 font-medium text-right text-foreground whitespace-nowrap" style={{ width: "95px", minWidth: "95px" }}>Variance</th>}
                        {isVisible("actual_remaining") && <th className="px-2 py-1.5 font-medium text-right whitespace-nowrap" style={{ width: "95px", minWidth: "95px" }}>Actual Rem.</th>}
                        {isVisible("cost_to_complete") && <th className="px-2 py-1.5 font-medium text-right whitespace-nowrap" style={{ width: "95px", minWidth: "95px" }}>To Complete</th>}
                        {isVisible("complete") && <th className="px-1.5 py-1.5 font-medium text-center whitespace-nowrap" style={{ width: "55px", minWidth: "55px" }}>Done</th>}
                        {isVisible("projected_cost") && <th className="px-2 py-1.5 font-medium text-right whitespace-nowrap" style={{ width: "95px", minWidth: "95px" }}>Proj. Cost</th>}
                        {isVisible("projected_remaining") && <th className="px-2 py-1.5 font-medium text-right whitespace-nowrap" style={{ width: "95px", minWidth: "95px" }}>Proj. Rem.</th>}
                        <th className="px-1 py-1.5 no-print w-8" style={{ width: "32px", minWidth: "32px" }}></th>
                      </tr>
                    </thead>
                    <SortableContext items={itemIds} strategy={verticalListSortingStrategy}>
                      <DroppableTbody groupName={grp.code}>
                        {grp.items.map((it) => {
                          const itemBills = billsByItem[it.id] ?? [];

                          // Resolve effective vendor ID & name from line item, attached bills, or directory match
                          const directVendorId = (it as any).vendor_id || null;
                          const billVendorId = itemBills.find((b) => b.vendor_id)?.vendor_id || null;
                          const billVendorName = itemBills.map((b) => b.vendor_name).find(Boolean) || null;

                          const matchedDirVendorId = !directVendorId && billVendorName
                            ? companyVendors.find((v) => v.name.toLowerCase().trim() === billVendorName.toLowerCase().trim())?.id || null
                            : null;

                          const effectiveVendorId = directVendorId || billVendorId || matchedDirVendorId || null;

                          const directVendorName = (directVendorId && vendorNameMap[directVendorId]) || (it as any).vendor_name || null;
                          const billResolvedName = itemBills
                            .map((b) => b.vendor_name || (b.vendor_id ? vendorNameMap[b.vendor_id] : null))
                            .find(Boolean) || null;

                          const effectiveVendorName =
                            directVendorName ||
                            (effectiveVendorId ? vendorNameMap[effectiveVendorId] : null) ||
                            billResolvedName ||
                            null;

                          return (
                          <SortableRow key={it.id} id={it.id}>
                            {(handle) => (
                              <>
                                <td className="sticky left-0 z-20 bg-card px-1 py-1.5 align-middle no-print text-center">
                                  <Checkbox
                                    checked={selectedIds.has(it.id)}
                                    onCheckedChange={(checked) => {
                                      setSelectedIds((prev) => {
                                        const next = new Set(prev);
                                        if (checked) next.add(it.id);
                                        else next.delete(it.id);
                                        return next;
                                      });
                                    }}
                                    aria-label={`Select ${it.description}`}
                                  />
                                </td>
                                <td className="sticky left-8 z-20 bg-card px-1 py-1.5 align-middle no-print">
                                  <button
                                    {...handle.attributes}
                                    {...handle.listeners}
                                    className="cursor-grab active:cursor-grabbing text-muted-foreground/50 hover:text-foreground touch-none"
                                    aria-label="Drag to reorder"
                                  >
                                    <GripVertical className="size-3.5" />
                                  </button>
                                </td>
                                {isVisible("cost_code") && (
                                  <td className="px-1.5 py-1.5 align-middle">
                                    <CostCodeDropdown
                                      currentCode={
                                        (() => {
                                          const match = it.description.match(/^\[([A-Z0-9-]+)\]/);
                                          return match ? match[1] : "";
                                        })()
                                      }
                                      currentSpine={resolveItemSpineCategory(it)}
                                      currentSub={(it.line_type as string) || ""}
                                      disabled={isBudgetOrLocked}
                                      onSelect={(newCode, newSub) => {
                                        let newDesc = it.description;
                                        if (/^\[[A-Z0-9-]+\]\s*/.test(newDesc)) {
                                          newDesc = newDesc.replace(/^\[[A-Z0-9-]+\]\s*/, `[${newCode}] `);
                                        } else {
                                          newDesc = `[${newCode}] ${newDesc}`;
                                        }
                                        updateItem(it.id, {
                                          line_type: newSub,
                                          description: newDesc,
                                        });
                                        toast.success(`Cost code set to ${newCode}`);
                                      }}
                                    />
                                  </td>
                                )}
                                {isVisible("description") && (
                                  <td className="sticky left-16 z-20 bg-card px-2 py-1.5 align-middle shadow-[2px_0_4px_-1px_rgba(0,0,0,0.1)] border-r border-border/40">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <BenchmarkDot flag={(it as any).benchmark_flag} basis={(it as any).benchmark_basis} />
                                      <div className="flex-1 min-w-0 flex items-center gap-1.5">
                                        {isBudgetOrLocked ? (
                                          <span className="w-full text-foreground font-semibold text-xs px-1 py-0.5 rounded truncate select-all block" title={it.description}>
                                            {it.description}
                                          </span>
                                        ) : (
                                          <ActivityDescriptionAutocomplete
                                            key={it.id}
                                            initialValue={it.description}
                                            suggestions={costCodeSuggestions}
                                            onApply={({ description, category, subcategory }) => {
                                              const catDef = SPINE_CATEGORIES[category] || SPINE_CATEGORIES.CON;
                                              updateItem(it.id, {
                                                description,
                                                category_name: `${catDef.code} · ${catDef.name}`,
                                                line_type: subcategory,
                                              });
                                            }}
                                          />
                                        )}
                                        {itemBills.length > 0 ? (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              e.preventDefault();
                                              void openBillDocument({ ...itemBills[0], dealId: (estimate as any)?.deal_id });
                                            }}
                                            title={`Open source bill: ${itemBills[0].document_name || "Invoice"} — ${money(Number(itemBills[0].amount || 0))} (Click to view)`}
                                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/35 hover:bg-emerald-500/25 transition cursor-pointer shrink-0 shadow-2xs group"
                                          >
                                            <FileText className="size-3 text-emerald-500 shrink-0" />
                                            <span className="max-w-[85px] truncate text-left">{itemBills[0].document_name || "Source Bill"}</span>
                                            <ExternalLink className="size-2.5 opacity-60 group-hover:opacity-100 shrink-0" />
                                          </button>
                                        ) : (it as any).details ? (
                                          <SourceDocIcon details={(it as any).details} dealId={(estimate as any).deal_id} />
                                        ) : null}
                                      </div>
                                    </div>
                                  </td>
                                )}
                                {isVisible("category") && (
                                  <td className="px-1 py-1.5 align-middle">
                                    <CategoryDropdown
                                      currentSpine={resolveItemSpineCategory(it)}
                                      disabled={isBudgetOrLocked}
                                      onSelect={(newSpine) => {
                                        const def = SPINE_CATEGORIES[newSpine];
                                        const firstSub = def?.subcategories[0]?.name || "General";
                                        const newCostCode = def?.subcategories[0]?.defaultCostCode || `${newSpine}-100`;

                                        let newDesc = it.description;
                                        if (/^\[[A-Z0-9-]+\]\s*/.test(newDesc)) {
                                          newDesc = newDesc.replace(/^\[[A-Z0-9-]+\]\s*/, `[${newCostCode}] `);
                                        }

                                        updateItem(it.id, {
                                          category_name: `${def.code} · ${def.name}`,
                                          line_type: firstSub,
                                          description: newDesc,
                                        });
                                        toast.success(`Moved to ${def.code} · ${def.name}`);
                                      }}
                                    />
                                  </td>
                                )}
                                {isVisible("subcategory") && (
                                  <td className="px-1 py-1.5 align-middle">
                                    <SubcategoryDropdown
                                      currentSpine={resolveItemSpineCategory(it)}
                                      currentSub={(it.line_type as string) || ""}
                                      disabled={isBudgetOrLocked}
                                      onSelect={(newSub) => {
                                        const spine = resolveItemSpineCategory(it);
                                        const newCostCode = findCostCodeForSubcategory(spine, newSub);
                                        let newDesc = it.description;
                                        if (/^\[[A-Z0-9-]+\]\s*/.test(newDesc)) {
                                          newDesc = newDesc.replace(/^\[[A-Z0-9-]+\]\s*/, `[${newCostCode}] `);
                                        }
                                        updateItem(it.id, {
                                          line_type: newSub,
                                          description: newDesc,
                                        });
                                      }}
                                    />
                                  </td>
                                )}
                                {isVisible("vendor") && (
                                  <td className="px-1.5 py-1.5 align-middle">
                                    {isBudgetOrLocked ? (
<span
                                        className="text-xs font-mono text-muted-foreground truncate block px-1"
                                        title={getItemVendorName(it)}
                                      >
                                        {getItemVendorName(it)}
                                      </span>
                                    ) : (
                                      <VendorPicker
                                        value={getItemVendorId(it)}
                                        fallbackName={getItemVendorName(it)}
                                        onChange={(vendorId) => updateItem(it.id, { vendor_id: vendorId } as any)}
                                      />
                                    )}
                                    <RequestBids source={{ estimateId, itemId: it.id }} />
                                  </td>
                                )}
                                {isVisible("qty") && (
                                  <td className="px-1.5 py-1.5 align-middle text-right tabular-nums font-mono"><Cell value={String(it.quantity)} type="number" disabled={isBudgetOrLocked} onBlur={(v) => updateItem(it.id, { quantity: Number(v) })} /></td>
                                )}
                                {isVisible("unit") && (
                                  <td className="px-1.5 py-1.5 align-middle">
                                    <UnitPicker
                                      value={it.unit ?? ""}
                                      disabled={isBudgetOrLocked}
                                      onChange={(v) => updateItem(it.id, { unit: v })}
                                    />
                                  </td>
                                )}
                                {isVisible("unit_cost") && (
                                  <td className="px-1.5 py-1.5 align-middle text-right tabular-nums font-mono"><Cell value={String(it.unit_cost)} type="number" disabled={isBudgetOrLocked} onBlur={(v) => updateItem(it.id, { unit_cost: Number(v) })} /></td>
                                )}
                                {isVisible("cost_total") && (
                                  <td className="px-1.5 py-1.5 align-middle text-right font-mono tabular-nums text-muted-foreground whitespace-nowrap">{formatUSD(lineCost(it), { decimals: 2 })}</td>
                                )}
                                {isVisible("markup") && (
                                  <td className="px-1.5 py-1.5 align-middle text-right tabular-nums font-mono whitespace-nowrap"><Cell value={String((it as any).markup_pct ?? 0)} type="number" disabled={isBudgetOrLocked} onBlur={(v) => updateItem(it.id, { markup_pct: Number(v) })} /></td>
                                )}
                                {isVisible("total") && (
                                  <td className="px-1.5 py-1.5 align-middle text-right font-mono tabular-nums whitespace-nowrap">
                                    {(() => {
                                      const base = lineTotal(it);
                                      const coImpact = lineCOImpactMap[it.id] || 0;
                                      if (coImpact === 0) {
                                        return (
                                          <span className="font-semibold text-accent-yellow">
                                            {formatUSD(base, { decimals: 2 })}
                                          </span>
                                        );
                                      }
                                      const current = base + coImpact;
                                      return (
                                        <div className="flex flex-col items-end leading-tight">
                                          <span className="font-bold text-foreground text-xs">
                                            {formatUSD(current, { decimals: 2 })}
                                          </span>
                                          <div className="flex items-center gap-1 text-[10px]">
                                            <span className="text-muted-foreground line-through opacity-70">
                                              Orig: {formatUSD(base, { decimals: 0 })}
                                            </span>
                                            <span className={coImpact > 0 ? "text-destructive font-semibold" : "text-emerald-600 font-semibold"}>
                                              {coImpact > 0 ? "+" : ""}{formatUSD(coImpact, { decimals: 0 })}
                                            </span>
                                          </div>
                                        </div>
                                      );
                                    })()}
                                  </td>
                                )}
                                {isVisible("bills") && (
                                  <td className="px-2 py-1.5 align-middle text-center">
                                    {(() => {
                                      const itemBills = billsByItem[it.id] ?? [];
                                      if (itemBills.length > 0) {
                                        return (
                                          <div className="flex flex-col items-center justify-center gap-1 w-full max-w-full">
                                            <div className="flex items-center justify-center gap-1 flex-wrap w-full max-w-full">
                                              {itemBills.slice(0, 2).map((b) => {
                                                  const st = (b.status || "unpaid").toLowerCase();
                                                  const isPartial = st === "partial";
                                                  const isVoid = st === "void";
                                                  const isPaid = st === "paid";
                                                  const isCommitted = st === "committed" || st === "po" || st === "subcontract";
                                                  const pillClass = isVoid
                                                    ? "bg-muted/70 border-border/80 text-muted-foreground/75 line-through opacity-70"
                                                    : isCommitted
                                                    ? "bg-purple-500/15 border-purple-500/35 text-purple-600 dark:text-purple-400 hover:bg-purple-500/25"
                                                    : isPartial
                                                    ? "bg-sky-500/15 border-sky-500/35 text-sky-600 dark:text-sky-400 hover:bg-sky-500/25"
                                                    : isPaid
                                                    ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25"
                                                    : "bg-amber-500/15 border-amber-500/35 text-amber-600 dark:text-amber-400 hover:bg-amber-500/25";

                                                  return (
                                                    <button
                                                      key={b.id}
                                                      type="button"
                                                      onClick={(e) => {
                                                        e.stopPropagation();
                                                        void openBillDocument({ ...b, dealId: (estimate as any)?.deal_id });
                                                      }}
                                                      title={`Open source bill: ${b.document_name || b.reference || "Invoice"} — ${money(Number(b.amount || 0))} [${st.toUpperCase()}]${isPartial ? ` (Paid: ${money(Number(b.paid_amount || 0))})` : ""}`}
                                                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold transition cursor-pointer max-w-full group shadow-2xs ${pillClass}`}
                                                    >
                                                      <FileText className="size-3 shrink-0" />
                                                      <span className="max-w-[70px] sm:max-w-[85px] truncate text-left">
                                                        {getBillPayeeName(b) || "Invoice"}
                                                      </span>
                                                      {Number(b.amount || 0) > 0 && (
                                                        <span className="tabular-nums font-bold shrink-0">
                                                          {isPartial
                                                            ? `${money(Number(b.paid_amount || 0))}/${money(Number(b.amount))}`
                                                            : money(Number(b.amount))}
                                                        </span>
                                                      )}
                                                      <ExternalLink className="size-2.5 opacity-60 group-hover:opacity-100 shrink-0" />
                                                    </button>
                                                  );
                                                })}
                                              {itemBills.length > 2 && (
                                                <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                                                  +{itemBills.length - 2}
                                                </span>
                                              )}
                                            </div>
                                            <div className="flex items-center justify-center gap-1.5">
                                              <EstimateBillsDialog
                                                estimateId={estimateId}
                                                itemId={it.id}
                                                itemDescription={it.description}
                                                estimated={lineCost(it)}
                                                bills={itemBills}
                                                dealId={(estimate as any)?.deal_id ?? null}
                                                categoryName={(it as any)?.category_name ?? null}
                                                trigger={
                                                  <button
                                                    type="button"
                                                    title="View all bills & actuals for this line"
                                                    className="inline-flex items-center justify-center size-5 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition cursor-pointer"
                                                  >
                                                    <Receipt className="size-3" />
                                                  </button>
                                                }
                                              />
                                              <EstimateUploadBillDialog
                                                estimateId={estimateId}
                                                dealId={(estimate as any)?.deal_id ?? null}
                                                items={items as any}
                                                preselectedItemId={it.id}
                                                trigger={
                                                  <button
                                                    type="button"
                                                    title="Upload another bill to this line"
                                                    className="inline-flex items-center justify-center size-5 rounded border border-dashed border-border hover:border-primary/40 text-muted-foreground hover:text-primary transition cursor-pointer"
                                                  >
                                                    <Plus className="size-3" />
                                                  </button>
                                                }
                                              />
                                            </div>
                                          </div>
                                        );
                                      }

                                      return (
                                        <div className="flex items-center justify-center w-full">
                                          <EstimateUploadBillDialog
                                            estimateId={estimateId}
                                            dealId={(estimate as any)?.deal_id ?? null}
                                            items={items as any}
                                            preselectedItemId={it.id}
                                            trigger={
                                              <button
                                                type="button"
                                                title="Attach bill to this line"
                                                className="inline-flex items-center gap-1 rounded border border-dashed border-border/70 bg-card/60 px-2 py-0.5 font-mono text-[10px] text-muted-foreground hover:text-accent-yellow hover:border-accent-yellow/50 hover:bg-accent-yellow/5 transition cursor-pointer whitespace-nowrap"
                                              >
                                                <Paperclip className="size-3 text-primary shrink-0" />
                                                <span>Attach Bill</span>
                                              </button>
                                            }
                                          />
                                        </div>
                                      );
                                    })()}
                                  </td>
                                )}
                                {isVisible("committed") && (
                                  <td className="px-1.5 py-1.5 align-middle text-right tabular-nums font-mono whitespace-nowrap">
                                    {costing(it).committed > 0 ? (
                                      <span
                                        className="block px-1 py-0.5 text-purple-600 dark:text-purple-400 font-semibold whitespace-nowrap"
                                        title={`Committed via PO/Subcontract (${costing(it).committedCount} record${costing(it).committedCount === 1 ? "" : "s"}). Rolls into Cost to Complete.`}
                                      >
                                        {money(costing(it).committed)}
                                      </span>
                                    ) : (
                                      <span className="block px-1 py-0.5 text-muted-foreground/50 whitespace-nowrap">
                                        $0.00
                                      </span>
                                    )}
                                  </td>
                                )}
                                {isVisible("actual_cost") && (
                                  <td className="px-1.5 py-1.5 align-middle text-right tabular-nums font-mono whitespace-nowrap">
                                    {costing(it).actualFromBills || costing(it).actualFromCompletion ? (
                                      <div
                                        className="inline-block text-right"
                                        title={
                                          costing(it).actualFromBills
                                            ? `Total Incurred: ${money(costing(it).actual)} | Paid: ${money(costing(it).paidTotal)} | Pending: ${money(costing(it).unpaidTotal)}`
                                            : "Assumed from the estimate because this line is marked complete"
                                        }
                                      >
                                        <span className="block px-1 py-0.5 text-accent-yellow whitespace-nowrap font-bold">
                                          {money(costing(it).actual)}
                                        </span>
                                        {costing(it).actualFromBills && costing(it).paidTotal > 0 && costing(it).unpaidTotal > 0 && (
                                          <span className="block text-[9.5px] font-mono text-emerald-500/90 dark:text-emerald-400/90 leading-tight pr-1">
                                            paid {money(costing(it).paidTotal)}
                                          </span>
                                        )}
                                      </div>
                                    ) : (
                                      <Cell
                                        value={String((it as any).actual_cost ?? 0)}
                                        type="number"
                                        onBlur={(v) => updateItem(it.id, { actual_cost: Number(v) })}
                                      />
                                    )}
                                  </td>
                                )}
                                {isVisible("variance") && (
                                  <td
                                    className={`px-1.5 py-1.5 align-middle text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                                      costing(it).variance < 0 ? "text-destructive" : costing(it).variance > 0 ? "text-emerald-500" : "text-muted-foreground"
                                    }`}
                                    title={
                                      costing(it).variance < 0
                                        ? `${money(Math.abs(costing(it).variance))} over budget`
                                        : costing(it).variance > 0
                                          ? `${money(costing(it).variance)} under budget`
                                          : "On budget"
                                    }
                                  >
                                    {costing(it).variance === 0
                                      ? "$0.00"
                                      : `${costing(it).variance > 0 ? "+" : ""}${money(costing(it).variance)}`}
                                  </td>
                                )}

                                {isVisible("actual_remaining") && (
                                  <td className={`px-1.5 py-1.5 align-middle text-right font-mono tabular-nums whitespace-nowrap ${costing(it).actualRemaining < 0 ? "text-destructive" : "text-muted-foreground"}`}>
                                    {money(costing(it).actualRemaining)}
                                  </td>
                                )}
                                {isVisible("cost_to_complete") && (
                                  <td className="px-1.5 py-1.5 align-middle text-right tabular-nums font-mono whitespace-nowrap">
                                    {costing(it).isComplete ? (
                                      <span className="block px-1 py-0.5 text-muted-foreground whitespace-nowrap">{money(0)}</span>
                                    ) : (
                                      <Cell
                                        value={
                                          (it as any).cost_to_complete === null || (it as any).cost_to_complete === undefined
                                            ? ""
                                            : String((it as any).cost_to_complete)
                                        }
                                        type="number"
                                        placeholder={money(costing(it).costToComplete)}
                                        onBlur={(v) =>
                                          updateItem(it.id, { cost_to_complete: v.trim() === "" ? null : Number(v) })
                                        }
                                      />
                                    )}
                                  </td>
                                )}
                                {isVisible("complete") && (
                                  <td className="px-1.5 py-1.5 align-middle text-center">
                                    <Checkbox
                                      checked={!!(it as any).is_complete}
                                      onCheckedChange={(v) => updateItem(it.id, { is_complete: !!v })}
                                      aria-label="Mark line complete"
                                    />
                                  </td>
                                )}
                                {isVisible("projected_cost") && (
                                  <td className="px-1.5 py-1.5 align-middle text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                                    {money(costing(it).projectedCost)}
                                  </td>
                                )}
                                {isVisible("projected_remaining") && (
                                  <td className={`px-1.5 py-1.5 align-middle text-right font-mono tabular-nums whitespace-nowrap ${costing(it).projectedRemaining < 0 ? "text-destructive" : "text-emerald-600"}`}>
                                    {money(costing(it).projectedRemaining)}
                                  </td>
                                )}
                                {!isBudgetOrLocked && (
                                  <td className="px-1 py-1.5 align-middle text-center no-print">
                                    <button onClick={() => deleteItem(it.id)} className="text-muted-foreground/50 hover:text-destructive p-1 rounded" title="Delete line">
                                      <Trash2 className="size-3.5" />
                                    </button>
                                  </td>
                                )}
                              </>
                            )}
                          </SortableRow>
                          );
                        })}
                        {grp.items.length === 0 && (
                          <tr>
                            <td colSpan={24} className="px-6 py-6 text-center text-muted-foreground font-mono text-xs">
                              <div className="flex flex-col items-center justify-center gap-2 py-2">
                                <span>No line items in {grp.def.name} yet.</span>
                                {!isBudgetOrLocked ? (
                                  <button
                                    type="button"
                                    onClick={() => addItem(grp.code)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-semibold rounded-md bg-primary/10 text-primary border border-primary/20 hover:bg-primary/20 transition cursor-pointer"
                                  >
                                    <Plus className="size-3.5" /> Add item to {grp.code}
                                  </button>
                                ) : (
                                  <span className="text-xs font-mono text-muted-foreground">
                                    Baseline locked. Use Change Orders below to add scope.
                                  </span>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </DroppableTbody>
                    </SortableContext>
                  </table>
                  </div>
                </div>
              )}
            </div>
          );
        })
      )}
      </DndContext>

        {!isBudgetOrLocked && (
          <div className="no-print flex items-center justify-between p-4 rounded-xl border border-dashed border-border bg-card/40">
            <div className="text-xs text-muted-foreground">
              Need to add another cost code category or restore a deleted one?
            </div>
            <ManageCategoriesDialog
              deletedCategories={deletedCategories}
              onRestoreCategory={handleRestoreCategory}
              onAddNewCategory={(code) => handleRestoreCategory(code)}
              trigger={
                <Button size="sm" variant="outline" className="gap-1.5 text-xs font-semibold">
                  <Plus className="size-3.5" /> Add / Restore Cost Code Category
                </Button>
              }
            />
          </div>
        )}

        {/* Delete Category Confirmation Dialog */}
        <Dialog open={!!categoryToDelete} onOpenChange={(open) => !open && setCategoryToDelete(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-destructive font-display text-base">
                <AlertTriangle className="size-4" /> Delete {categoryToDelete?.name} ({categoryToDelete?.code})?
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground pt-1.5 space-y-2">
                <p>
                  Are you sure you want to delete the <b>{categoryToDelete?.name}</b> category?
                </p>
                {categoryToDelete && categoryToDelete.itemCount > 0 ? (
                  <p className="text-amber-600 dark:text-amber-400 font-medium">
                    Warning: This will also permanently remove all <b>{categoryToDelete.itemCount} line item{categoryToDelete.itemCount === 1 ? "" : "s"}</b> currently in this category.
                  </p>
                ) : (
                  <p>This category currently contains no line items.</p>
                )}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button variant="outline" size="sm" onClick={() => setCategoryToDelete(null)} disabled={deletingCategory}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                size="sm"
                disabled={deletingCategory}
                onClick={() => categoryToDelete && handleDeleteCategory(categoryToDelete.code)}
              >
                {deletingCategory ? "Deleting..." : `Delete ${categoryToDelete?.code} Category`}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>


        <div className="print-card ml-auto w-full sm:max-w-md bg-card border border-border rounded-xl p-5 sm:p-6 space-y-2.5 text-sm shadow-sm">
          <Row label="Base Subtotal" value={subtotal} />
          <Row label="Markup" value={markedUpSubtotal - subtotal} muted />
          {approvedCOTotal !== 0 && (
            <Row
              label="Approved Change Orders"
              value={approvedCOTotal}
              bold
            />
          )}
          <Row label={`Tax (${estimate.tax_pct}%)`} value={tax} muted />
          <Row label={`Margin (${estimate.margin_pct}%)`} value={margin} muted />
          <div className="h-px bg-border my-3" />
          <Row label="Estimate Grand Total" value={total} bold />
        </div>

        <div className="no-print" id="estimate-schedule-trigger">
          <ScheduleTrigger estimateId={estimateId} />
        </div>

        {/* S2 Change Orders Section */}
        <div className="no-print">
          <ChangeOrdersSection
            estimateId={estimateId}
            lineItems={localItems}
            taxesAndMargins={{ taxPct: estimate?.tax_pct, marginPct: estimate?.margin_pct }}
          />
        </div>

        <div className="no-print">
          <EstimateExtras estimateId={estimateId} estimate={estimate as never} />
        </div>
      </div>

      <ScheduleBuilderChat
        open={builderOpen}
        onOpenChange={setBuilderOpen}
        preselectedEstimateId={estimateId}
      />

      {selectedIds.size > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 no-print animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div className="bg-card/95 backdrop-blur-md border border-primary/40 shadow-2xl rounded-2xl px-4 py-2.5 flex items-center gap-3 text-xs">
            <div className="flex items-center gap-2 pr-2 border-r border-border">
              <span className="size-2 rounded-full bg-accent-yellow animate-pulse" />
              <span className="font-mono font-semibold text-foreground">
                {selectedIds.size} {selectedIds.size === 1 ? "line" : "lines"} selected
              </span>
            </div>
            {!isBudgetOrLocked && (
              <div className="flex items-center gap-1.5">
                <VendorPicker
                  value={batchVendorId}
                  placeholder="Choose vendor"
                  onChange={setBatchVendorId}
                  className="w-44"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!batchVendorId || batchVendorPending}
                  onClick={() => void applyBatchVendor()}
                  className="h-7 px-2.5 text-xs font-semibold gap-1 cursor-pointer"
                  title={`Assign the selected vendor to ${selectedIds.size} selected lines`}
                >
                  {batchVendorPending ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                  Assign to Selected
                </Button>
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-muted-foreground text-[11px]">Margin:</span>
              <div className="relative w-16">
                <NumericInput
                  value={batchMarginInput}
                  onCommit={(v) => setBatchMarginInput(v)}
                  className="w-full text-xs font-mono px-2 py-1 rounded bg-muted/60 border border-border focus:outline-none focus:border-primary pr-5 tabular-nums text-foreground"
                />
                <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] font-mono text-muted-foreground">%</span>
              </div>
              <Button
                size="sm"
                disabled={batchMarginPending}
                onClick={() => applyBatchMargin(Array.from(selectedIds))}
                className="h-7 px-3 text-xs font-semibold gap-1 cursor-pointer"
              >
                {batchMarginPending ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                Apply Margin
              </Button>
            </div>
            <div className="flex items-center gap-1.5 pl-2 border-l border-border">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  if (selectedIds.size === localItems.length) {
                    setSelectedIds(new Set());
                  } else {
                    setSelectedIds(new Set(localItems.map((i) => i.id)));
                  }
                }}
                className="h-7 px-2 text-[11px] font-mono text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {selectedIds.size === localItems.length ? "Deselect All" : "Select All"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setSelectedIds(new Set())}
                className="h-7 px-2 text-[11px] font-mono text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Clear
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Datalist for autocomplete on activity / description input */}
      <datalist id="estimate-activity-suggestions">
        {costCodeSuggestions.map((s) => (
          <option key={`${s.category}-${s.code}-${s.name}`} value={s.display}>
            {s.name} ({s.category})
          </option>
        ))}
      </datalist>

      <ProjectBillsLedgerDialog
        open={billsLedgerOpen}
        onOpenChange={setBillsLedgerOpen}
        estimateId={estimateId}
        dealId={(estimate as any)?.deal_id ?? null}
        projectId={(estimate as any)?.project_id ?? null}
        projectName={estimate?.name || "Construction Estimate"}
        items={localItems as any}
        isBudgetOrLocked={isBudgetOrLocked}
      />
    </>
  );
}

type SortableRowHandle = {
  attributes: React.HTMLAttributes<HTMLElement>;
  listeners: Record<string, (e: any) => void> | undefined;
};

function SortableRow({ id, children }: { id: string; children: (handle: SortableRowHandle) => React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const [highlighted, setHighlighted] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const targetHash = `#item-${id}`;
      if (window.location.hash === targetHash) {
        setHighlighted(true);
        setTimeout(() => {
          const el = document.getElementById(`item-${id}`);
          if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        }, 150);
        const timer = setTimeout(() => setHighlighted(false), 3500);
        return () => clearTimeout(timer);
      }
    }
  }, [id]);

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
    position: "relative",
    zIndex: isDragging ? 10 : undefined,
  };
  return (
    <tr
      id={`item-${id}`}
      ref={setNodeRef}
      style={style}
      className={`align-top border-b border-border last:border-0 bg-card transition-colors duration-700 ${
        highlighted ? "ring-2 ring-primary bg-primary/10 shadow-md" : ""
      }`}
    >
      {children({ attributes: attributes as never, listeners: listeners as never })}
    </tr>
  );
}

function DroppableTbody({ groupName, children }: { groupName: string; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `group:${groupName}` });
  return (
    <tbody ref={setNodeRef} className={isOver ? "bg-accent-yellow/5" : undefined}>
      {children}
    </tbody>
  );
}

function BenchmarkDot({ flag, basis }: { flag?: "high" | "in_range" | "low" | null; basis?: string | null }) {
  if (!flag) return <span className="size-2.5 mt-2 rounded-full bg-border shrink-0" title="No benchmark" />;
  const color = flag === "high" ? "bg-amber-400" : flag === "low" ? "bg-blue-400" : "bg-emerald-500";
  const label = flag === "high" ? "Above benchmark" : flag === "low" ? "Below benchmark" : "In range";
  return <span className={`size-2.5 mt-2 rounded-full shrink-0 ${color}`} title={`${label}${basis ? ` — ${basis}` : ""}`} />;
}


function SourceDocIcon({ details, dealId }: { details: string; dealId?: string | null }) {
  const [loading, setLoading] = useState(false);
  const rawName = details.replace(/^Source:\s*/i, "").trim();
  if (!rawName) return null;

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();

    // 1. Direct Web URLs
    if (rawName.startsWith("http://") || rawName.startsWith("https://")) {
      window.open(rawName, "_blank", "noopener,noreferrer");
      return;
    }

    // 2. Bundled Sample Documents
    const sampleFiles = [
      "ALTA_Settlement_Statement_Sample.jpg",
      "Apex_Lumber_Invoice_Sample.jpg",
      "Builders_Risk_Insurance_Binder_Sample.jpg",
      "Tri_Valley_Multi_Trade_Invoice_Low_Confidence_Sample.jpg",
    ];

    const cleanBaseName = rawName.split("/").pop() || rawName;
    if (
      rawName.startsWith("/sample-documents/") ||
      sampleFiles.some((s) => s.toLowerCase() === cleanBaseName.toLowerCase())
    ) {
      window.open(`/sample-documents/${cleanBaseName}`, "_blank", "noopener,noreferrer");
      return;
    }

    setLoading(true);
    try {
      let storagePath: string | null = null;

      // 3. Query Deal Document Vault for exact storage path
      if (dealId) {
        const { data } = await supabase
          .from("deal_documents")
          .select("storage_path, name")
          .eq("deal_id", dealId)
          .or(`name.ilike.%${cleanBaseName}%,storage_path.ilike.%${cleanBaseName}%`)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (data?.storage_path) {
          storagePath = data.storage_path;
        }
      }

      if (!storagePath) {
        const { data } = await supabase
          .from("deal_documents")
          .select("storage_path, name")
          .or(`name.ilike.%${cleanBaseName}%,storage_path.ilike.%${cleanBaseName}%`)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (data?.storage_path) {
          storagePath = data.storage_path;
        }
      }

      // If rawName itself was stored as a path
      if (!storagePath && rawName.includes("/")) {
        storagePath = rawName;
      }

      // 4. Generate signed URL from Supabase Storage
      if (storagePath) {
        const { data, error } = await supabase.storage
          .from("deal-files")
          .createSignedUrl(storagePath, 60 * 60);

        if (!error && data?.signedUrl) {
          window.open(data.signedUrl, "_blank", "noopener,noreferrer");
          return;
        }
      }

      // Fallback: check public sample route
      window.open(`/sample-documents/${cleanBaseName}`, "_blank", "noopener,noreferrer");
    } catch (err: any) {
      toast.error(err?.message || "Could not open document");
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={loading}
      className="inline-flex items-center justify-center size-5 rounded text-primary hover:text-primary hover:bg-primary/10 transition shrink-0 group/doc"
      title={`Open Source: ${rawName}`}
      aria-label={`Open Source Document: ${rawName}`}
    >
      {loading ? (
        <Loader2 className="size-3 animate-spin text-primary" />
      ) : (
        <FileText className="size-3.5 group-hover/doc:scale-110 transition-transform" />
      )}
    </button>
  );
}

function fmtDate(s: string | null | undefined) {
  return formatDateTimeUS(s);
}

function Row({ label, value, bold, muted }: { label: string; value: number; bold?: boolean; muted?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 ${bold ? "pt-1" : ""}`}>
      <span className={`${bold ? "font-display font-bold uppercase tracking-widest text-sm" : muted ? "text-muted-foreground text-[13px]" : "text-foreground text-[13px]"}`}>{label}</span>
      <span className={`font-mono tabular-nums ${bold ? "font-display font-extrabold text-accent-yellow text-2xl" : muted ? "text-muted-foreground" : "text-foreground"}`}>
        {formatUSD(value, { decimals: 2 })}
      </span>
    </div>
  );
}

function Field({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const [v, setV] = useState(value);
  useEffect(() => { setV(value); }, [value]);
  return (
    <div className="print-card bg-card border border-border rounded-xl p-4 shadow-sm">
      <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">{label}</p>
      {disabled ? (
        <div className="text-2xl font-display font-bold tabular-nums text-foreground">{value || "0"}%</div>
      ) : (
        <NumericInput
          value={v}
          onCommit={(plain) => { setV(plain); onChange(plain); }}
          className="print-input w-full bg-transparent text-2xl font-display font-bold tabular-nums focus:outline-none"
        />
      )}
    </div>
  );
}

function Cell({
  value,
  type = "text",
  onBlur,
  multiline,
  placeholder,
  disabled,
}: {
  value: string;
  type?: string;
  onBlur: (v: string) => void;
  multiline?: boolean;
  placeholder?: string;
  disabled?: boolean;
}) {
  if (disabled) {
    return (
      <span className={`w-full min-w-0 inline-block px-1.5 py-0.5 text-xs text-foreground ${type === "number" ? "text-right tabular-nums font-mono" : ""}`}>
        {value || "—"}
      </span>
    );
  }
  const baseCls = "w-full min-w-0 bg-transparent text-foreground placeholder:text-muted-foreground focus:outline-none focus:bg-white/5 hover:bg-white/[0.03] px-1.5 py-0.5 text-xs rounded cursor-text print-input";
  const numericCls = type === "number" ? " text-right tabular-nums font-mono" : "";
  if (multiline) {
    return (
      <textarea
        key={value}
        defaultValue={value}
        rows={1}
        onBlur={(e) => { if (e.currentTarget.value !== value) onBlur(e.currentTarget.value); }}
        className={baseCls + " resize-y leading-snug"}
      />
    );
  }
  if (type === "number") {
    return (
      <NumericInput
        key={value}
        value={value}
        placeholder={placeholder}
        onCommit={(plain) => { if (plain !== value) onBlur(plain); }}
        className={baseCls + numericCls}
      />
    );
  }
  return (
    <input
      key={value}
      type={type}
      defaultValue={value}
      placeholder={placeholder}
      onBlur={(e) => { if (e.currentTarget.value !== value) onBlur(e.currentTarget.value); }}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      className={baseCls + numericCls}
    />
  );
}

const COMMON_UNITS = [
  { value: "sf", label: "SF", name: "Square Feet" },
  { value: "ea", label: "EA", name: "Each" },
  { value: "lf", label: "LF", name: "Linear Feet" },
  { value: "ln", label: "LN", name: "Linear" },
  { value: "ls", label: "LS", name: "Lump Sum" },
  { value: "cy", label: "CY", name: "Cubic Yards" },
  { value: "sy", label: "SY", name: "Square Yards" },
  { value: "sq", label: "SQ", name: "Squares (100 sf)" },
  { value: "hr", label: "HR", name: "Hours" },
  { value: "tn", label: "TN", name: "Tons" },
  { value: "lbs", label: "LBS", name: "Pounds" },
  { value: "day", label: "DAY", name: "Days" },
  { value: "wk", label: "WK", name: "Weeks" },
  { value: "mo", label: "MO", name: "Months" },
];

function UnitPicker({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (val: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(value || "");

  useEffect(() => {
    setCustom(value || "");
  }, [value]);

  const handleSelect = (unitVal: string) => {
    onChange(unitVal);
    setOpen(false);
  };

  const displayVal = value ? value.toUpperCase() : "—";

  if (disabled) {
    return (
      <span className="w-full text-left font-mono font-semibold text-xs px-1.5 py-0.5 truncate block text-foreground">
        {displayVal}
      </span>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="w-full text-left font-mono font-semibold text-xs px-1.5 py-0.5 rounded hover:bg-white/5 focus:bg-white/5 transition flex items-center justify-between group cursor-pointer text-foreground/80 hover:text-foreground truncate"
          title="Click to change unit (SF, EA, LF, LN, LS, etc.)"
        >
          <span className="truncate">{displayVal}</span>
          <ChevronsUpDown className="size-2.5 opacity-40 group-hover:opacity-100 shrink-0 ml-0.5 no-print" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-2 space-y-2 bg-popover border border-border shadow-xl z-50">
        <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground px-1">
          Select Unit
        </div>
        <div className="grid grid-cols-3 gap-1">
          {COMMON_UNITS.map((u) => {
            const isSelected = value?.toLowerCase() === u.value.toLowerCase();
            return (
              <button
                key={u.value}
                type="button"
                onClick={() => handleSelect(u.value)}
                className={`px-1.5 py-1 rounded text-xs font-mono font-bold transition flex flex-col items-center justify-center cursor-pointer ${
                  isSelected
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "bg-muted/40 hover:bg-muted text-foreground border border-border/60"
                }`}
                title={u.name}
              >
                <span>{u.label}</span>
                <span className="text-[8px] font-normal opacity-75 truncate max-w-full">{u.name}</span>
              </button>
            );
          })}
        </div>
        <div className="pt-1.5 border-t border-border/60 flex items-center gap-1.5">
          <input
            type="text"
            placeholder="Custom..."
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && custom.trim()) {
                handleSelect(custom.trim().toLowerCase());
              }
            }}
            className="w-full text-xs font-mono px-2 py-1 rounded bg-muted/50 border border-border/80 focus:outline-none focus:border-primary text-foreground"
          />
          <Button
            size="sm"
            variant="secondary"
            className="h-7 px-2 text-[10px] font-mono shrink-0 cursor-pointer"
            onClick={() => {
              if (custom.trim()) handleSelect(custom.trim().toLowerCase());
            }}
          >
            Set
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

interface ActivitySuggestion {
  code: string;
  name: string;
  category: SpineCategory;
  display: string;
  description?: string;
  isUploaded?: boolean;
}

function ActivityDescriptionAutocomplete({
  initialValue,
  suggestions,
  onApply,
}: {
  initialValue: string;
  suggestions: ActivitySuggestion[];
  onApply: (item: { description: string; category: SpineCategory; subcategory: string }) => void;
}) {
  const [val, setVal] = useState(initialValue);
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);

  // Sync if initialValue changes externally
  useEffect(() => {
    setVal(initialValue);
  }, [initialValue]);

  // Filter matching suggestions
  const filtered = useMemo(() => {
    const q = val.trim().toLowerCase();
    if (!q) return [];
    return suggestions
      .filter((s) => {
        const nameMatch = s.name.toLowerCase().includes(q);
        const descMatch = (s.description || "").toLowerCase().includes(q);
        const codeMatch = s.code.toLowerCase().includes(q);
        return nameMatch || descMatch || codeMatch;
      })
      .slice(0, 15);
  }, [val, suggestions]);

  const handleSelect = (s: ActivitySuggestion) => {
    setVal(s.name);
    setOpen(false);
    onApply({
      description: s.name,
      category: s.category,
      subcategory: s.name,
    });
  };

  return (
    <Popover open={open && filtered.length > 0} onOpenChange={(nextOpen) => {
      if (!nextOpen) setOpen(false);
    }}>
      <PopoverAnchor asChild>
        <div className="w-full relative">
          <input
            type="text"
            list="estimate-activity-suggestions"
            value={val}
            onChange={(e) => {
              const nextVal = e.target.value;
              setVal(nextVal);
              setHighlightIdx(0);
              // Check if exact match from datalist / suggestions was picked
              const matched = suggestions.find((s) => s.name.toLowerCase() === nextVal.toLowerCase() || s.display.toLowerCase() === nextVal.toLowerCase());
              if (matched) {
                handleSelect(matched);
              } else {
                setOpen(Boolean(nextVal.trim()));
              }
            }}
            onFocus={() => {
              if (val.trim()) setOpen(true);
            }}
            onBlur={() => {
              // Wait a tick so click on suggestion can execute
              setTimeout(() => {
                setOpen(false);
                if (val.trim() && val !== initialValue) {
                  onApply({
                    description: val.trim(),
                    category: "CON",
                    subcategory: "General",
                  });
                }
              }, 180);
            }}
            onKeyDown={(e) => {
              if (!open || filtered.length === 0) {
                if (e.key === "Enter") {
                  e.currentTarget.blur();
                }
                return;
              }
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setHighlightIdx((prev) => (prev + 1) % filtered.length);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setHighlightIdx((prev) => (prev - 1 + filtered.length) % filtered.length);
              } else if (e.key === "Enter") {
                e.preventDefault();
                if (filtered[highlightIdx]) {
                  handleSelect(filtered[highlightIdx]);
                }
              } else if (e.key === "Escape") {
                setOpen(false);
              }
            }}
            placeholder="Type activity or cost code name (e.g. driveway)..."
            title={val}
            className="print-input w-full bg-transparent text-foreground font-semibold text-xs focus:outline-none focus:bg-white/5 hover:bg-white/[0.03] px-1 py-0.5 rounded truncate"
          />
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={4}
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="w-80 max-h-72 overflow-y-auto rounded-xl border border-border bg-popover/95 backdrop-blur-md shadow-2xl z-50 p-1 divide-y divide-border/30"
      >
        <div className="px-2 py-1 text-[10px] font-mono uppercase tracking-wider text-muted-foreground flex items-center justify-between">
          <span>Cost Codes & Scopes</span>
          <span className="text-[9px] font-normal lowercase">{filtered.length} found</span>
        </div>
        <div className="pt-1 space-y-0.5">
          {filtered.map((s, idx) => {
            const catDef = SPINE_CATEGORIES[s.category] || SPINE_CATEGORIES.CON;
            const isSelected = idx === highlightIdx;
            return (
              <button
                key={`${s.category}-${s.code}-${s.name}-${idx}`}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault(); // prevent blur
                  handleSelect(s);
                }}
                onMouseEnter={() => setHighlightIdx(idx)}
                className={`w-full text-left px-2 py-1.5 rounded-lg flex items-center justify-between gap-2 text-xs transition cursor-pointer ${
                  isSelected
                    ? "bg-primary/20 text-foreground"
                    : "hover:bg-muted/60 text-foreground/90"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="font-medium truncate text-xs text-foreground flex items-center gap-1.5">
                    <span>{s.name}</span>
                    {s.isUploaded && (
                      <span className="text-[9px] px-1 py-0.2 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-mono font-normal">
                        Uploaded
                      </span>
                    )}
                  </div>
                  {s.description && (
                    <p className="text-[10px] text-muted-foreground truncate">{s.description}</p>
                  )}
                </div>
                <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded shrink-0 ${catDef.badgeClass}`}>
                  {s.category}
                </span>
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function CategoryDropdown({
  currentSpine,
  onSelect,
  disabled,
}: {
  currentSpine: SpineCategory;
  onSelect: (newSpine: SpineCategory) => void;
  disabled?: boolean;
}) {
  const currentDef = SPINE_CATEGORIES[currentSpine] || SPINE_CATEGORIES.CON;

  if (disabled) {
    return (
      <div className="flex items-center gap-1 min-w-0 px-1.5 py-0.5">
        <span className={`px-1 py-0.2 rounded text-[9px] font-mono font-bold shrink-0 ${currentDef.badgeClass}`}>
          {currentSpine}
        </span>
        <span className="truncate font-semibold text-foreground text-xs">{currentDef.shortName}</span>
      </div>
    );
  }

  return (
    <Select value={currentSpine} onValueChange={(v) => onSelect(v as SpineCategory)}>
      <SelectTrigger className="h-7 text-xs bg-transparent border-border/80 px-1.5 py-0 flex items-center gap-1 min-w-0">
        <span className={`px-1 py-0.2 rounded text-[9px] font-mono font-bold shrink-0 ${currentDef.badgeClass}`}>
          {currentSpine}
        </span>
        <span className="truncate font-semibold text-foreground text-xs">{currentDef.shortName}</span>
      </SelectTrigger>
      <SelectContent className="bg-card border-border shadow-lg">
        {ESTIMATE_CATEGORY_ORDER.map((code) => {
          const def = SPINE_CATEGORIES[code];
          return (
            <SelectItem key={code} value={code} className="text-xs py-1.5">
              <div className="flex items-center gap-2">
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${def.badgeClass}`}>
                  {code}
                </span>
                <span className="font-medium text-foreground">{def.name}</span>
              </div>
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}

function CostCodeDropdown({
  currentCode,
  currentSpine,
  currentSub,
  disabled,
  onSelect,
}: {
  currentCode: string;
  currentSpine: SpineCategory;
  currentSub: string;
  disabled?: boolean;
  onSelect: (code: string, subcategoryName: string) => void;
}) {
  const { config } = useCompanyConfiguration();
  const spineDef = SPINE_CATEGORIES[currentSpine] || SPINE_CATEGORIES.CON;
  const canonicalSubs = spineDef.subcategories || [];

  const customCodes: SubcategoryDef[] = Array.isArray(config?.cost_codes)
    ? (config.cost_codes as SubcategoryDef[])
    : getCustomCostCodes();
  const categoryCustomSubs = customCodes.filter((c) => c.category === currentSpine);

  const seen = new Set<string>();
  const allOptions: { name: string; code: string }[] = [];

  // Custom uploaded company codes first
  for (const s of [...categoryCustomSubs, ...canonicalSubs]) {
    const code = s.defaultCostCode || `${currentSpine}-100`;
    const key = `${code}-${s.name}`.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    allOptions.push({
      name: s.name,
      code,
    });
  }

  // Also include CSI codes relevant to this category if CON
  if (currentSpine === "CON") {
    for (const csi of CSI_COST_CODES) {
      const key = `${csi.code}-${csi.category}`.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      allOptions.push({
        name: csi.category,
        code: csi.code,
      });
    }
  }

  const effectiveCode = currentCode || findCostCodeForSubcategory(currentSpine, currentSub);

  if (disabled) {
    return (
      <span className="font-mono text-[11px] font-semibold text-primary px-1.5 py-0.5 rounded bg-primary/10 border border-primary/20 block truncate text-center">
        {effectiveCode || "—"}
      </span>
    );
  }

  return (
    <Select
      value={effectiveCode}
      onValueChange={(val) => {
        const found = allOptions.find((o) => o.code === val);
        onSelect(val, found?.name || currentSub);
      }}
    >
      <SelectTrigger className="h-7 text-xs bg-muted/30 border-border/70 px-1.5 py-0 min-w-0 font-mono font-semibold text-primary">
        <span className="truncate text-left block w-full">
          {effectiveCode || "Select Code"}
        </span>
      </SelectTrigger>
      <SelectContent className="bg-card border-border shadow-lg max-h-72 w-64">
        {allOptions.map((opt) => (
          <SelectItem key={opt.code + opt.name} value={opt.code} className="text-xs py-1.5">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-[10px] font-bold text-primary shrink-0 bg-primary/10 px-1 py-0.5 rounded border border-primary/20">
                {opt.code}
              </span>
              <span className="truncate text-foreground text-xs">{opt.name}</span>
            </div>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function SubcategoryDropdown({
  currentSpine,
  currentSub,
  onSelect,
  disabled,
}: {
  currentSpine: SpineCategory;
  currentSub: string;
  onSelect: (newSub: string) => void;
  disabled?: boolean;
}) {
  const { config } = useCompanyConfiguration();
  const spineDef = SPINE_CATEGORIES[currentSpine] || SPINE_CATEGORIES.CON;
  const canonicalSubs = spineDef.subcategories || [];

  if (disabled) {
    return (
      <span className="truncate text-foreground text-xs font-medium px-1.5 py-0.5 block">
        {currentSub || "—"}
      </span>
    );
  }

  // Get custom/uploaded company cost codes for this spine category (no unuploaded CSI codes)
  const customCodes: SubcategoryDef[] = Array.isArray(config?.cost_codes)
    ? (config.cost_codes as SubcategoryDef[])
    : getCustomCostCodes();
  const categoryCustomSubs = customCodes.filter((c) => c.category === currentSpine);

  const seen = new Set<string>();
  const allOptions: { name: string; code: string }[] = [];

  for (const s of [...canonicalSubs, ...categoryCustomSubs]) {
    const key = (s.name || "").toLowerCase().trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    allOptions.push({
      name: s.name,
      code: s.defaultCostCode || `${currentSpine}-100`,
    });
  }

  const matched = allOptions.find(
    (o) => o.name.toLowerCase() === currentSub.toLowerCase()
  );

  const [isCustomMode, setIsCustomMode] = useState(false);
  const [customInputVal, setCustomInputVal] = useState("");

  if (isCustomMode) {
    return (
      <div className="flex items-center gap-1 min-w-[140px]">
        <Input
          size={1}
          autoFocus
          value={customInputVal}
          onChange={(e) => setCustomInputVal(e.target.value)}
          placeholder="Custom subcategory..."
          className="h-7 text-xs px-2 py-0 bg-background border-border"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (customInputVal.trim()) {
                onSelect(customInputVal.trim());
              }
              setIsCustomMode(false);
            } else if (e.key === "Escape") {
              setIsCustomMode(false);
            }
          }}
        />
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 px-1.5 text-xs text-primary hover:bg-primary/10"
          onClick={() => {
            if (customInputVal.trim()) {
              onSelect(customInputVal.trim());
            }
            setIsCustomMode(false);
          }}
          title="Save custom subcategory"
        >
          ✓
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 px-1.5 text-xs text-muted-foreground hover:bg-muted"
          onClick={() => setIsCustomMode(false)}
          title="Cancel"
        >
          ✕
        </Button>
      </div>
    );
  }

  return (
    <Select
      value={matched ? matched.name : currentSub || allOptions[0]?.name || ""}
      onValueChange={(v) => {
        if (v === "__custom__") {
          setCustomInputVal(currentSub || "");
          setIsCustomMode(true);
        } else {
          onSelect(v);
        }
      }}
    >
      <SelectTrigger className="h-7 text-xs bg-transparent border-border/80 px-1.5 py-0 min-w-0">
        <span className="truncate text-foreground text-xs font-medium">
          {currentSub || allOptions[0]?.name || "Select subcategory…"}
        </span>
      </SelectTrigger>
      <SelectContent className="bg-card border-border shadow-lg max-h-72">
        {allOptions.map((opt) => (
          <SelectItem key={opt.code + opt.name} value={opt.name} className="text-xs py-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              {/* NOTE: Client asked: where is system getting cost codes, should be removed. Kept commented out as requested:
              <span className="font-mono text-[10px] text-primary shrink-0 font-semibold">
                [{opt.code}]
              </span>
              */}
              <span className="truncate font-medium">{opt.name}</span>
            </div>
          </SelectItem>
        ))}
        {!matched && currentSub && (
          <SelectItem value={currentSub} className="text-xs py-1.5">
            <span className="truncate">{currentSub}</span>
          </SelectItem>
        )}
        <div className="p-1 border-t border-border/60 mt-1">
          <button
            type="button"
            className="w-full flex items-center gap-1.5 px-2 py-1.5 text-xs text-primary hover:bg-primary/10 rounded-md font-medium text-left transition"
            onClick={(e) => {
              e.stopPropagation();
              setCustomInputVal("");
              setIsCustomMode(true);
            }}
          >
            <Plus className="size-3 shrink-0" />
            + Add Custom Subcategory
          </button>
        </div>
      </SelectContent>
    </Select>
  );
}

function AddItemDialog({
  onAdd,
}: {
  onAdd: (spineCategory: SpineCategory, subcategoryName: string, customDesc?: string) => Promise<void> | void;
}) {
  const { config } = useCompanyConfiguration();
  const [open, setOpen] = useState(false);
  const [selectedSpine, setSelectedSpine] = useState<SpineCategory>("CON");
  const [selectedSub, setSelectedSub] = useState<string>("");
  const [customDesc, setCustomDesc] = useState("");
  const [isCustomSub, setIsCustomSub] = useState(false);
  const [manualSub, setManualSub] = useState("");

  const currentCatDef = SPINE_CATEGORIES[selectedSpine];
  const canonicalSubs = currentCatDef?.subcategories || [];

  const subcategories = useMemo(() => {
    const customCodes: SubcategoryDef[] = Array.isArray(config?.cost_codes)
      ? (config.cost_codes as SubcategoryDef[])
      : getCustomCostCodes();
    const catCustom = customCodes.filter((c) => c.category === selectedSpine);
    const seen = new Set<string>();
    const list: SubcategoryDef[] = [];
    for (const s of [...canonicalSubs, ...catCustom]) {
      const key = (s.name || "").toLowerCase().trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      list.push(s);
    }
    return list;
  }, [selectedSpine, canonicalSubs, config?.cost_codes]);

  useEffect(() => {
    if (subcategories.length > 0 && (!selectedSub || !subcategories.some((s) => s.name === selectedSub))) {
      setSelectedSub(subcategories[0]?.name || "");
    }
  }, [selectedSpine, subcategories]);

  const submit = async () => {
    const sub = isCustomSub
      ? manualSub.trim() || "General"
      : selectedSub || subcategories[0]?.name || "General";
    await onAdd(selectedSpine, sub, customDesc.trim() || undefined);
    setOpen(false);
    setCustomDesc("");
    setIsCustomSub(false);
    setManualSub("");
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-1.5 brand-gradient text-white font-semibold shadow-sm">
          <Plus className="size-3.5" /> Add line item
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg rounded-2xl bg-card border-border">
        <DialogHeader>
          <DialogTitle className="font-display font-bold text-lg flex items-center gap-2">
            <Sparkles className="size-5 text-amber-500" /> Add Line Item to Estimate
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Select the Cost Code Spine Category and trade subcategory for this cost item.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          {/* Spine Category Selector */}
          <div className="space-y-1.5">
            <Label className="text-xs font-mono uppercase text-muted-foreground">Cost Code Spine Category</Label>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
              {ESTIMATE_CATEGORY_ORDER.map((code) => {
                const def = SPINE_CATEGORIES[code];
                const isSel = selectedSpine === code;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => {
                      setSelectedSpine(code);
                      const first = SPINE_CATEGORIES[code]?.subcategories[0]?.name || "";
                      setSelectedSub(first);
                    }}
                    className={`p-2 rounded-xl border text-left transition flex flex-col justify-between ${
                      isSel
                        ? "border-primary bg-primary/10 ring-1 ring-primary"
                        : "border-border bg-muted/20 hover:bg-muted/40"
                    }`}
                  >
                    <span className={`text-[10px] font-mono font-bold ${def.colorClass}`}>{code}</span>
                    <span className="text-[11px] font-semibold text-foreground truncate mt-0.5">{def.shortName}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Subcategory Selector */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-mono uppercase text-muted-foreground">Trade / Subcategory</Label>
              <button
                type="button"
                onClick={() => {
                  setIsCustomSub(!isCustomSub);
                  if (!isCustomSub) setManualSub("");
                }}
                className="text-[11px] text-primary hover:underline font-medium"
              >
                {isCustomSub ? "← Select from list" : "+ Enter custom subcategory"}
              </button>
            </div>

            {isCustomSub ? (
              <Input
                autoFocus
                value={manualSub}
                onChange={(e) => setManualSub(e.target.value)}
                placeholder="Enter custom subcategory name..."
                className="text-xs bg-muted/30 border-border"
              />
            ) : (
              <Select value={selectedSub} onValueChange={setSelectedSub}>
                <SelectTrigger className="text-xs bg-muted/30 border-border">
                  <SelectValue placeholder="Select a subcategory" />
                </SelectTrigger>
                <SelectContent>
                  {subcategories.map((s) => (
                    <SelectItem key={s.id || s.defaultCostCode + s.name} value={s.name} className="text-xs">
                      {/* NOTE: Client asked: where is system getting cost codes, should be removed. Kept commented out as requested:
                      <span className="font-mono text-primary mr-1.5">[{s.defaultCostCode}]</span>
                      */}
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {/* Custom Description */}
          <div className="space-y-1.5">
            <Label className="text-xs font-mono uppercase text-muted-foreground">Line Description (Optional)</Label>
            <Input
              value={customDesc}
              onChange={(e) => setCustomDesc(e.target.value)}
              placeholder="e.g. 2x6 Exterior Wall Studs framing lumber"
              className="text-xs bg-muted/30 border-border"
            />
          </div>
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
          <Button size="sm" onClick={submit} className="brand-gradient text-white font-semibold">
            Add to {selectedSpine}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ManageCategoriesDialog({
  deletedCategories,
  onRestoreCategory,
  onAddNewCategory,
  trigger,
}: {
  deletedCategories: string[];
  onRestoreCategory: (code: string) => Promise<void> | void;
  onAddNewCategory: (code: string) => Promise<void> | void;
  trigger?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [selectedToAdd, setSelectedToAdd] = useState<string>("");

  const availableToRestore = ESTIMATE_CATEGORY_ORDER.filter((code) => deletedCategories.includes(code));
  const activeCategories = ESTIMATE_CATEGORY_ORDER.filter((code) => !deletedCategories.includes(code));

  useEffect(() => {
    if (availableToRestore.length > 0) {
      setSelectedToAdd(availableToRestore[0]);
    }
  }, [deletedCategories]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger || (
          <Button size="sm" variant="outline" className="gap-1.5 font-semibold text-xs">
            <Plus className="size-3.5" /> Add Category
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md bg-card border-border">
        <DialogHeader>
          <DialogTitle className="font-display font-bold text-base flex items-center gap-2">
            <Layers className="size-4 text-primary" /> Manage Cost Code Categories
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Add or restore cost code categories to this estimate. You can also delete unused categories directly from their section header.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {availableToRestore.length > 0 ? (
            <div className="space-y-2">
              <Label className="text-xs font-mono uppercase text-muted-foreground">
                Available Standard Categories
              </Label>
              <div className="flex flex-col gap-2">
                {availableToRestore.map((code) => {
                  const def = SPINE_CATEGORIES[code];
                  return (
                    <div
                      key={code}
                      className="flex items-center justify-between p-2.5 rounded-lg border border-border/80 bg-muted/20 hover:bg-muted/30 transition-colors"
                    >
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${def.badgeClass}`}>
                          {code}
                        </span>
                        <div>
                          <div className="text-xs font-semibold">{def.name}</div>
                          <div className="text-[11px] text-muted-foreground line-clamp-1">{def.description}</div>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs gap-1 text-primary shrink-0"
                        onClick={async () => {
                          await onRestoreCategory(code);
                          setOpen(false);
                        }}
                      >
                        <Plus className="size-3" /> Add
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-border/80 bg-muted/20 p-4 text-center space-y-1">
              <p className="text-xs font-semibold text-foreground">All standard categories are currently active</p>
              <p className="text-[11px] text-muted-foreground">
                All 7 cost code spine categories (ACQ, PRE, CON, FIN, HOLD, DIS, REV) are present in this estimate.
              </p>
            </div>
          )}

          <div className="space-y-1.5 pt-1 border-t border-border/60">
            <div className="text-[11px] font-mono text-muted-foreground">
              Active categories: {activeCategories.join(", ")}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── S2: Lock Budget Button ────────────────────────────────────────────────────

function LockBudgetButton({ estimateId }: { estimateId: string }) {
  const qc = useQueryClient();
  const { data: lockState, isLoading } = useEstimateLock(estimateId);
  const { lock, unlock } = useLockActions(estimateId);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [unlockConfirmOpen, setUnlockConfirmOpen] = useState(false);

  if (isLoading) return null;

  const isLocked = lockState?.is_locked ?? false;

  if (isLocked) {
    return (
      <>
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-mono font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shadow-2xs">
            <Lock className="size-3.5" />
            Approved Budget
            {lockState?.locked_by_name && (
              <span className="text-muted-foreground font-normal">· {lockState.locked_by_name}</span>
            )}
          </span>
          <button
            onClick={() => setUnlockConfirmOpen(true)}
            disabled={unlock.isPending}
            title="DB15 Reopen: Revert budget back to a working estimate"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-mono text-muted-foreground hover:text-foreground hover:bg-muted/60 border border-border/60 transition"
          >
            <LockOpen className="size-3" /> Reopen
          </button>
        </div>

        <Dialog open={unlockConfirmOpen} onOpenChange={setUnlockConfirmOpen}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-sm">
                <AlertTriangle className="size-4 text-amber-500" />
                Reopen Budget to Estimate? (DB15)
              </DialogTitle>
              <DialogDescription className="text-xs leading-relaxed pt-1">
                This will unlock the budget and return it to the <strong>Working Estimates</strong> section. Direct editing of line items, quantities, and pricing will be re-enabled.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2 sm:gap-0 mt-2">
              <Button variant="outline" size="sm" onClick={() => setUnlockConfirmOpen(false)}>Cancel</Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => {
                  unlock.mutate(undefined, {
                    onSuccess: () => {
                      qc.invalidateQueries({ queryKey: ["estimate-lock", estimateId] });
                      qc.invalidateQueries({ queryKey: ["change-orders", estimateId] });
                      qc.invalidateQueries({ queryKey: ["estimates"] });
                      qc.invalidateQueries({ queryKey: ["estimate", estimateId] });
                      qc.invalidateQueries({ queryKey: ["estimate_items", estimateId] });
                      toast.success("Budget reopened to Working Estimate.");
                    },
                    onError: (err: any) => {
                      toast.error("Failed to reopen budget: " + (err?.message || String(err)));
                    },
                  });
                  setUnlockConfirmOpen(false);
                }}
                disabled={unlock.isPending}
              >
                {unlock.isPending ? "Reopening…" : "Reopen to Estimate"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return (
    <>
      <button
        onClick={() => setConfirmOpen(true)}
        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-mono font-semibold border border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 transition shadow-2xs cursor-pointer"
      >
        <CheckCircle2 className="size-3.5 text-emerald-500" />
        Approve & Convert to Budget
      </button>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <CheckCircle2 className="size-5 text-emerald-500" />
              Approve & Convert to Budget
            </DialogTitle>
            <DialogDescription className="space-y-2 text-xs leading-relaxed pt-2">
              <p>
                An approved estimate converts into the official project budget and moves from the <strong>Working Estimates</strong> section to the <strong>Approved Budgets</strong> section.
              </p>
              <p>
                The baseline is locked at the moment of approval. Direct line editing will be disabled, and all subsequent cost or scope adjustments must go through a <strong>Change Order</strong>.
              </p>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0 mt-2">
            <Button variant="outline" size="sm" onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <Button
              size="sm"
              onClick={() => {
                lock.mutate(undefined, {
                  onSuccess: () => {
                    qc.invalidateQueries({ queryKey: ["estimates"] });
                    qc.invalidateQueries({ queryKey: ["estimate", estimateId] });
                    toast.success("Estimate approved and converted to locked Budget baseline.");
                  },
                });
                setConfirmOpen(false);
              }}
              disabled={lock.isPending}
              className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
            >
              <Lock className="size-3.5" />
              {lock.isPending ? "Approving…" : "Approve & Convert"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ─── S2: Change Orders Section ─────────────────────────────────────────────────

function ChangeOrdersSection({
  estimateId,
  lineItems,
  taxesAndMargins,
}: {
  estimateId: string;
  lineItems: any[];
  taxesAndMargins?: { taxPct?: number | string | null; marginPct?: number | string | null };
}) {
  const { data: lockState } = useEstimateLock(estimateId);
  const { data: cos = [] } = useChangeOrders(estimateId);
  const [activeTab, setActiveTab] = useState<"cos" | "budget">("cos");
  const [coDialogOpen, setCoDialogOpen] = useState(false);

  const isLocked = lockState?.is_locked ?? false;
  const pendingCount = cos.filter((c) => c.status === "pending").length;
  const totals = computeBudgetTotals(lineItems, cos, taxesAndMargins);

  // Only show section if locked or has COs
  // Always render so users can raise and view change orders anytime!
  // if (!isLocked && cos.length === 0) return null;

  return (
    <div className="no-print space-y-4">
      {/* Section header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="size-8 rounded-lg bg-primary/10 flex items-center justify-center">
              <GitPullRequestArrow className="size-4 text-primary" />
            </div>
            <div>
              <h2 className="font-display font-bold text-base">Change Orders</h2>
              <p className="text-[11px] text-muted-foreground font-mono">
                {cos.length} total · {pendingCount} pending
                {totals.approvedChangeTotal !== 0 && (
                  <span className={totals.approvedChangeTotal > 0 ? "text-emerald-500 font-semibold" : "text-destructive font-semibold"}>
                    {" "}· {totals.approvedChangeTotal > 0 ? "+" : "-"}{formatUSD(Math.abs(totals.approvedChangeTotal), { decimals: 0 })} approved
                  </span>
                )}
              </p>
            </div>
          </div>
          {pendingCount > 0 && (
            <span className="inline-flex size-5 items-center justify-center rounded-full bg-amber-500 text-white text-[10px] font-bold">
              {pendingCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Tab switcher */}
          <div className="flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs font-mono">
            <button
              onClick={() => setActiveTab("cos")}
              className={`px-3 py-1 rounded-md transition ${activeTab === "cos" ? "bg-background shadow-sm font-semibold text-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              CO List
            </button>
            <button
              onClick={() => setActiveTab("budget")}
              className={`px-3 py-1 rounded-md transition ${activeTab === "budget" ? "bg-background shadow-sm font-semibold text-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              Budget View
            </button>
          </div>

          {/* Request CO button - available to raise change orders */}
          <Button size="sm" variant="outline" className="gap-1.5 text-xs font-semibold" onClick={() => setCoDialogOpen(true)}>
            <GitPullRequestArrow className="size-3.5 text-primary" />
            + New Change Order
          </Button>
        </div>
      </div>

      {/* Locked notice */}
      {isLocked && (
        <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-primary/5 border border-primary/20 text-xs font-mono text-primary">
          <Lock className="size-3.5 shrink-0" />
          <span>
            Budget locked{lockState?.locked_by_name ? ` by ${lockState.locked_by_name}` : ""}
            {lockState?.locked_at ? ` on ${new Date(lockState.locked_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}` : ""}.
            Line items are read-only. Use <strong>Request CO</strong> to propose changes.
          </span>
        </div>
      )}

      {/* Content */}
      {activeTab === "cos" ? (
        <ChangeOrdersPanel estimateId={estimateId} />
      ) : (
        <BudgetSummaryLocked lineItems={lineItems} changeOrders={cos} taxesAndMargins={taxesAndMargins} />
      )}

      {/* CO Dialog — allows selecting from estimate line items */}
      <ChangeOrderDialog
        open={coDialogOpen}
        onOpenChange={setCoDialogOpen}
        estimateId={estimateId}
        availableItems={lineItems}
      />
    </div>
  );
}
