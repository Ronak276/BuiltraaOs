import React, { useState } from "react";
import {
  CheckCircle2,
  Receipt,
  TrendingDown,
  TrendingUp,
  Layers,
  ExternalLink,
  DollarSign,
  Scale,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import { money, type CostingRollup } from "@/lib/estimate-costing";
import { formatUSD } from "@/lib/formatters";
import { Link } from "@tanstack/react-router";

/**
 * The Build Sheet v1 reporting strip for an estimate:
 * Revenue, cost by category, budget vs actual, variance, margin, and cost per SF.
 */
export function EstimateCostSummary({
  rollup,
  revenue,
  livingSf,
  marginPct,
  projectId,
  onCollapse,
}: {
  rollup: CostingRollup;
  revenue?: number | null;
  livingSf?: number | null;
  marginPct?: number | null;
  projectId?: string | null;
  onCollapse?: () => void;
}) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const overBudget = rollup.variance < 0;
  const projectedOver = rollup.projectedRemaining < 0;
  const spentPct =
    rollup.estimated > 0 ? Math.min((rollup.actual / rollup.estimated) * 100, 100) : 0;
  const projectedPct =
    rollup.estimated > 0 ? Math.min((rollup.projectedCost / rollup.estimated) * 100, 100) : 0;

  // Additional Build Sheet Metrics
  const grossMargin = (revenue && revenue > 0) ? revenue - rollup.actual : null;
  const grossMarginPct =
    (revenue && revenue > 0 && grossMargin !== null) ? (grossMargin / revenue) * 100 : marginPct ?? null;
  const actualPerSf = (livingSf && livingSf > 0) ? Math.round(rollup.actual / livingSf) : null;
  const estPerSf = (livingSf && livingSf > 0) ? Math.round(rollup.estimated / livingSf) : null;

  return (
    <div className="print-card rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5 transition-all">
      {/* Header */}
      <div className={`flex flex-wrap items-center justify-between gap-2 ${isCollapsed ? "" : "border-b border-border/60 pb-3 mb-4"}`}>
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1 rounded bg-primary/20 px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider text-primary border border-primary/30">
            <Layers className="size-3" />
            THE BUILD SHEET
          </span>
          <h3 className="font-display text-sm font-bold uppercase tracking-wider text-foreground">
            Cost Tracking & Variance Statement
          </h3>
          {isCollapsed && (
            <span className="hidden sm:inline-flex items-center gap-2 text-xs font-mono text-muted-foreground ml-2">
              <span>Budget: <b className="text-foreground">{money(rollup.estimated)}</b></span>
              <span>·</span>
              <span>Actual: <b className="text-foreground">{money(rollup.actual)}</b></span>
              <span>·</span>
              <span>Variance: <b className={rollup.variance < 0 ? "text-destructive" : rollup.variance > 0 ? "text-emerald-500" : "text-foreground"}>
                {rollup.estimated === 0 && rollup.actual === 0 ? "$0.00" : `${rollup.variance >= 0 ? "+" : ""}${money(rollup.variance)}`}
              </b></span>
            </span>
          )}
        </div>
        <div className="flex items-center gap-4 font-mono text-[11px] text-muted-foreground">
          {!isCollapsed && (
            <>
              <span className="inline-flex items-center gap-1.5">
                <Receipt className="size-3" />
                {rollup.billsCount} bill{rollup.billsCount === 1 ? "" : "s"}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="size-3" />
                {rollup.completeCount}/{rollup.itemCount} items complete
              </span>
              {projectId && (
                <Link
                  to="/projects/$projectId"
                  params={{ projectId }}
                  className="inline-flex items-center gap-1 text-primary hover:underline text-[11px]"
                >
                  <span>Full Project Build Sheet</span>
                  <ExternalLink className="size-3" />
                </Link>
              )}
            </>
          )}
          <button
            type="button"
            onClick={() => setIsCollapsed(!isCollapsed)}
            className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground text-[11px] font-mono px-2 py-1 rounded hover:bg-muted/50 transition-colors cursor-pointer"
            title={isCollapsed ? "Expand Cost Tracking & Variance Statement" : "Collapse Cost Tracking & Variance Statement"}
          >
            {isCollapsed ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />}
            <span>{isCollapsed ? "Expand" : "Collapse"}</span>
          </button>
        </div>
      </div>

      {!isCollapsed && (
        <>

      {/* KPI Metric Cards — Budget, Actual, Committed, Variance, Projected */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
        <Metric label="Estimated Budget" value={money(rollup.estimated)} />
        <Metric
          label="Actual Spend"
          value={money(rollup.actual)}
          tone={rollup.actual > 0 ? "accent" : "default"}
        />
        <Metric
          label="Committed (PO/Sub)"
          value={money(rollup.committed)}
          tone={rollup.committed > 0 ? "accent" : "default"}
          subtext={rollup.committed > 0 ? "Included in CTC" : "No open POs"}
        />
        <Metric
          label="Net Variance"
          value={
            rollup.estimated === 0 && rollup.actual === 0
              ? "$0.00"
              : `${rollup.variance >= 0 ? "+" : ""}${money(rollup.variance)}`
          }
          tone={rollup.estimated === 0 && rollup.actual === 0 ? "default" : overBudget ? "bad" : "good"}
          icon={overBudget ? <TrendingDown className="size-3" /> : <TrendingUp className="size-3" />}
          subtext={
            rollup.estimated > 0
              ? overBudget
                ? `${Math.abs(Math.round(rollup.variancePct))}% over budget`
                : `${Math.abs(Math.round(rollup.variancePct))}% under budget`
              : rollup.actual > 0
                ? "Unbudgeted actuals"
                : "No spend yet"
          }
        />
        <Metric label="Cost to Complete" value={money(rollup.costToComplete)} />
        <Metric
          label="Projected Cost"
          value={money(rollup.projectedCost)}
          tone={projectedOver ? "bad" : "accent"}
        />
        <Metric
          label="Projected Rem."
          value={`${rollup.projectedRemaining >= 0 ? "+" : ""}${money(rollup.projectedRemaining)}` }
          tone={projectedOver ? "bad" : "good"}
          icon={projectedOver ? <TrendingDown className="size-3" /> : <TrendingUp className="size-3" />}
          subtext={projectedOver ? "Headed over budget" : "On track to complete"}
        />
      </div>

      {/* Secondary R6 Metrics: Revenue, Gross Margin & Cost per SF (if applicable) */}
      {(revenue || actualPerSf) && (
        <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-3 pt-3 border-t border-border/40">
          {revenue && revenue > 0 && (
            <div className="rounded-lg border border-border/40 bg-muted/10 px-3 py-2 flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase text-muted-foreground">Contract Revenue</span>
              <span className="font-mono text-xs font-bold text-foreground">{money(revenue)}</span>
            </div>
          )}
          {grossMargin !== null && grossMarginPct !== null && (
            <div className="rounded-lg border border-border/40 bg-muted/10 px-3 py-2 flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase text-muted-foreground">Gross Margin</span>
              <span className={`font-mono text-xs font-bold ${grossMarginPct >= 15 ? "text-emerald-500" : "text-amber-500"}`}>
                {money(grossMargin)} ({grossMarginPct.toFixed(1)}%)
              </span>
            </div>
          )}
          {actualPerSf !== null && (
            <div className="rounded-lg border border-border/40 bg-muted/10 px-3 py-2 flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase text-muted-foreground">Cost per SF</span>
              <span className="font-mono text-xs font-bold text-foreground">
                ${actualPerSf} / SF {estPerSf ? `(est $${estPerSf})` : ""}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Spend & Variance Bar */}
      <div className="mt-4">
        <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            className={`absolute inset-y-0 left-0 ${projectedOver ? "bg-destructive/30" : "bg-primary/30"}`}
            style={{ width: `${projectedPct}%` }}
          />
          <div
            className={`absolute inset-y-0 left-0 ${overBudget ? "bg-destructive" : "bg-primary"}`}
            style={{ width: `${spentPct}%` }}
          />
        </div>
        <div className="mt-2 flex flex-wrap justify-between items-center gap-1 font-mono text-[11px] text-muted-foreground">
          <span>
            {rollup.estimated > 0
              ? `${Math.round((rollup.actual / rollup.estimated) * 100)}% of baseline budget spent (${formatUSD(rollup.actual, { decimals: 0 })} of ${formatUSD(rollup.estimated, { decimals: 0 })})`
              : "Baseline budget initialized"}
          </span>
          <div className="flex items-center gap-2">
            <span className={overBudget ? "text-destructive font-semibold" : "text-emerald-500 font-semibold"}>
              {overBudget
                ? `-${formatUSD(Math.abs(rollup.variance), { decimals: 2 })} over budget`
                : `+${formatUSD(rollup.variance, { decimals: 2 })} under budget`}
            </span>
            <span className="text-muted-foreground/60">·</span>
            <span className={projectedOver ? "text-destructive/80" : "text-emerald-600/80"}>
              {projectedOver
                ? `-${formatUSD(Math.abs(rollup.projectedRemaining), { decimals: 2 })} projected over`
                : `+${formatUSD(rollup.projectedRemaining, { decimals: 2 })} projected under`}
            </span>
          </div>
        </div>
      </div>
      </>
      )}
    </div>
  );
}

function Metric({
  label,
  value,
  tone = "default",
  icon,
  subtext,
}: {
  label: string;
  value: string;
  tone?: "default" | "accent" | "good" | "bad";
  icon?: React.ReactNode;
  subtext?: string;
}) {
  const toneClass =
    tone === "bad"
      ? "text-destructive"
      : tone === "good"
        ? "text-emerald-500"
        : tone === "accent"
          ? "text-primary"
          : "text-foreground";
  return (
    <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2.5 flex flex-col justify-between">
      <p className="mb-1 flex items-center gap-1 font-mono text-[10px] uppercase tracking-widest text-muted-foreground truncate">
        {icon}
        {label}
      </p>
      <p className={`font-display text-lg font-extrabold leading-none tabular-nums ${toneClass} my-0.5`}>
        {value}
      </p>
      {subtext && (
        <p className="text-[10px] font-mono text-muted-foreground truncate mt-1">
          {subtext}
        </p>
      )}
    </div>
  );
}

