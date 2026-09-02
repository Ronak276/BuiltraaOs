import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { TopBar } from "@/components/app-shell";
import { EstimateExtras } from "@/components/estimate-extras";
import { DeveloperMetrics } from "@/components/developer-metrics";
import { EstimateAttach } from "@/components/estimate-attach";
import { ScheduleTrigger } from "@/components/schedule-trigger";
import * as React from "react";
import { useEffect, useMemo, useState } from "react";

import { toast } from "sonner";
import { Trash2, ChevronDown, ChevronRight, Plus, SlidersHorizontal, FileDown, FileSpreadsheet, GripVertical, Receipt } from "lucide-react";
import { exportEstimateToPdf, exportEstimateToExcel } from "@/lib/estimate-export";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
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
import { EstimateCostSummary } from "@/components/estimate-cost-summary";
import { useEstimateBills } from "@/hooks/use-estimate-bills";
import { deriveLineCosting, rollupCosting, money } from "@/lib/estimate-costing";
import { NumericInput } from "@/components/ui/numeric-input";

type Category = "labor" | "materials" | "equipment";
const TYPE_OPTIONS = ["Labor", "Materials", "Equipment", "Subcontractor", "Other"];

type ColKey =
  | "description"
  | "type"
  | "vendor"
  | "qty"
  | "unit"
  | "unit_cost"
  | "cost_total"
  | "markup"
  | "total"
  | "bills"
  | "actual_cost"
  | "actual_remaining"
  | "cost_to_complete"
  | "complete"
  | "projected_cost"
  | "projected_remaining";

/** `tracking` columns are the live budget columns, hidden until cost tracking is switched on. */
const ALL_COLUMNS: { key: ColKey; label: string; construction_only?: boolean; tracking?: boolean }[] = [
  { key: "description", label: "Description" },
  { key: "type", label: "Type", construction_only: true },
  { key: "vendor", label: "Assignee" },
  { key: "qty", label: "Qty" },
  { key: "unit", label: "Unit" },
  { key: "unit_cost", label: "Unit Cost" },
  { key: "cost_total", label: "Cost Total" },
  { key: "markup", label: "Markup %" },
  { key: "total", label: "Total" },
  { key: "bills", label: "Bills", tracking: true },
  { key: "actual_cost", label: "Actual Cost", tracking: true },
  { key: "actual_remaining", label: "Actual Budget Rem.", tracking: true },
  { key: "cost_to_complete", label: "Cost To Complete", tracking: true },
  { key: "complete", label: "Complete", tracking: true },
  { key: "projected_cost", label: "Projected Cost", tracking: true },
  { key: "projected_remaining", label: "Projected Budget Rem.", tracking: true },
];

const TRACKING_COLS = ALL_COLUMNS.filter((c) => c.tracking).map((c) => c.key);

export const Route = createFileRoute("/_authenticated/estimates/$estimateId")({
  head: () => ({ meta: [{ title: "BuildOS — Estimate" }] }),
  component: EstimateDetail,
});


