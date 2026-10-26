import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import {
  FileText,
  Calculator,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Layers,
  Sparkles,
} from "lucide-react";
import { formatUSD } from "@/lib/formatters";
import { SPINE_CATEGORIES, resolveItemSpineCategory } from "@/lib/cost-categories";

export function AttachedEstimates({
  dealId,
  projectId,
}: {
  dealId?: string | null;
  projectId?: string | null;
}) {
  const { data: estimates = [] } = useQuery({
    queryKey: ["attached-estimates", dealId ?? null, projectId ?? null],
    enabled: !!(dealId || projectId),
    queryFn: async () => {
      let query = supabase
        .from("estimates")
        .select("id, name, status, estimate_type, created_at, tax_pct, margin_pct, params");
      if (dealId && projectId) {
        query = query.or(`deal_id.eq.${dealId},project_id.eq.${projectId}`);
      } else if (dealId) {
        query = query.eq("deal_id", dealId);
      } else if (projectId) {
        query = query.eq("project_id", projectId);
      }
      const { data, error } = await query.order("created_at", { ascending: false });
      if (error) {
        console.error("[AttachedEstimates] query error:", error);
        throw error;
      }
      console.log("[AttachedEstimates] fetched estimates:", data);
      return data ?? [];
    },
  });

  const [selectedEstimateId, setSelectedEstimateId] = useState<string | null>(null);
  const activeEstimateId = selectedEstimateId || estimates[0]?.id || null;

  const { data: items = [], isLoading: loadingItems } = useQuery({
    queryKey: ["estimate_items_preview", activeEstimateId],
    enabled: !!activeEstimateId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("estimate_items")
        .select("*")
        .eq("estimate_id", activeEstimateId!)
        .order("sort_order")
        .order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });

  const activeEstimate = estimates.find((e) => e.id === activeEstimateId) || estimates[0];

  const subtotal = items.reduce((acc, i) => acc + (Number(i.quantity || 0) * Number(i.unit_cost || 0)), 0);
  const markedUp = items.reduce((acc, i) => {
    const cost = Number(i.quantity || 0) * Number(i.unit_cost || 0);
    return acc + cost * (1 + Number(i.markup_pct || 0) / 100);
  }, 0);
  const tax = markedUp * (Number(activeEstimate?.tax_pct || 0) / 100);
  const margin = (markedUp + tax) * (Number(activeEstimate?.margin_pct || 0) / 100);
  let grandTotal = markedUp + tax + margin;

  if (grandTotal === 0 && (activeEstimate as any)?.params) {
    const p = ((activeEstimate as any).params ?? {}) as Record<string, unknown>;
    grandTotal = Number(p.total_cost || p.totalCost || p.grand_total || p.grandTotal || p.build_cost || 0);
  }

  // Group line items by spine category
  const categoriesMap = new Map<string, typeof items>();
  items.forEach((it) => {
    const code = resolveItemSpineCategory(it);
    if (!categoriesMap.has(code)) categoriesMap.set(code, []);
    categoriesMap.get(code)!.push(it);
  });

  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});

  return (
    <div className="space-y-4">
      {/* Attached Estimates Selector Header */}
      <div className="bg-card border border-border rounded-2xl p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5">
            <div className="size-8 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
              <Calculator className="size-4" />
            </div>
            <div>
              <h2 className="font-display font-bold text-sm text-foreground">
                Project Estimates
              </h2>
              <p className="text-xs text-muted-foreground font-mono">
                {estimates.length} attached estimate{estimates.length === 1 ? "" : "s"} on file
              </p>
            </div>
          </div>
          {activeEstimate && (
            <Link
              to="/estimates/$estimateId"
              params={{ estimateId: activeEstimate.id }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-primary/30 bg-primary/10 hover:bg-primary/20 text-primary text-xs font-mono font-semibold transition"
            >
              <span>Open Full Estimate Editor</span>
              <ExternalLink className="size-3.5" />
            </Link>
          )}
        </div>

        {estimates.length === 0 ? (
          <p className="text-sm text-muted-foreground py-2 font-mono">
            No estimates attached yet. Create one from the Estimates &amp; Budgets page, then click <span className="font-mono">Attach to…</span> on its detail page.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border/60">
            {estimates.map((e) => {
              const isActive = e.id === activeEstimateId;
              return (
                <button
                  key={e.id}
                  onClick={() => setSelectedEstimateId(e.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono flex items-center gap-2 border transition cursor-pointer ${
                    isActive
                      ? "bg-primary text-primary-foreground border-primary shadow-xs font-bold"
                      : "bg-muted/40 text-foreground border-border/80 hover:bg-muted"
                  }`}
                >
                  <FileText className="size-3.5" />
                  <span className="truncate max-w-[200px]">{e.name}</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded uppercase font-semibold ${isActive ? "bg-white/20 text-white" : "bg-card text-muted-foreground"}`}>
                    {e.status}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Embedded Estimate Details View */}
      {activeEstimate && (
        <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-display font-bold text-base text-foreground">
                  {activeEstimate.name}
                </h3>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 font-semibold">
                  {activeEstimate.status}
                </span>
                <span className="text-[10px] font-mono text-muted-foreground capitalize">
                  {activeEstimate.estimate_type ?? "construction"}
                </span>
              </div>
              <p className="text-xs text-muted-foreground font-mono mt-0.5">
                Created {new Date(activeEstimate.created_at).toLocaleDateString()} · {items.length} line item{items.length === 1 ? "" : "s"}
              </p>
            </div>
            <div className="text-right">
              <span className="text-[10px] font-mono uppercase text-muted-foreground block">Grand Total</span>
              <span className="text-xl font-display font-extrabold text-accent-yellow tabular-nums">
                {formatUSD(grandTotal, { decimals: 2 })}
              </span>
            </div>
          </div>

          {loadingItems ? (
            <div className="py-12 text-center text-xs font-mono text-muted-foreground">
              Loading estimate items...
            </div>
          ) : items.length === 0 ? (
            <div className="py-8 text-center text-xs font-mono text-muted-foreground">
              This estimate has no line items yet.
            </div>
          ) : (
            <div className="space-y-3">
              {Array.from(categoriesMap.entries()).map(([code, catItems]) => {
                const def = SPINE_CATEGORIES[code as keyof typeof SPINE_CATEGORIES] || {
                  code,
                  name: code,
                  colorClass: "text-foreground",
                  badgeClass: "bg-muted text-foreground border-border",
                };
                const isOpen = expandedCategories[code] ?? true;
                const catTotal = catItems.reduce(
                  (acc, it) => acc + (Number(it.quantity || 0) * Number(it.unit_cost || 0) * (1 + Number(it.markup_pct || 0) / 100)),
                  0
                );

                return (
                  <div key={code} className="border border-border/80 rounded-xl overflow-hidden bg-card/60">
                    <button
                      type="button"
                      onClick={() => setExpandedCategories((s) => ({ ...s, [code]: !isOpen }))}
                      className="w-full px-4 py-2.5 bg-muted/20 hover:bg-muted/40 transition flex items-center justify-between text-left cursor-pointer border-b border-border/40"
                    >
                      <div className="flex items-center gap-2.5">
                        {isOpen ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
                        <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${def.badgeClass}`}>
                          {code}
                        </span>
                        <span className="font-display font-bold text-xs uppercase tracking-wider text-foreground">
                          {def.name}
                        </span>
                        <span className="text-[10px] font-mono text-muted-foreground">
                          ({catItems.length})
                        </span>
                      </div>
                      <span className="text-xs font-mono text-accent-yellow tabular-nums font-semibold">
                        {formatUSD(catTotal, { decimals: 2 })}
                      </span>
                    </button>

                    {isOpen && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-muted/10 text-muted-foreground font-mono text-[10px] uppercase border-b border-border/60">
                            <tr>
                              <th className="px-3 py-2">Description</th>
                              <th className="px-2 py-2">Subcategory</th>
                              <th className="px-2 py-2 text-right">Qty</th>
                              <th className="px-2 py-2">Unit</th>
                              <th className="px-2 py-2 text-right">Unit Cost</th>
                              <th className="px-2 py-2 text-right">Markup %</th>
                              <th className="px-3 py-2 text-right">Total</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/40 font-mono">
                            {catItems.map((it) => {
                              const cost = Number(it.quantity || 0) * Number(it.unit_cost || 0);
                              const total = cost * (1 + Number(it.markup_pct || 0) / 100);
                              return (
                                <tr key={it.id} className="hover:bg-muted/20 transition-colors">
                                  <td className="px-3 py-2 text-foreground font-medium">{it.description || "—"}</td>
                                  <td className="px-2 py-2 text-muted-foreground text-[11px]">{it.line_type || "—"}</td>
                                  <td className="px-2 py-2 text-right tabular-nums text-foreground">{it.quantity ?? 0}</td>
                                  <td className="px-2 py-2 text-muted-foreground uppercase text-[11px]">{it.unit || "—"}</td>
                                  <td className="px-2 py-2 text-right tabular-nums text-foreground">{formatUSD(Number(it.unit_cost || 0), { decimals: 2 })}</td>
                                  <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{it.markup_pct ?? 0}%</td>
                                  <td className="px-3 py-2 text-right tabular-nums font-semibold text-accent-yellow">{formatUSD(total, { decimals: 2 })}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Totals Summary */}
          {items.length > 0 && (
            <div className="ml-auto w-full sm:max-w-xs bg-muted/20 border border-border/80 rounded-xl p-4 space-y-1.5 font-mono text-xs">
              <div className="flex justify-between text-muted-foreground">
                <span>Subtotal</span>
                <span>{formatUSD(subtotal, { decimals: 2 })}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Markup</span>
                <span>{formatUSD(markedUp - subtotal, { decimals: 2 })}</span>
              </div>
              {Number(activeEstimate.tax_pct || 0) > 0 && (
                <div className="flex justify-between text-muted-foreground">
                  <span>Tax ({activeEstimate.tax_pct}%)</span>
                  <span>{formatUSD(tax, { decimals: 2 })}</span>
                </div>
              )}
              {Number(activeEstimate.margin_pct || 0) > 0 && (
                <div className="flex justify-between text-muted-foreground">
                  <span>Margin ({activeEstimate.margin_pct}%)</span>
                  <span>{formatUSD(margin, { decimals: 2 })}</span>
                </div>
              )}
              <div className="h-px bg-border my-2" />
              <div className="flex justify-between font-bold text-foreground text-sm">
                <span>Grand Total</span>
                <span className="text-accent-yellow">{formatUSD(grandTotal, { decimals: 2 })}</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
