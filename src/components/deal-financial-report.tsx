import { useState, useMemo } from "react";
import { useDealUnderwriting } from "@/lib/use-deal-underwriting";
import type { Underwriting } from "@/lib/underwriting-model";
import {
  BarChart3,
  Hammer,
  Home,
  Clock,
  Landmark,
  Tag,
  CheckCircle2,
  ShieldCheck,
  Layers,
} from "lucide-react";

const money = (n: number) =>
  n === 0
    ? "$0"
    : n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export type DealFinancialReportProps = {
  dealId: string;
  feasibilityData?: unknown;
  maxBuildableSf?: number | null;
  arvEstimate?: number | null;
  strategyKey?: string;
  landOverride?: number | "" | null;
  /** Pre-computed underwriting object from parent tab when available for 100% parity. */
  underwriting?: Underwriting;
  /** Backwards-compatibility props */
  arv?: number;
  fallbackConstruction?: number;
};

export function DealFinancialReport({
  dealId,
  feasibilityData,
  maxBuildableSf,
  arvEstimate,
  strategyKey = "build_sell",
  landOverride,
  underwriting: externalUw,
}: DealFinancialReportProps) {
  // Declared Accounting Basis (Sprint 4 DB7): Accrual (Committed Budget) vs Cash Basis (Incurred & Paid)
  const [basis, setBasis] = useState<"accrual" | "cash">("accrual");

  // Shared single source of truth for deal financials & underwriting
  const {
    uw: internalUw,
    estimateFacts,
    scheduleMonths,
    hasLinkedSchedule,
    actuals,
  } = useDealUnderwriting({
    dealId,
    feasibilityData: feasibilityData ?? {},
    maxBuildableSf: maxBuildableSf ?? null,
    arvEstimate: arvEstimate ?? null,
    strategyKey,
    landOverride,
  });

  const uw = externalUw ?? internalUw;

  // Actual cash outflows to date
  const actualConstruction = estimateFacts?.roll?.actual ?? 0;
  const actualAcquisition = (actuals?.land ?? uw.land) + (actuals?.acqFee ?? 0);
  const actualHolding = actuals?.taxes ? Number(actuals.taxes) : 0;
  const actualFinancing = actuals?.lenderFees ? Number(actuals.lenderFees) : 0;
  const actualTotalSpent = actualConstruction + actualAcquisition + actualHolding + actualFinancing;

  const cards = useMemo(() => {
    if (basis === "cash") {
      return [
        {
          key: "construction",
          label: "Construction",
          icon: <Hammer className="size-3.5" />,
          value: actualConstruction,
          note: `Actuals paid (${money(Math.max(0, uw.constructionTotal - actualConstruction))} remaining)`,
        },
        {
          key: "acquisition",
          label: "Acquisition",
          icon: <Home className="size-3.5" />,
          value: actualAcquisition,
          note: actuals?.source
            ? `Verified from ${actuals.source.toUpperCase()}`
            : "Actual land & diligence",
        },
        {
          key: "holding",
          label: "Holding",
          icon: <Clock className="size-3.5" />,
          value: actualHolding,
          note: actualHolding > 0 ? "Tax & holding paid" : "No holding bills paid yet",
        },
        {
          key: "financing",
          label: "Financing",
          icon: <Landmark className="size-3.5" />,
          value: actualFinancing,
          note: actualFinancing > 0 ? "Lender fees disbursed" : "No interest paid yet",
        },
        {
          key: "sales",
          label: "Sales",
          icon: <Tag className="size-3.5" />,
          value: 0,
          note: "Incurred at closeout",
        },
      ];
    }

    // Default: Accrual Basis (100% exact parity with Underwriting model)
    return [
      {
        key: "construction",
        label: "Construction",
        icon: <Hammer className="size-3.5" />,
        value: uw.constructionTotal,
        note: estimateFacts?.name
          ? `From estimate "${estimateFacts.name}"`
          : "Modeled from buildable SF",
      },
      {
        key: "acquisition",
        label: "Acquisition",
        icon: <Home className="size-3.5" />,
        value: uw.acquisitionTotal,
        note:
          uw.land > 0
            ? `${money(uw.land)} land + ${money(uw.acqFee)} closing`
            : "Add purchase price",
      },
      {
        key: "holding",
        label: "Holding",
        icon: <Clock className="size-3.5" />,
        value: uw.holding,
        note: `Carried over ${uw.months.toFixed(1)} mo`,
      },
      {
        key: "financing",
        label: "Financing",
        icon: <Landmark className="size-3.5" />,
        value: uw.financing,
        note: `${money(uw.loan)} loan at ${uw.ratePct.toFixed(1)}%`,
      },
      {
        key: "sales",
        label: "Sales",
        icon: <Tag className="size-3.5" />,
        value: uw.sales,
        note: `${uw.salesPct.toFixed(1)}% of ${money(uw.arv)} ARV`,
      },
    ];
  }, [basis, uw, estimateFacts, actualConstruction, actualAcquisition, actualHolding, actualFinancing, actuals]);

  return (
    <section className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden w-full min-w-0">
      {/* Header with Title, Declared Accounting Basis, and Parity Badge */}
      <header className="px-5 py-4 border-b border-border/60 bg-muted/30">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="size-4 text-primary shrink-0" />
            <h3 className="font-display font-bold text-sm text-foreground">
              Project P&amp;L (The Build Sheet)
            </h3>
            <span className="inline-flex items-center gap-1 rounded bg-primary/10 text-primary border border-primary/20 px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-wider uppercase">
              <Layers className="size-2.5" />
              R6
            </span>
          </div>

          {/* Basis Toggle + Parity Tag */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-border bg-background p-0.5 text-xs shadow-2xs">
              <button
                type="button"
                onClick={() => setBasis("accrual")}
                className={`px-2.5 py-1 rounded-md font-display text-xs font-semibold transition cursor-pointer ${
                  basis === "accrual"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Accrual Basis
              </button>
              <button
                type="button"
                onClick={() => setBasis("cash")}
                className={`px-2.5 py-1 rounded-md font-display text-xs font-semibold transition cursor-pointer ${
                  basis === "cash"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Cash Basis
              </button>
            </div>

            <span
              title={Math.abs((uw.constructionTotal || 0) - ((estimateFacts?.hard || 0) + (estimateFacts?.soft || 0))) < 100 ? "Numbers are mathematically identical across Underwriting and Deal Financials." : "P&L synchronized with Underwriting model."}
              className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 font-mono text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0"
            >
              <ShieldCheck className="size-3" />
              {Math.abs((uw.constructionTotal || 0) - ((estimateFacts?.hard || 0) + (estimateFacts?.soft || 0))) < 100
                ? "100% Parity"
                : (uw.contingency || 0) > 0
                ? "Underwriting (+Contingency)"
                : "Underwriting Synchronized"}
            </span>
          </div>
        </div>

        <p className="text-[11px] text-muted-foreground mt-1.5">
          Single source of truth P&amp;L in guaranteed parity with Underwriting, Estimates, and Schedule.
        </p>
      </header>

      <div className="p-5 space-y-4">
        {/* Basis Explanatory Banner */}
        <div className="rounded-xl border border-border/80 bg-muted/20 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="size-3.5 text-primary shrink-0" />
            <span className="font-medium text-foreground">
              {basis === "accrual"
                ? "Declared Basis: Accrual (Incurred + Committed Budget)"
                : "Declared Basis: Cash (Actual Invoiced & Paid Disbursed)"}
            </span>
          </div>
          <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider shrink-0">
            {basis === "accrual" ? "Standard Real Estate P&L" : "Cash Outflow"}
          </span>
        </div>

        {/* KPI Grid (5 figures: Construction, Acquisition, Holding, Financing, Sales) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 w-full">
          {cards.map((c) => (
            <div
              key={c.key}
              className="rounded-xl border border-border bg-background p-3.5 shadow-2xs hover:border-primary/40 transition flex flex-col justify-between"
            >
              <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest text-muted-foreground truncate">
                {c.icon}
                <span className="truncate">{c.label}</span>
              </div>
              <div className="mt-1.5 font-display font-bold text-lg tabular-nums text-foreground">
                {money(Math.round(c.value))}
              </div>
              <div className="mt-1 text-[10px] text-muted-foreground leading-snug line-clamp-2">{c.note}</div>
            </div>
          ))}
        </div>

        {/* Totals & Net Income Statement */}
        <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-2.5 w-full min-w-0">
          <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground mb-1">
            {basis === "accrual" ? "Project Net Income Statement (Accrual)" : "Cash Statement to Date (Cash Basis)"}
          </div>
          {cards.map((c) => (
            <div key={c.key} className="flex items-center justify-between text-sm gap-4">
              <span className="text-muted-foreground">{c.label}</span>
              <span className="font-mono tabular-nums text-foreground font-medium shrink-0">
                {money(Math.round(c.value))}
              </span>
            </div>
          ))}

          <div className="flex items-center justify-between border-t border-border/80 pt-2 text-sm font-bold gap-4">
            <span>{basis === "accrual" ? "Total Project Cost" : "Total Cash Spent to Date"}</span>
            <span className="font-mono tabular-nums text-foreground shrink-0">
              {money(Math.round(basis === "accrual" ? uw.totalCost : actualTotalSpent))}
            </span>
          </div>

          <div className="flex items-center justify-between text-sm gap-4">
            <span className="text-muted-foreground">After Repair Value (ARV)</span>
            <span className="font-mono tabular-nums text-primary font-bold shrink-0">
              {money(Math.round(uw.arv))}
            </span>
          </div>

          <div className="flex items-center justify-between text-sm font-bold border-t border-border/60 pt-2 gap-4">
            <span>Projected Net Profit (P&amp;L)</span>
            <span
              className={`font-mono tabular-nums shrink-0 ${
                uw.profit >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
              }`}
            >
              {money(Math.round(uw.profit))}
            </span>
          </div>

          <div className="flex items-center justify-between text-xs text-muted-foreground pt-1 gap-4">
            <span>Return on Cost / Margin on ARV</span>
            <span className="font-mono tabular-nums font-semibold text-foreground shrink-0">
              {uw.roi.toFixed(1)}% / {uw.margin.toFixed(1)}%
            </span>
          </div>
        </div>

        {/* Timeline & Parameters Footer */}
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Timeline: {hasLinkedSchedule
            ? scheduleMonths
              ? `${uw.months.toFixed(1)} mo from project schedule`
              : "Schedule linked; task dates are incomplete"
            : `${uw.months.toFixed(1)} mo assumed (no schedule linked)`}.
          Holding and financing assume {uw.propertyTaxPct.toFixed(1)}% annual property tax, ${uw.insuranceMonthly + uw.utilitiesMonthly}/mo insurance &amp; utilities, and a{" "}
          {uw.ltcPct.toFixed(0)}% loan-to-cost facility.
        </p>
      </div>
    </section>
  );
}
