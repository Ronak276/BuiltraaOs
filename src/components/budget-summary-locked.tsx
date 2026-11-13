import * as React from "react";
import { TrendingUp, TrendingDown, Minus, Lock } from "lucide-react";
import { type ChangeOrder, computeBudgetTotals, getItemCost } from "@/hooks/use-change-orders";

interface BudgetSummaryLockedProps {
  lineItems: {
    id: string;
    description?: string;
    category_name?: string;
    cost_total?: number | string | null;
    total?: number | string | null;
    unit_cost?: number | string | null;
    quantity?: number | string | null;
    markup_pct?: number | string | null;
  }[];
  changeOrders: ChangeOrder[];
  taxesAndMargins?: { taxPct?: number | string | null; marginPct?: number | string | null };
}

function money(n: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
}

function DeltaCell({ amount }: { amount: number }) {
  if (amount === 0) return <span className="text-muted-foreground">—</span>;
  const pos = amount > 0;
  return (
    <span className={`flex items-center justify-end gap-1 font-medium tabular-nums ${pos ? "text-destructive" : "text-emerald-600"}`}>
      {pos ? <TrendingUp className="size-3.5" /> : <TrendingDown className="size-3.5" />}
      {pos ? "+" : ""}{money(amount)}
    </span>
  );
}

export function BudgetSummaryLocked({ lineItems, changeOrders, taxesAndMargins }: BudgetSummaryLockedProps) {
  const totals = computeBudgetTotals(lineItems, changeOrders, taxesAndMargins);
  const approvedCOs = changeOrders.filter((co) => co.status === "approved");

  // Group line items by category
  const categoryMap: Record<string, { original: number; impact: number }> = {};
  for (const item of lineItems) {
    const cat = item.category_name || "Other";
    if (!categoryMap[cat]) categoryMap[cat] = { original: 0, impact: 0 };
    categoryMap[cat].original += getItemCost(item);
  }

  // Assign approved CO impacts to categories via line_item_id or description matching
  for (const co of approvedCOs) {
    let matchedItem: (typeof lineItems)[0] | undefined;
    if (co.line_item_id) {
      matchedItem = lineItems.find((i) => i.id === co.line_item_id);
    }
    if (!matchedItem && (co.line_item_description || co.description)) {
      const q = (co.line_item_description || co.description || "").toLowerCase();
      matchedItem = lineItems.find((i) => {
        const desc = (i.description || "").toLowerCase();
        return desc && (q.includes(desc) || q.split(/\s+/).some((w) => w.length > 3 && desc.includes(w)));
      });
    }

    if (matchedItem) {
      const cat = matchedItem.category_name || "Other";
      if (!categoryMap[cat]) categoryMap[cat] = { original: 0, impact: 0 };
      categoryMap[cat].impact += co.cost_impact;
    } else {
      // No specific line item — put in "Other"
      if (!categoryMap["Other"]) categoryMap["Other"] = { original: 0, impact: 0 };
      categoryMap["Other"].impact += co.cost_impact;
    }
  }

  // Add tax & margin as informational rows if present so category breakdown matches Grand Total
  const taxPct = Number(taxesAndMargins?.taxPct ?? 0);
  const marginPct = Number(taxesAndMargins?.marginPct ?? 0);
  const subtotalCost = totals.subtotal;
  const taxAmt = subtotalCost * (taxPct / 100);
  const marginAmt = (subtotalCost + taxAmt) * (marginPct / 100);

  if (taxAmt > 0) {
    categoryMap[`Tax (${taxPct}%)`] = { original: taxAmt, impact: 0 };
  }
  if (marginAmt > 0) {
    categoryMap[`Margin (${marginPct}%)`] = { original: marginAmt, impact: 0 };
  }

  const rows = Object.entries(categoryMap).filter(([, v]) => v.original > 0 || v.impact !== 0);

  return (
    <div className="rounded-xl border border-border overflow-hidden bg-card shadow-sm">
      {/* Header */}
      <div className="flex items-center gap-2 px-5 py-3 bg-muted/50 border-b border-border">
        <Lock className="size-4 text-primary" />
        <h3 className="text-sm font-semibold">Budget Summary — Locked Baseline</h3>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/30">
              <th className="text-left px-5 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Category</th>
              <th className="text-right px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Original</th>
              <th className="text-right px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">+/− Changes</th>
              <th className="text-right px-5 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Current</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map(([cat, { original, impact }]) => (
              <tr key={cat} className="hover:bg-muted/20 transition-colors">
                <td className="px-5 py-3 font-medium text-foreground">{cat}</td>
                <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{money(original)}</td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {impact === 0
                    ? <span className="text-muted-foreground flex items-center justify-end gap-1"><Minus className="size-3" /></span>
                    : <DeltaCell amount={impact} />}
                </td>
                <td className="px-5 py-3 text-right tabular-nums font-semibold text-foreground">{money(original + impact)}</td>
              </tr>
            ))}
          </tbody>
          {/* Totals row */}
          <tfoot>
            <tr className="border-t-2 border-border bg-muted/40">
              <td className="px-5 py-3.5 font-bold text-foreground">TOTAL</td>
              <td className="px-4 py-3.5 text-right tabular-nums font-bold text-foreground">{money(totals.originalTotal)}</td>
              <td className="px-4 py-3.5 text-right tabular-nums font-bold">
                <DeltaCell amount={totals.approvedChangeTotal} />
              </td>
              <td className={`px-5 py-3.5 text-right tabular-nums font-bold text-lg ${totals.approvedChangeTotal > 0 ? "text-destructive" : totals.approvedChangeTotal < 0 ? "text-emerald-600" : "text-foreground"}`}>
                {money(totals.currentTotal)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Footer stats */}
      {totals.totalCOCount > 0 && (
        <div className="flex items-center gap-6 px-5 py-2.5 bg-muted/20 border-t border-border text-xs text-muted-foreground">
          <span>{totals.approvedCOCount} approved CO{totals.approvedCOCount !== 1 ? "s" : ""}</span>
          {totals.pendingCOCount > 0 && (
            <span className="text-amber-600 font-medium">{totals.pendingCOCount} pending approval</span>
          )}
          {totals.approvedChangeTotal !== 0 && (
            <span className={totals.approvedChangeTotal > 0 ? "text-destructive" : "text-emerald-600"}>
              Net {totals.approvedChangeTotal > 0 ? "increase" : "reduction"}: {money(Math.abs(totals.approvedChangeTotal))}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
