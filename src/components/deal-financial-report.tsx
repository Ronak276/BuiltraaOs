import { useMemo } from "react";
import { BarChart3, Hammer, Home, Clock, Landmark, Tag, FileText, CheckCircle2 } from "lucide-react";
import { useDealUnderwriting, type STRATEGY_PRESETS } from "@/lib/use-deal-underwriting";
import type { Underwriting } from "@/lib/underwriting-model";

const money = (n: number) =>
  n === 0
    ? "$0"
    : n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export function DealFinancialReport({
  dealId,
  feasibilityData,
  maxBuildableSf,
  arvEstimate,
  strategyKey = "build_sell",
  landOverride,
  underwriting: passedUw,
}: {
  dealId: string;
  feasibilityData?: unknown;
  maxBuildableSf?: number | null;
  arvEstimate?: number | null;
  strategyKey?: string;
  landOverride?: number | "" | null;
  /** Optional pre-computed underwriting object from parent tab for instant 100% identity. */
  underwriting?: Underwriting;
}) {
  const { uw: calculatedUw, estimateFacts, scheduleMonths } = useDealUnderwriting({
    dealId,
    feasibilityData: feasibilityData ?? {},
    maxBuildableSf: maxBuildableSf ?? null,
    arvEstimate: arvEstimate ?? null,
    strategyKey,
    landOverride,
  });

  const uw = passedUw ?? calculatedUw;

  const cards = useMemo(() => {
    const constructionCost = uw.hard + uw.soft + uw.contingency;
    const acqCost = uw.land + uw.acqFee;
    const months = uw.months;

    return [
      {
        key: "construction",
        label: "Cost of Construction",
        icon: <Hammer className="size-3.5" />,
        value: constructionCost,
        note: estimateFacts?.livingSf
          ? `From estimate (${estimateFacts.livingSf.toLocaleString()} SF)`
          : `Modeled ($${uw.costingSf > 0 ? Math.round(constructionCost / uw.costingSf) : 0}/SF)`,
      },
      {
        key: "acquisition",
        label: "Acquisition Cost",
        icon: <Home className="size-3.5" />,
        value: acqCost,
        note: uw.land > 0 ? `${money(uw.land)} purchase${uw.acqFee ? ` + ${money(uw.acqFee)} fees` : ""}` : "Add purchase price in Acquisition",
      },
      {
        key: "holding",
        label: "Holding Cost",
        icon: <Clock className="size-3.5" />,
        value: uw.holding,
        note: `Taxes, insurance & utilities over ${months.toFixed(1)} mo`,
      },
      {
        key: "financing",
        label: "Financing Cost",
        icon: <Landmark className="size-3.5" />,
        value: uw.financing,
        note: `Loan interest & origination points (${months.toFixed(1)} mo build)`,
      },
      {
        key: "sales",
        label: "Sales Cost",
        icon: <Tag className="size-3.5" />,
        value: uw.sales,
        note: `Commissions & closing costs on ${money(uw.arv)} ARV`,
      },
    ];
  }, [uw, estimateFacts]);

  return (
    <section className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
      <header className="px-5 py-3.5 border-b border-border/60 flex items-center justify-between bg-muted/30">
        <div className="flex items-center gap-2">
          <BarChart3 className="size-4 text-primary" />
          <h3 className="font-display font-bold text-sm text-foreground">
            Deal Financials
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="size-3" />
            Basis: Accrual — Incurred + Committed Budget
          </span>
        </div>
      </header>

      <div className="p-5 space-y-4">
        <p className="text-xs text-muted-foreground leading-relaxed">
          Single source of truth Project P&amp;L synchronized directly with Underwriting, linked estimates, and schedule.
        </p>

        {/* KPI rail */}
        <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-2 snap-x snap-mandatory">
          {cards.map((c) => (
            <div
              key={c.key}
              className="snap-start shrink-0 w-[210px] rounded-xl border border-border bg-background p-3.5 shadow-2xs hover:border-primary/40 transition"
            >
              <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                {c.icon}
                {c.label}
              </div>
              <div className="mt-1.5 font-display font-bold text-xl tabular-nums text-foreground">
                {money(Math.round(c.value))}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground leading-snug">{c.note}</div>
            </div>
          ))}
        </div>

        {/* Totals & Net Income Statement */}
        <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-2.5">
          {cards.map((c) => (
            <div key={c.key} className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">{c.label}</span>
              <span className="font-mono tabular-nums text-foreground">{money(Math.round(c.value))}</span>
            </div>
          ))}
          <div className="flex items-center justify-between border-t border-border/80 pt-2 text-sm font-bold">
            <span>Total Project Cost</span>
            <span className="font-mono tabular-nums text-foreground">{money(Math.round(uw.totalCost))}</span>
          </div>
          <div className="flex items-center justify-between text-sm font-semibold">
            <span className="text-muted-foreground">After Repair Value (ARV)</span>
            <span className="font-mono tabular-nums text-primary">{money(Math.round(uw.arv))}</span>
          </div>
          <div className="flex items-center justify-between text-sm font-bold border-t border-border/60 pt-2">
            <span>Projected Net Profit (P&amp;L)</span>
            <span
              className={`font-mono tabular-nums ${
                uw.profit >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
              }`}
            >
              {money(Math.round(uw.profit))}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-muted-foreground pt-1">
            <span>Return on Cost / Margin on ARV</span>
            <span className="font-mono tabular-nums font-semibold text-foreground">
              {uw.roi.toFixed(1)}% / {uw.margin.toFixed(1)}%
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