function EstimateDetail() {
  const { estimateId } = Route.useParams();
  const qc = useQueryClient();

  const { data: estimate } = useQuery({
    queryKey: ["estimate", estimateId],
    queryFn: async () => {
      const { data, error } = await supabase.from("estimates").select("*").eq("id", estimateId).single();
      if (error) throw error;
      return data;
    },
  });

  const { data: items = [] } = useQuery({
    queryKey: ["estimate_items", estimateId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("estimate_items")
        .select("*")
        .eq("estimate_id", estimateId)
        .order("sort_order")
        .order("created_at");
      if (error) throw error;
      return data;
    },
  });

  // Local mirror so drag-and-drop can reorder optimistically.
  const [localItems, setLocalItems] = useState<typeof items>(items);
  useEffect(() => { setLocalItems(items); }, [items]);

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
    queryKey: ["attached-deal", estimateId, (estimate as any)?.deal_id],
    enabled: !!(estimate as any)?.deal_id,
    queryFn: async () => {
      const { data } = await supabase
        .from("deals")
        .select("id, address, city, state")
        .eq("id", (estimate as any).deal_id)
        .maybeSingle();
      return data;
    },
  });

  const groupKeyOf = (it: any) =>
    isConstruction ? ((it.category_name as string) ?? "Uncategorized") : ((it.category as Category) ?? "materials");

  const groups = useMemo(() => {
    if (isConstruction) {
      const map = new Map<string, typeof localItems>();
      for (const it of localItems) {
        const k = (it.category_name as string) ?? "Uncategorized";
        if (!map.has(k)) map.set(k, []);
        map.get(k)!.push(it);
      }
      return Array.from(map.entries()).map(([name, list]) => ({ name, items: list }));
    }
    const g: Record<Category, typeof localItems> = { labor: [], materials: [], equipment: [] };
    for (const it of localItems) {
      const c = (it.category as Category) ?? "materials";
      g[c].push(it);
    }
    return (["labor", "materials", "equipment"] as Category[]).map((name) => ({ name, items: g[name] }));
  }, [localItems, isConstruction]);

  // ---------- Cost tracking (bills, actuals, projections) ----------
  const { index: billsIndex, byItem: billsByItem } = useEstimateBills(estimateId);
  const costing = (i: any) => deriveLineCosting(i, billsIndex);
  const rollup = useMemo(() => rollupCosting(localItems as never, billsIndex), [localItems, billsIndex]);
  const rollupFor = (list: typeof items) => rollupCosting(list as never, billsIndex);

  // Column visibility state
  const [visibleCols, setVisibleCols] = useState<Record<ColKey, boolean>>({
    description: true,
    type: true,
    vendor: true,
    qty: true,
    unit: true,
    unit_cost: true,
    cost_total: true,
    markup: true,
    total: true,
    bills: true,
    actual_cost: true,
    actual_remaining: true,
    cost_to_complete: true,
    complete: true,
    projected_cost: true,
    projected_remaining: true,
  });

  // Tracking columns stay out of the way until the job starts spending — or until
  // the user turns them on.
  const [trackingOn, setTrackingOn] = useState(false);
  const [trackingTouched, setTrackingTouched] = useState(false);
  useEffect(() => {
    if (!trackingTouched && rollup.hasActivity) setTrackingOn(true);
  }, [rollup.hasActivity, trackingTouched]);

  const isVisible = (k: ColKey) => {
    if (!visibleCols[k]) return false;
    if (k === "type" && !isConstruction) return false;
    if (TRACKING_COLS.includes(k) && !trackingOn) return false;
    return true;
  };

  // Collapsed categories state
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const allCollapsed = groups.length > 0 && groups.every((g) => collapsed[g.name]);
  const toggleAll = () => {
    const next: Record<string, boolean> = {};
    for (const g of groups) next[g.name] = !allCollapsed;
    setCollapsed(next);
  };

  const lineCost = (i: any) => Number(i.quantity) * Number(i.unit_cost);
  const lineTotal = (i: any) => lineCost(i) * (1 + Number(i.markup_pct ?? 0) / 100);
  const subtotalFor = (list: typeof items) => list.reduce((s, i) => s + lineCost(i), 0);
  const totalWithMarkupFor = (list: typeof items) => list.reduce((s, i) => s + lineTotal(i), 0);
  const subtotal = groups.reduce((s, g) => s + subtotalFor(g.items), 0);
  const markedUpSubtotal = groups.reduce((s, g) => s + totalWithMarkupFor(g.items), 0);
  const tax = markedUpSubtotal * (Number(estimate?.tax_pct ?? 0) / 100);
  const margin = (markedUpSubtotal + tax) * (Number(estimate?.margin_pct ?? 0) / 100);
  const total = markedUpSubtotal + tax + margin;

  const stampEdit = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) await supabase.from("estimates").update({ updated_by: user.id }).eq("id", estimateId);
    qc.invalidateQueries({ queryKey: ["estimate", estimateId] });
  };

  const addItem = async (categoryName: string, category: Category = "materials") => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const payload: Record<string, unknown> = {
      estimate_id: estimateId,
      owner_id: user.id,
      category,
      description: "New item",
      quantity: 1,
      unit: "ea",
      unit_cost: 0,
      markup_pct: 0,
    };
    if (isConstruction) {
      payload.category_name = categoryName;
      payload.line_type = "Material";
    }
    const { error } = await supabase.from("estimate_items").insert(payload as never);
    if (error) {
      toast.error(error.message);
      return;
    }
    qc.invalidateQueries({ queryKey: ["estimate_items", estimateId] });
    await stampEdit();
  };


  const updateItem = async (id: string, patch: Partial<{ description: string; details: string; quantity: number; unit: string; unit_cost: number; markup_pct: number; category: "labor" | "materials" | "equipment"; line_type: string; category_name: string; actual_cost: number; cost_to_complete: number | null; is_complete: boolean }>) => {
    await supabase.from("estimate_items").update(patch).eq("id", id);
    qc.invalidateQueries({ queryKey: ["estimate_items", estimateId] });
    await stampEdit();
  };

  const deleteItem = async (id: string) => {
    await supabase.from("estimate_items").delete().eq("id", id);
    qc.invalidateQueries({ queryKey: ["estimate_items", estimateId] });
    await stampEdit();
  };

  const updateEstimate = async (patch: Partial<{ name: string; status: string; tax_pct: number; margin_pct: number }>) => {
    const { data: { user } } = await supabase.auth.getUser();
    await supabase.from("estimates").update({ ...patch, ...(user ? { updated_by: user.id } : {}) }).eq("id", estimateId);
    qc.invalidateQueries({ queryKey: ["estimate", estimateId] });
    qc.invalidateQueries({ queryKey: ["estimates"] });
  };


  // ---------- Drag & drop ----------
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const findContainer = (id: string): string | null => {
    if (id.startsWith("group:")) return id.slice("group:".length);
    const it = localItems.find((x) => x.id === id);
    return it ? groupKeyOf(it) : null;
  };

  const handleDragOver = (e: DragOverEvent) => {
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
      // Re-tag the active item's group locally.
      const patched: any = { ...active };
      if (isConstruction) patched.category_name = overContainer;
      else patched.category = overContainer;
      // Determine insertion index: before the over item, or end if container drop.
      const without = prev.filter((x) => x.id !== activeId);
      const overIndex = overId.startsWith("group:")
        ? without.length
        : without.findIndex((x) => x.id === overId);
      const insertAt = overIndex >= 0 ? overIndex : without.length;
      return [...without.slice(0, insertAt), patched, ...without.slice(insertAt)];
    });
  };

  const handleDragEnd = async (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over) return;
    const activeId = String(active.id);
    const overId = String(over.id);
    const activeItem = localItems.find((x) => x.id === activeId);
    if (!activeItem) return;
    const activeContainer = groupKeyOf(activeItem);
    const overContainer = findContainer(overId) ?? activeContainer;

    // Reorder within the (already-updated) target container.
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

    // Persist: renumber sort_order in affected containers; update category for moved item.
    const affected = new Set<string>([activeContainer, overContainer]);
    const updates: Promise<unknown>[] = [];
    for (const container of affected) {
      const list = updated.filter((x) => groupKeyOf(x) === container);
      list.forEach((it, idx) => {
        const patch: Record<string, unknown> = { sort_order: idx };
        if (it.id === activeId && activeContainer !== overContainer) {
          if (isConstruction) patch.category_name = overContainer;
          else patch.category = overContainer;
        }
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

  const existingCategoryNames = Array.from(new Set(groups.map((g) => g.name)));

  return (
    <>
      <TopBar title={estimate.name} />
      <style>{`
        @media print {
          @page { margin: 14mm; size: letter portrait; }
          .no-print { display: none !important; }
          .print-open { display: block !important; }
          .print-card { break-inside: avoid; box-shadow: none !important; border-color: #d4d4d8 !important; }
          .print-shell { background: #fff !important; padding: 0 !important; max-width: none !important; }
          .print-input { background: transparent !important; border: 0 !important; padding: 0 !important; }
          input, textarea, select, button { color: #111 !important; }
          body { background: #fff !important; }
        }
      `}</style>
      <div className="print-shell w-full max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6 min-w-0">
        {/* Metadata bar */}
        <div className="print-card bg-card border border-border rounded-xl px-4 sm:px-6 py-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-[11px] font-mono text-muted-foreground">
          <span>
            CREATED <span className="text-foreground">{fmtDate((estimate as any).created_at)}</span>
            {creator?.display_name && <> BY <span className="text-foreground">{creator.display_name}</span></>}
          </span>
          <span>
            LAST EDITED <span className="text-foreground">{fmtDate((estimate as any).updated_at)}</span>
            {editor?.display_name && <> BY <span className="text-foreground">{editor.display_name}</span></>}
          </span>
          <div className="ml-auto no-print">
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
          <div className="px-4 py-2 bg-accent-yellow/5 border border-accent-yellow/30 text-[11px] font-mono text-accent-yellow rounded-md">
            Pulled from linked deal: <span className="font-semibold">{attachedDeal.address}</span>
            {(attachedDeal.city || attachedDeal.state) && (
              <span className="text-muted-foreground"> · {[attachedDeal.city, attachedDeal.state].filter(Boolean).join(", ")}</span>
            )}
            {" — Buildable SF, dev budget and ARV stay in sync with the deal card. Anything you type here overrides it."}
          </div>
        )}

        {isConstruction && (
          <DeveloperMetrics
            key={`${estimateId}-${(estimate as any).deal_id ?? (estimate as any).project_id ?? "none"}`}
            estimateId={estimateId}
            items={items as never}
            taxPct={Number(estimate.tax_pct ?? 0)}
            marginPct={Number(estimate.margin_pct ?? 0)}
            dealId={(estimate as any).deal_id ?? null}
          />
        )}

        {trackingOn && <EstimateCostSummary rollup={rollup} />}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
          <Field label="Tax %" value={String(estimate.tax_pct)} onChange={(v) => updateEstimate({ tax_pct: Number(v) })} />
          <Field label="Margin %" value={String(estimate.margin_pct)} onChange={(v) => updateEstimate({ margin_pct: Number(v) })} />
          <div className="print-card bg-gradient-to-br from-accent-yellow/10 to-transparent border border-accent-yellow/40 rounded-xl p-4 shadow-sm">
            <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">Grand Total</p>
            <p className="text-2xl sm:text-3xl font-display font-extrabold text-accent-yellow tabular-nums leading-none">
              ${total.toLocaleString(undefined, { maximumFractionDigits: 2 })}
            </p>
          </div>
        </div>

        {/* Toolbar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={toggleAll}>
              {allCollapsed ? "Expand all" : "Collapse all"}
            </Button>
            <Button
              size="sm"
              variant={trackingOn ? "default" : "outline"}
              onClick={() => {
                setTrackingTouched(true);
                setTrackingOn((v) => !v);
              }}
            >
              <Receipt className="size-3.5 mr-1.5" /> Cost tracking
            </Button>
            <Popover>
              <PopoverTrigger asChild>
                <Button size="sm" variant="outline">
                  <SlidersHorizontal className="size-3.5 mr-1.5" /> Columns
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-60 p-2 space-y-1">
                {ALL_COLUMNS.filter(
                  (c) => (!c.construction_only || isConstruction) && (!c.tracking || trackingOn),
                ).map((c) => (
                  <label key={c.key} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer text-sm">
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
            <Button size="sm" variant="outline" onClick={() => window.print()}>
              <FileDown className="size-3.5 mr-1.5" /> Print
            </Button>
            <Button size="sm" variant="outline" onClick={() => exportEstimateToPdf(estimate as never, items as never)}>
              <FileDown className="size-3.5 mr-1.5" /> PDF
            </Button>
            <Button size="sm" variant="outline" onClick={() => exportEstimateToExcel(estimate as never, items as never)}>
              <FileSpreadsheet className="size-3.5 mr-1.5" /> Excel
            </Button>
            <AddItemDialog
              existingCategories={existingCategoryNames}
              isConstruction={!!isConstruction}
              onAdd={(cat, base) => addItem(cat, base)}
            />
          </div>
        </div>

        {isConstruction && (() => {
          const high = items.filter((i: any) => i.benchmark_flag === "high").length;
          const low = items.filter((i: any) => i.benchmark_flag === "low").length;
          const inRange = items.filter((i: any) => i.benchmark_flag === "in_range").length;
          if (high + low + inRange === 0) return null;
          return (
            <div className="print-card bg-card border border-border rounded-xl px-4 sm:px-5 py-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-mono">
              <span className="text-[10px] uppercase tracking-widest text-muted-foreground">Benchmark</span>
              <span className="inline-flex items-center gap-1.5 text-foreground"><span className="size-2 rounded-full bg-amber-400" /><b className="text-amber-500 tabular-nums">{high}</b> above</span>
              <span className="inline-flex items-center gap-1.5 text-foreground"><span className="size-2 rounded-full bg-blue-400" /><b className="text-blue-500 tabular-nums">{low}</b> below</span>
              <span className="inline-flex items-center gap-1.5 text-foreground"><span className="size-2 rounded-full bg-emerald-500" /><b className="text-emerald-600 tabular-nums">{inRange}</b> in range</span>
            </div>
          );
        })()}

        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragOver={handleDragOver} onDragEnd={handleDragEnd}>
        {groups.map((grp) => {
          const isOpen = !collapsed[grp.name];
          const itemIds = grp.items.map((i) => i.id);
          return (
            <div key={grp.name} className="print-card bg-card border border-border rounded-xl overflow-hidden shadow-sm">
              <div className="relative pl-4 sm:pl-5 pr-4 sm:pr-6 py-3.5 border-b border-border flex flex-wrap gap-3 justify-between items-center bg-muted/30">
                <span aria-hidden className="absolute inset-y-0 left-0 w-1 bg-accent-yellow/70" />
                <button
                  onClick={() => setCollapsed((s) => ({ ...s, [grp.name]: !s[grp.name] }))}
                  className="flex items-center gap-2 text-left hover:text-accent-yellow min-w-0"
                >
                  <span className="no-print">
                    {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                  </span>
                  <h3 className="font-display font-bold text-sm uppercase tracking-widest truncate">{grp.name}</h3>
                  <span className="text-[10px] font-mono text-muted-foreground shrink-0">({grp.items.length})</span>
                </button>
                <div className="flex items-center gap-4">
                  {trackingOn && (() => {
                    const g = rollupFor(grp.items);
                    return (
                      <span className="hidden md:inline font-mono text-[11px] tabular-nums text-muted-foreground">
                        Actual <span className="text-foreground">{money(g.actual)}</span>
                        <span className="mx-2">·</span>
                        Projected{" "}
                        <span className={g.projectedRemaining < 0 ? "text-destructive" : "text-foreground"}>
                          {money(g.projectedCost)}
                        </span>
                      </span>
                    );
                  })()}
                  <span className="text-sm font-mono text-accent-yellow tabular-nums">
                    Subtotal <span className="text-muted-foreground">·</span> ${subtotalFor(grp.items).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </span>
                  <button
                    onClick={() => addItem(grp.name, (grp.name as Category) ?? "materials")}
                    className="no-print text-[10px] font-mono uppercase text-accent-yellow hover:underline flex items-center gap-1"
                  >
                    <Plus className="size-3" /> Add
                  </button>
                </div>
              </div>
              {(isOpen || true) && (
                <div className={`overflow-x-auto ${isOpen ? "" : "hidden print-open"}`}>
                  <table className="w-full text-left text-xs table-fixed">
                    <colgroup>
                      <col className="w-8" />
                      {isVisible("description") && <col className="min-w-[28rem]" style={{ width: "40%" }} />}
                      {isVisible("type") && <col className="w-32" />}
                      {isVisible("vendor") && <col className="w-40" />}
                      {isVisible("qty") && <col className="w-16" />}
                      {isVisible("unit") && <col className="w-16" />}
                      {isVisible("unit_cost") && <col className="w-24" />}
                      {isVisible("cost_total") && <col className="w-24" />}
                      {isVisible("markup") && <col className="w-20" />}
                      {isVisible("total") && <col className="w-28" />}
                      {isVisible("bills") && <col className="w-16" />}
                      {isVisible("actual_cost") && <col className="w-28" />}
                      {isVisible("actual_remaining") && <col className="w-28" />}
                      {isVisible("cost_to_complete") && <col className="w-28" />}
                      {isVisible("complete") && <col className="w-20" />}
                      {isVisible("projected_cost") && <col className="w-28" />}
                      {isVisible("projected_remaining") && <col className="w-32" />}
                      <col className="w-10" />
                    </colgroup>

                    <thead className="text-muted-foreground font-mono text-[10px] uppercase tracking-wider bg-muted/20 border-b border-border/60">
                      <tr>
                        <th className="px-2 py-2 no-print"></th>
                        {isVisible("description") && <th className="px-4 py-2 font-medium text-left">Description</th>}
                        {isVisible("type") && <th className="px-4 py-2 font-medium text-left">Type</th>}
                        {isVisible("vendor") && <th className="px-4 py-2 font-medium text-left">Assignee</th>}
                        {isVisible("qty") && <th className="px-4 py-2 font-medium text-right">Qty</th>}
                        {isVisible("unit") && <th className="px-4 py-2 font-medium text-left">Unit</th>}
                        {isVisible("unit_cost") && <th className="px-4 py-2 font-medium text-right">Unit Cost</th>}
                        {isVisible("cost_total") && <th className="px-4 py-2 font-medium text-right">Cost Total</th>}
                        {isVisible("markup") && <th className="px-4 py-2 font-medium text-right">Markup %</th>}
                        {isVisible("total") && <th className="px-4 py-2 font-medium text-right">Total</th>}
                        {isVisible("bills") && <th className="px-3 py-2 font-medium text-center">Bills</th>}
                        {isVisible("actual_cost") && <th className="px-4 py-2 font-medium text-right">Actual Cost</th>}
                        {isVisible("actual_remaining") && <th className="px-4 py-2 font-medium text-right">Actual Budget Rem.</th>}
                        {isVisible("cost_to_complete") && <th className="px-4 py-2 font-medium text-right">Cost To Complete</th>}
                        {isVisible("complete") && <th className="px-3 py-2 font-medium text-center">Complete</th>}
                        {isVisible("projected_cost") && <th className="px-4 py-2 font-medium text-right">Projected Cost</th>}
                        {isVisible("projected_remaining") && <th className="px-4 py-2 font-medium text-right">Projected Budget Rem.</th>}
                        <th className="px-2 py-2 no-print"></th>
                      </tr>
                    </thead>
                    <SortableContext items={itemIds} strategy={verticalListSortingStrategy}>
                      <DroppableTbody groupName={grp.name}>
                        {grp.items.map((it) => (
                          <SortableRow key={it.id} id={it.id}>
                            {(handle) => (
                              <>
                                <td className="px-1 py-2 align-top no-print">
                                  <button
                                    {...handle.attributes}
                                    {...handle.listeners}
                                    className="cursor-grab active:cursor-grabbing text-muted-foreground/60 hover:text-foreground touch-none"
                                    aria-label="Drag to reorder"
                                  >
                                    <GripVertical className="size-3.5" />
                                  </button>
                                </td>
                                {isVisible("description") && (
                                  <td className="px-4 py-2 align-top">
                                    <div className="flex items-start gap-2">
                                      <BenchmarkDot flag={(it as any).benchmark_flag} basis={(it as any).benchmark_basis} />
                                      <div className="flex-1 min-w-0">
                                        <input
                                          key={"t" + it.description}
                                          defaultValue={it.description}
                                          onBlur={(e) => { if (e.currentTarget.value !== it.description) updateItem(it.id, { description: e.currentTarget.value }); }}
                                          className="print-input w-full bg-transparent text-foreground font-semibold focus:outline-none focus:bg-white/5 hover:bg-white/[0.03] px-2 py-1 rounded"
                                        />
                                        <textarea
                                          key={"d" + ((it as any).details ?? "")}
                                          defaultValue={(it as any).details ?? ""}
                                          placeholder="Add description / scope notes…"
                                          rows={2}
                                          onBlur={(e) => { if (e.currentTarget.value !== ((it as any).details ?? "")) updateItem(it.id, { details: e.currentTarget.value }); }}
                                          className="print-input mt-1 w-full bg-transparent text-muted-foreground placeholder:text-muted-foreground/60 text-[11px] leading-snug focus:outline-none focus:bg-white/5 hover:bg-white/[0.03] px-2 py-1 rounded resize-y whitespace-pre-wrap"
                                        />
                                        {(it as any).benchmark_basis && (
                                          <p className="mt-1 text-[10px] font-mono text-muted-foreground/80 px-2">{(it as any).benchmark_basis}</p>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                )}
                                {isVisible("type") && (
                                  <td className="px-4 py-2 align-top">
                                    <SelectCell
                                      value={(it.line_type as string) ?? ""}
                                      options={TYPE_OPTIONS}
                                      onChange={(v) => updateItem(it.id, { line_type: v })}
                                    />
                                  </td>
                                )}
                                {isVisible("vendor") && (
                                  <td className="px-2 py-2 align-top">
                                    <VendorPicker
                                      value={(it as any).vendor_id ?? null}
                                      onChange={(vendorId) => updateItem(it.id, { vendor_id: vendorId } as any)}
                                    />
                                  </td>
                                )}
                                {isVisible("qty") && (
                                  <td className="px-4 py-2 align-top text-right tabular-nums font-mono"><Cell value={String(it.quantity)} type="number" onBlur={(v) => updateItem(it.id, { quantity: Number(v) })} /></td>
                                )}
                                {isVisible("unit") && (
                                  <td className="px-4 py-2 align-top"><Cell value={it.unit ?? ""} onBlur={(v) => updateItem(it.id, { unit: v })} /></td>
                                )}
                                {isVisible("unit_cost") && (
                                  <td className="px-4 py-2 align-top text-right tabular-nums font-mono"><Cell value={String(it.unit_cost)} type="number" onBlur={(v) => updateItem(it.id, { unit_cost: Number(v) })} /></td>
                                )}
                                {isVisible("cost_total") && (
                                  <td className="px-4 py-2 align-top text-right font-mono tabular-nums text-muted-foreground">${lineCost(it).toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
                                )}
                                {isVisible("markup") && (
                                  <td className="px-4 py-2 align-top text-right tabular-nums font-mono"><Cell value={String((it as any).markup_pct ?? 0)} type="number" onBlur={(v) => updateItem(it.id, { markup_pct: Number(v) })} /></td>
                                )}
                                {isVisible("total") && (
                                  <td className="px-4 py-2 align-top text-right font-mono font-semibold tabular-nums text-accent-yellow">${lineTotal(it).toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
                                )}
                                {isVisible("bills") && (
                                  <td className="px-3 py-2 align-top text-center">
                                    <EstimateBillsDialog
                                      estimateId={estimateId}
                                      itemId={it.id}
                                      itemDescription={it.description}
                                      estimated={lineCost(it)}
                                      bills={billsByItem[it.id] ?? []}
                                    />
                                  </td>
                                )}
                                {isVisible("actual_cost") && (
                                  <td className="px-4 py-2 align-top text-right tabular-nums font-mono">
                                    {costing(it).actualFromBills || costing(it).actualFromCompletion ? (
                                      <span
                                        className="block px-2 py-1 text-accent-yellow"
                                        title={
                                          costing(it).actualFromBills
                                            ? "Rolled up from the bills on this line"
                                            : "Assumed from the estimate because this line is marked complete — enter a bill or type an actual to override"
                                        }
                                      >
                                        {money(costing(it).actual)}
                                      </span>
                                    ) : (
                                      <Cell
                                        value={String((it as any).actual_cost ?? 0)}
                                        type="number"
                                        onBlur={(v) => updateItem(it.id, { actual_cost: Number(v) })}
                                      />
                                    )}
                                  </td>
                                )}

                                {isVisible("actual_remaining") && (
                                  <td className={`px-4 py-2 align-top text-right font-mono tabular-nums ${costing(it).actualRemaining < 0 ? "text-destructive" : "text-muted-foreground"}`}>
                                    {money(costing(it).actualRemaining)}
                                  </td>
                                )}
                                {isVisible("cost_to_complete") && (
                                  <td className="px-4 py-2 align-top text-right tabular-nums font-mono">
                                    {costing(it).isComplete ? (
                                      <span className="block px-2 py-1 text-muted-foreground">{money(0)}</span>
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
                                  <td className="px-3 py-2 align-top text-center">
                                    <Checkbox
                                      checked={!!(it as any).is_complete}
                                      onCheckedChange={(v) => updateItem(it.id, { is_complete: !!v })}
                                      aria-label="Mark line complete"
                                    />
                                  </td>
                                )}
                                {isVisible("projected_cost") && (
                                  <td className="px-4 py-2 align-top text-right font-mono tabular-nums font-semibold">
                                    {money(costing(it).projectedCost)}
                                  </td>
                                )}
                                {isVisible("projected_remaining") && (
                                  <td className={`px-4 py-2 align-top text-right font-mono tabular-nums ${costing(it).projectedRemaining < 0 ? "text-destructive" : "text-emerald-600"}`}>
                                    {money(costing(it).projectedRemaining)}
                                  </td>
                                )}
                                <td className="px-2 py-2 align-top no-print"><button onClick={() => deleteItem(it.id)} className="text-muted-foreground/60 hover:text-destructive"><Trash2 className="size-3.5" /></button></td>
                              </>
                            )}
                          </SortableRow>
                        ))}
                        {grp.items.length === 0 && (
                          <tr><td colSpan={20} className="px-6 py-6 text-center text-muted-foreground">Drop items here or click ADD.</td></tr>
                        )}
                      </DroppableTbody>
                    </SortableContext>
                  </table>
                </div>
              )}
            </div>
          );
        })}
        </DndContext>


        <div className="print-card ml-auto w-full sm:max-w-md bg-card border border-border rounded-xl p-5 sm:p-6 space-y-2.5 text-sm shadow-sm">
          <Row label="Subtotal" value={subtotal} />
          <Row label="Markup" value={markedUpSubtotal - subtotal} muted />
          <Row label={`Tax (${estimate.tax_pct}%)`} value={tax} muted />
          <Row label={`Margin (${estimate.margin_pct}%)`} value={margin} muted />
          <div className="h-px bg-border my-3" />
          <Row label="Grand Total" value={total} bold />
        </div>

        <ScheduleTrigger estimateId={estimateId} />

        <EstimateExtras estimateId={estimateId} estimate={estimate as never} />
      </div>

    </>
  );
}

type SortableRowHandle = {
  attributes: React.HTMLAttributes<HTMLElement>;
  listeners: Record<string, (e: any) => void> | undefined;
};

function SortableRow({ id, children }: { id: string; children: (handle: SortableRowHandle) => React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
    position: "relative",
    zIndex: isDragging ? 10 : undefined,
  };
  return (
    <tr ref={setNodeRef} style={style} className="align-top border-b border-border last:border-0 bg-card">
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


function fmtDate(s: string | null | undefined) {
  if (!s) return "—";
  const d = new Date(s);
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function Row({ label, value, bold, muted }: { label: string; value: number; bold?: boolean; muted?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 ${bold ? "pt-1" : ""}`}>
      <span className={`${bold ? "font-display font-bold uppercase tracking-widest text-sm" : muted ? "text-muted-foreground text-[13px]" : "text-foreground text-[13px]"}`}>{label}</span>
      <span className={`font-mono tabular-nums ${bold ? "font-display font-extrabold text-accent-yellow text-2xl" : muted ? "text-muted-foreground" : "text-foreground"}`}>
        ${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}
      </span>
    </div>
  );
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [v, setV] = useState(value);
  return (
    <div className="print-card bg-card border border-border rounded-xl p-4 shadow-sm">
      <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">{label}</p>
      <NumericInput
        value={v}
        onCommit={(plain) => { setV(plain); onChange(plain); }}
        className="print-input w-full bg-transparent text-2xl font-display font-bold tabular-nums focus:outline-none"
      />
    </div>
  );
}

function Cell({ value, type = "text", onBlur, multiline, placeholder }: { value: string; type?: string; onBlur: (v: string) => void; multiline?: boolean; placeholder?: string }) {
  const baseCls = "w-full min-w-0 bg-transparent text-foreground placeholder:text-muted-foreground focus:outline-none focus:bg-white/5 hover:bg-white/[0.03] px-2 py-1 rounded cursor-text print-input";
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
      className={baseCls + numericCls}
    />

  );
}

function SelectCell({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  const match = options.find((o) => o.toLowerCase() === value.toLowerCase());
  const current = match ?? (value || "");
  return (
    <Select value={current} onValueChange={onChange}>
      <SelectTrigger className="h-8 text-xs bg-transparent border-border">
        <SelectValue placeholder="Select…" />
      </SelectTrigger>
      <SelectContent>
        {!match && value && <SelectItem value={value}>{value}</SelectItem>}
        {options.map((o) => (
          <SelectItem key={o} value={o}>{o}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function AddItemDialog({
  existingCategories,
  isConstruction,
  onAdd,
}: {
  existingCategories: string[];
  isConstruction: boolean;
  onAdd: (categoryName: string, base: Category) => Promise<void> | void;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [selected, setSelected] = useState<string>(existingCategories[0] ?? "");
  const [newName, setNewName] = useState("");
  const [base, setBase] = useState<Category>("materials");

  const submit = async () => {
    const categoryName = mode === "new" ? newName.trim() : selected;
    if (!categoryName) {
      toast.error("Category is required");
      return;
    }
    await onAdd(categoryName, isConstruction ? "materials" : base);
    setOpen(false);
    setNewName("");
    setMode("existing");
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-1.5">
          <Plus className="size-3.5" /> Add line item
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add line item</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          {isConstruction ? (
            <>
              <div className="flex gap-2 text-xs">
                <button
                  onClick={() => setMode("existing")}
                  className={`px-3 py-1.5 rounded border ${mode === "existing" ? "border-accent-yellow text-accent-yellow" : "border-border text-muted-foreground"}`}
                >
                  Existing category
                </button>
                <button
                  onClick={() => setMode("new")}
                  className={`px-3 py-1.5 rounded border ${mode === "new" ? "border-accent-yellow text-accent-yellow" : "border-border text-muted-foreground"}`}
                >
                  New category
                </button>
              </div>
              {mode === "existing" ? (
                <div className="space-y-1.5">
                  <Label>Category</Label>
                  <Select value={selected} onValueChange={setSelected}>
                    <SelectTrigger><SelectValue placeholder="Select a category" /></SelectTrigger>
                    <SelectContent>
                      {existingCategories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Label>New category name</Label>
                  <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Pool & Spa" />
                </div>
              )}
            </>
          ) : (
            <div className="space-y-1.5">
              <Label>Category</Label>
              <Select value={base} onValueChange={(v) => setBase(v as Category)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="labor">Labor</SelectItem>
                  <SelectItem value="materials">Materials</SelectItem>
                  <SelectItem value="equipment">Equipment</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button onClick={submit}>Add item</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
