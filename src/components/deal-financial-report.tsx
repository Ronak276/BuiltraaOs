import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { rollupCosting, type CostingItem } from "@/lib/estimate-costing";
import { ASSUMPTIONS, computeDealBudget, monthsBetween } from "@/lib/deal-budget";
import { BarChart3, Hammer, Home, Clock, Landmark, Tag } from "lucide-react";

const money = (n: number) =>
  n === 0
    ? "$0"
    : n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export function DealFinancialReport({
  dealId,
  arv,
  fallbackConstruction,
}: {
  dealId: string;
  /** ARV from the underwriting panel (deal-level input). */
  arv: number;
  /** Modeled construction cost used when no estimate exists yet. */
  fallbackConstruction: number;
}) {
  const { data: acquisition } = useQuery({
    queryKey: ["deal_acquisition", "report", dealId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deal_acquisition")
        .select("purchase_price, commission_fees, other_acquisition_costs")
        .eq("deal_id", dealId)
        .maybeSingle();
      if (error) throw error;
      return data as {
        purchase_price: number | null;
        commission_fees: number | null;
        other_acquisition_costs: number | null;
      } | null;
    },
  });

  const { data: estimateRollup } = useQuery({
    queryKey: ["deal_report_estimate", dealId],
    queryFn: async () => {
      const { data: est, error: estErr } = await supabase
        .from("estimates")
        .select("id, name")
        .eq("deal_id", dealId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (estErr) throw estErr;
      if (!est) return null;

      const { data: items, error: itemsErr } = await supabase
        .from("estimate_items")
        .select("id, quantity, unit_cost, actual_cost, cost_to_complete, is_complete")
        .eq("estimate_id", est.id);
      if (itemsErr) throw itemsErr;

      const roll = rollupCosting((items ?? []) as CostingItem[]);
      return { estimateId: est.id as string, name: est.name as string, roll };
    },
  });

  const { data: scheduleSpan } = useQuery({
    queryKey: ["deal_report_schedule", dealId],
    queryFn: async () => {
      const { data: sched, error: schedErr } = await supabase
        .from("schedules")
        .select("id, start_date")
        .eq("deal_id", dealId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (schedErr) throw schedErr;
      if (!sched) return null;

      const { data: tasks, error: taskErr } = await supabase
        .from("schedule_tasks")
        .select("start_date, end_date")
        .eq("schedule_id", sched.id);
      if (taskErr) throw taskErr;

      const starts = (tasks ?? []).map((t) => t.start_date).filter(Boolean).sort();
      const ends = (tasks ?? []).map((t) => t.end_date).filter(Boolean).sort();
      const start = (starts[0] as string | undefined) ?? (sched.start_date as string | null);
      const end = (ends[ends.length - 1] as string | undefined) ?? null;
      return { months: monthsBetween(start ?? null, end), taskCount: (tasks ?? []).length };
    },
  });

  const report = useMemo(() => {
    const purchase = Number(acquisition?.purchase_price ?? 0) || 0;
    const acqExtras =
      (Number(acquisition?.commission_fees ?? 0) || 0) +
      (Number(acquisition?.other_acquisition_costs ?? 0) || 0);

    const construction = estimateRollup
      ? estimateRollup.roll.projectedCost || estimateRollup.roll.estimated
      : fallbackConstruction;
    const constructionSource = estimateRollup
      ? `From estimate "${estimateRollup.name}"`
      : "Modeled from buildable SF (no estimate yet)";

    const months = scheduleSpan?.months ?? ASSUMPTIONS.defaultMonths;
    const monthsSource = scheduleSpan?.months
      ? `${months.toFixed(1)} mo from the project schedule`
      : `${ASSUMPTIONS.defaultMonths} mo assumed (no schedule yet)`;

    const budget = computeDealBudget({ purchase, acqExtras, construction, months, arv });
    return { ...budget, constructionSource, monthsSource };
  }, [acquisition, estimateRollup, scheduleSpan, fallbackConstruction, arv]);

  const cards = [
    {
      key: "construction",
      label: "Cost of Construction",
      icon: <Hammer className="size-3.5" />,
      value: report.construction,
      note: report.constructionSource,
    },
    {
      key: "acquisition",
      label: "Acquisition Cost",
      icon: <Home className="size-3.5" />,
      value: report.acquisitionCost,
      note: report.purchase
        ? `${money(report.purchase)} purchase${report.acqExtras ? ` + ${money(report.acqExtras)} fees` : ""}`
        : "Add a purchase price in Acquisition",
    },
    {
      key: "holding",
      label: "Holding Cost",
      icon: <Clock className="size-3.5" />,
      value: report.holding,
      note: `Taxes, insurance & utilities over ${report.months.toFixed(1)} mo`,
    },
    {
      key: "financing",
      label: "Financing Cost",
      icon: <Landmark className="size-3.5" />,
      value: report.financing,
      note: `${money(report.loan)} loan at ${(ASSUMPTIONS.interestRate * 100).toFixed(1)}% + ${(ASSUMPTIONS.loanPointsPct * 100).toFixed(0)} pts`,
    },
    {
      key: "sales",
      label: "Sales Cost",
      icon: <Tag className="size-3.5" />,
      value: report.sales,
      note: `${((ASSUMPTIONS.salesCommissionPct + ASSUMPTIONS.closingCostPct) * 100).toFixed(1)}% of ${money(arv)} ARV`,
    },
  ];

  return (
    <section className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
      <header className="px-5 py-3 border-b border-border/60 flex items-center gap-2 bg-muted/30">
        <BarChart3 className="size-3.5 text-muted-foreground" />
        <h3 className="font-display font-bold text-[11px] uppercase tracking-widest text-foreground/70">
          Deal Financial Summary
        </h3>
      </header>

      <div className="p-4 space-y-4">
        <p className="text-xs text-muted-foreground leading-relaxed">
          Pulled live from this deal card, the linked estimate and the project schedule. Swipe through
          the cards for each cost bucket.
        </p>

        {/* swipeable KPI rail */}
        <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-2 snap-x snap-mandatory">
          {cards.map((c) => (
            <div
              key={c.key}
              className="snap-start shrink-0 w-[210px] rounded-xl border border-border bg-background p-3"
            >
              <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                {c.icon}
                {c.label}
              </div>
              <div className="mt-1.5 font-display font-bold text-xl tabular-nums">{money(Math.round(c.value))}</div>
              <div className="mt-1 text-[11px] text-muted-foreground leading-snug">{c.note}</div>
            </div>
          ))}
        </div>

        {/* totals */}
        <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-2">
          {cards.map((c) => (
            <div key={c.key} className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">{c.label}</span>
              <span className="font-mono tabular-nums">{money(Math.round(c.value))}</span>
            </div>
          ))}
          <div className="flex items-center justify-between border-t border-border/60 pt-2 text-sm font-semibold">
            <span>Total Project Cost</span>
            <span className="font-mono tabular-nums">{money(Math.round(report.totalCost))}</span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">ARV</span>
            <span className="font-mono tabular-nums">{money(Math.round(arv))}</span>
          </div>
          <div className="flex items-center justify-between text-sm font-semibold">
            <span>Projected Profit</span>
            <span
              className={`font-mono tabular-nums ${
                report.profit >= 0 ? "text-emerald-600" : "text-red-500"
              }`}
            >
              {money(Math.round(report.profit))}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Return on cost / margin on ARV</span>
            <span className="font-mono tabular-nums">
              {report.roi.toFixed(1)}% / {report.margin.toFixed(1)}%
            </span>
          </div>
        </div>

        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Timeline: {report.monthsSource}. Holding and financing assume {(ASSUMPTIONS.propertyTaxPct * 100).toFixed(1)}% annual
          property tax, ${ASSUMPTIONS.insuranceMonthly + ASSUMPTIONS.utilitiesMonthly}/mo insurance &amp; utilities, and a{" "}
          {(ASSUMPTIONS.loanToCost * 100).toFixed(0)}% loan-to-cost facility.
        </p>
      </div>
    </section>
  );
}
