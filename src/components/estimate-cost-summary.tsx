import { CheckCircle2, Receipt, TrendingDown, TrendingUp } from "lucide-react";
import { money, type CostingRollup } from "@/lib/estimate-costing";

/**
 * The reporting strip at the top of an estimate: how the job is actually
 * tracking against the estimated cost basis.
 */
export function EstimateCostSummary({ rollup }: { rollup: CostingRollup }) {
  const overBudget = rollup.projectedRemaining < 0;
  const spentPct =
    rollup.estimated > 0 ? Math.min((rollup.actual / rollup.estimated) * 100, 100) : 0;
  const projectedPct =
    rollup.estimated > 0 ? Math.min((rollup.projectedCost / rollup.estimated) * 100, 100) : 0;

  return (
    <div className="print-card rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-sm font-bold uppercase tracking-widest">Cost tracking</h3>
        <div className="flex items-center gap-4 font-mono text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Receipt className="size-3" />
            {rollup.billsCount} bill{rollup.billsCount === 1 ? "" : "s"}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="size-3" />
            {rollup.completeCount}/{rollup.itemCount} complete
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Metric label="Estimated" value={money(rollup.estimated)} />
        <Metric label="Actual cost" value={money(rollup.actual)} />
        <Metric label="Cost to complete" value={money(rollup.costToComplete)} />
        <Metric
          label="Projected cost"
          value={money(rollup.projectedCost)}
          tone={overBudget ? "bad" : "accent"}
        />
        <Metric
          label="Projected budget rem."
          value={money(rollup.projectedRemaining)}
          tone={overBudget ? "bad" : "good"}
          icon={overBudget ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
        />
      </div>

      {/* Spend bar: solid = actual, hatched = projected on top of it. */}
      <div className="mt-4">
        <div className="relative h-2 w-full overflow-hidden rounded-full bg-muted">
          <div
            className={`absolute inset-y-0 left-0 ${overBudget ? "bg-destructive/30" : "bg-accent-yellow/30"}`}
            style={{ width: `${projectedPct}%` }}
          />
          <div
            className={`absolute inset-y-0 left-0 ${overBudget ? "bg-destructive" : "bg-accent-yellow"}`}
            style={{ width: `${spentPct}%` }}
          />
        </div>
        <div className="mt-1.5 flex justify-between font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
          <span>
            {rollup.estimated > 0
              ? `${Math.round((rollup.actual / rollup.estimated) * 100)}% of the estimate spent`
              : "No estimated cost yet"}
          </span>
          <span className={overBudget ? "text-destructive" : "text-emerald-600"}>
            {overBudget
              ? `${money(Math.abs(rollup.projectedRemaining))} projected over`
              : `${money(rollup.projectedRemaining)} projected under`}
          </span>
        </div>
      </div>
    </div>
  );
}

function Metric({
  label,
  value,
  tone = "default",
  icon,
}: {
  label: string;
  value: string;
  tone?: "default" | "accent" | "good" | "bad";
  icon?: React.ReactNode;
}) {
  const toneClass =
    tone === "bad"
      ? "text-destructive"
      : tone === "good"
        ? "text-emerald-600"
        : tone === "accent"
          ? "text-accent-yellow"
          : "text-foreground";
  return (
    <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2.5">
      <p className="mb-1 flex items-center gap-1 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
        {icon}
        {label}
      </p>
      <p className={`font-display text-lg font-extrabold leading-none tabular-nums ${toneClass}`}>
        {value}
      </p>
    </div>
  );
}
