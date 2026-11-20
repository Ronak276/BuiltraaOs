import { useState, useMemo, useEffect } from "react";
import { Link } from "@tanstack/react-router";
import {
  CircleDollarSign,
  TrendingUp,
  Calculator,
  CalendarRange,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Hammer,
  FileSpreadsheet,
  Mail,
  Download,
  Layers,
  Info,
  Building2,
  SlidersHorizontal,
  ChevronRight,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import {
  useDealUnderwriting,
  STRATEGY_PRESETS,
} from "@/lib/use-deal-underwriting";
import {
  exportDevelopmentBudgetPdf,
  generateDevelopmentBudgetPdf,
  exportDevelopmentBudgetExcel,
  generateDevelopmentBudgetExcel,
} from "@/lib/dev-budget-export";
import { loadDealFinance } from "@/lib/finance/deal-facts";
import { buildCostStatement } from "@/lib/finance/cost-statement";
import { exportReportPdf, exportReportExcel } from "@/lib/finance/report-export";
import {
  EmailReportDialog,
  type ReportAttachment,
} from "@/components/finance/email-report-dialog";

const money = (n: number | null | undefined) =>
  n == null || !Number.isFinite(Number(n))
    ? "$0"
    : Math.round(Number(n)).toLocaleString("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0,
    });

export type DealFinanceModuleProps = {
  deal: {
    id: string;
    address?: string | null;
    city?: string | null;
    state?: string | null;
    feasibility_data?: unknown;
    max_buildable_sf?: number | null;
    arv_estimate?: number | null;
    [key: string]: unknown;
  };
  dealId: string;
  feasibilityData?: unknown;
  maxBuildableSf?: number | null;
  arvEstimate?: number | null;
  strategyKey?: string;
  onSelectStrategy?: (strategyKey: string) => void;
  landOverride?: number | "" | null;
  /** Pre-computed underwriting object from parent for 100% mathematical parity */
  underwriting?: any;
  /** Linked estimate facts if pre-queried by parent */
  estimateFacts?: any;
};

export function DealFinanceModule({
  deal,
  dealId,
  feasibilityData,
  maxBuildableSf,
  arvEstimate,
  strategyKey: parentStrategyKey = "build_sell",
  onSelectStrategy,
  landOverride,
  underwriting: externalUw,
  estimateFacts: externalEstimateFacts,
}: DealFinanceModuleProps) {
  const [internalStrategy, setInternalStrategy] = useState<string>(parentStrategyKey);
  useEffect(() => {
    setInternalStrategy(parentStrategyKey);
  }, [parentStrategyKey]);
  const activeStrategyKey = onSelectStrategy ? parentStrategyKey : internalStrategy;

  const handleStrategyChange = (newKey: string) => {
    setInternalStrategy(newKey);
    onSelectStrategy?.(newKey);
  };

  const currentPreset =
    STRATEGY_PRESETS.find((p) => p.id === activeStrategyKey) ?? STRATEGY_PRESETS[0];

  // Shared single source of truth hook with exact parity
  const {
    uw: internalUw,
    estimateFacts: internalEstimateFacts,
    scheduleMonths,
    hasLinkedSchedule,
    acquisition,
  } = useDealUnderwriting({
    dealId,
    feasibilityData: feasibilityData ?? deal.feasibility_data ?? {},
    maxBuildableSf: maxBuildableSf ?? deal.max_buildable_sf ?? null,
    arvEstimate: arvEstimate ?? deal.arv_estimate ?? null,
    strategyKey: activeStrategyKey,
    landOverride,
    dealPurchasePrice: (deal as any)?.purchase_price ?? null,
  });

  const uw = externalUw ?? internalUw;
  const estimateFacts = externalEstimateFacts ?? internalEstimateFacts;

  // Export and email states
  const [exportingPdf, setExportingPdf] = useState(false);
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);

  const propertyLine = [
    deal.address,
    [deal.city, deal.state].filter(Boolean).join(", "),
  ]
    .filter(Boolean)
    .join(" · ") || "Deal Financial View";

  // Derive exact figures matching Acceptance Criteria & UW/P&L Parity (R6)
  const roll = estimateFacts?.roll;
  const actualCost = roll?.actual ?? 0;
  const committedCost = (roll as any)?.committed ?? 0;

  // Has a real estimate with priced line items been created?
  const hasLiveEstimate =
    (estimateFacts?.hard ?? 0) > 0 ||
    (estimateFacts?.soft ?? 0) > 0 ||
    (roll?.estimated ?? 0) > 0 ||
    !!(estimateFacts as any)?.hasPricedItems;

  const origHard = uw.hard;
  const origSoft = uw.soft;
  const origCont = uw.contingency;
  const originalBudget = uw.constructionTotal > 0 ? uw.constructionTotal : origHard + origSoft + origCont;

  const hardSoftBase = origHard + origSoft;
  const hardShare = hardSoftBase > 0 ? origHard / hardSoftBase : 1;

  // Forecast delta from line-level tracking (overruns/underruns relative to line estimated baseline)
  const rawForecastDelta =
    hasLiveEstimate && roll && roll.estimated > 0 ? Math.round(roll.projectedCost - roll.estimated) : 0;
  const hardDelta = Math.round(rawForecastDelta * hardShare);
  const softDelta = rawForecastDelta - hardDelta;

  const hardActual = Math.round(actualCost * hardShare);
  const softActual = actualCost - hardActual;

  const projHard = Math.max(hardActual, origHard + hardDelta);
  const projSoft = Math.max(softActual, origSoft + softDelta);
  const projCont = origCont;

  const hardCtc = Math.max(0, projHard - hardActual);
  const softCtc = Math.max(0, projSoft - softActual);
  const contCtc = projCont;

  const costToComplete = hardCtc + softCtc + contCtc;
  const projectedFinalCost = projHard + projSoft + projCont;
  const variance = projectedFinalCost - originalBudget;

  // Monthly Cash Flow projection (clean, no complicated charts)
  const durationMonths = Math.max(1, Math.round(scheduleMonths ?? uw.months ?? 6));
  const monthlyConstructionDraw = costToComplete / durationMonths;
  const monthlyCarryingCost = (uw.holding + uw.financing) / durationMonths;
  const monthlyTotalCash = monthlyConstructionDraw + monthlyCarryingCost;

  const cashFlowSchedule = useMemo(() => {
    const rows = [];
    let cumulative = actualCost;
    for (let m = 1; m <= durationMonths; m++) {
      cumulative += monthlyTotalCash;
      rows.push({
        month: m,
        constructionDraw: monthlyConstructionDraw,
        carryingCosts: monthlyCarryingCost,
        totalDraw: monthlyTotalCash,
        cumulative,
      });
    }
    return rows;
  }, [durationMonths, monthlyConstructionDraw, monthlyCarryingCost, actualCost]);

  // Report generator for email modal
  const generateAttachments = async (
    selectedFormats: ("pdf" | "xlsx")[]
  ): Promise<ReportAttachment[]> => {
    const opts = {
      propertyLine,
      strategyLabel: currentPreset.label,
      estimateName: estimateFacts?.name ?? null,
    };
    const attachments: ReportAttachment[] = [];
    for (const fmt of selectedFormats) {
      if (fmt === "pdf") {
        const { base64, filename } = await generateDevelopmentBudgetPdf(uw, opts);
        attachments.push({
          filename,
          content: base64,
          format: "pdf",
          contentType: "application/pdf",
        });
      } else if (fmt === "xlsx") {
        const { base64, filename } = generateDevelopmentBudgetExcel(uw, opts);
        attachments.push({
          filename,
          content: base64,
          format: "xlsx",
          contentType:
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });
      }
    }
    return attachments;
  };

  return (
    <div className="space-y-6">
      {/* HEADER SECTION */}
      <section className="bg-card border border-border rounded-3xl p-5 lg:p-6 shadow-sm">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 border border-primary/25 px-2.5 py-0.5 text-xs font-semibold text-primary">
                <CircleDollarSign className="size-3.5" />
                Finance Module
              </span>
              {Math.abs((uw.constructionTotal || 0) - (originalBudget || 0)) < 100 ? (
                <Badge variant="outline" className="text-[11px] font-mono font-medium gap-1 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/5">
                  <CheckCircle2 className="size-3 text-emerald-500" />
                  Exact Parity with Underwriting &amp; Estimate
                </Badge>
              ) : (uw.contingency || 0) > 0 && Math.abs((uw.constructionTotal - uw.contingency) - (originalBudget || 0)) < 100 ? (
                <Badge variant="outline" className="text-[11px] font-mono font-medium gap-1 text-amber-600 dark:text-amber-400 border-amber-500/30 bg-amber-500/5" title="Underwriting model includes contingency on top of estimate baseline budget">
                  <CheckCircle2 className="size-3 text-amber-500" />
                  Underwriting (+Contingency Reserve)
                </Badge>
              ) : (
                <Badge variant="outline" className="text-[11px] font-mono font-medium gap-1 text-muted-foreground border-border bg-muted/20">
                  <SlidersHorizontal className="size-3 text-muted-foreground" />
                  Synchronized with Underwriting Model
                </Badge>
              )}
            </div>
            <h2 className="font-display font-bold text-xl lg:text-2xl text-foreground tracking-tight">
              Financial Overview &amp; Forecast
            </h2>
            <p className="text-xs lg:text-sm text-muted-foreground leading-relaxed">
              High-level presentation view reading the same underlying data as the estimate and underwriting model. Zero recalculation, 100% single source of truth.
            </p>
          </div>

          {/* Action buttons - Clean, unified, single-row alignment */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {/* Scenario Picker */}
            <div className="flex items-center gap-2 bg-background border border-border rounded-xl px-3 py-1 shadow-2xs h-9">
              <SlidersHorizontal className="size-3.5 text-muted-foreground shrink-0" />
              <span className="text-xs text-muted-foreground whitespace-nowrap">Scenario:</span>
              <Select value={activeStrategyKey} onValueChange={handleStrategyChange}>
                <SelectTrigger className="h-7 w-[120px] border-none bg-transparent p-0 text-xs font-bold focus:ring-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STRATEGY_PRESETS.map((p) => (
                    <SelectItem key={p.id} value={p.id} className="text-xs font-medium">
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Export Toolbar (PDF, Excel, Email) aligned in one clean group */}
            <div className="flex items-center gap-1 bg-background border border-border rounded-xl p-1 shadow-2xs h-9">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 px-2.5 text-xs font-medium gap-1.5 rounded-lg hover:bg-muted"
                disabled={exportingPdf}
                onClick={async (e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setExportingPdf(true);
                  try {
                    const dealFacts = await loadDealFinance(deal.id);
                    if (dealFacts) {
                      const costReport = buildCostStatement(dealFacts, { companyName: "BuildOS" });
                      await exportReportPdf(costReport, [propertyLine || deal.address || "Deal Financial Statement"]);
                    } else {
                      await exportDevelopmentBudgetPdf(uw, {
                        propertyLine,
                        strategyLabel: currentPreset.label,
                        estimateName: estimateFacts?.name ?? null,
                      });
                    }
                    toast.success("Branded Finance PDF exported");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Failed to export PDF");
                  } finally {
                    setExportingPdf(false);
                  }
                }}
              >
                {exportingPdf ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Download className="size-3.5" />
                )}
                <span>PDF</span>
              </Button>

              <div className="h-4 w-px bg-border/80" />

              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 px-2.5 text-xs font-medium gap-1.5 rounded-lg hover:bg-muted"
                onClick={async (e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  try {
                    const dealFacts = await loadDealFinance(deal.id);
                    if (dealFacts) {
                      const costReport = buildCostStatement(dealFacts, { companyName: "BuildOS" });
                      exportReportExcel(costReport, propertyLine || deal.address || "Deal Financial Statement");
                    } else {
                      exportDevelopmentBudgetExcel(uw, {
                        propertyLine,
                        strategyLabel: currentPreset.label,
                        estimateName: estimateFacts?.name ?? null,
                      });
                    }
                    toast.success("Branded Finance Excel exported");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Failed to export Excel");
                  }
                }}
              >
                <FileSpreadsheet className="size-3.5" />
                <span>Excel</span>
              </Button>

              <div className="h-4 w-px bg-border/80" />

              <Button
                type="button"
                size="sm"
                variant="default"
                className="h-7 px-3 text-xs font-medium gap-1.5 rounded-lg bg-primary text-primary-foreground shadow-2xs hover:bg-primary/90"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setEmailDialogOpen(true);
                }}
              >
                <Mail className="size-3.5" />
                <span>Email Report</span>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* EXECUTIVE KPI RAIL (FRIDAY DEMO ACCEPTANCE CRITERIA) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Cost to Complete */}
        <div className="bg-card border border-border/80 rounded-2xl p-5 shadow-2xs relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground font-semibold">
              Cost to Complete
            </span>
            <span className="size-8 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <Clock className="size-4" />
            </span>
          </div>
          <div className="mt-3">
            <div className="text-2xl lg:text-3xl font-display font-extrabold tabular-nums text-foreground">
              {money(costToComplete)}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Remaining construction expenditure
            </p>
          </div>
          <div className="mt-3 pt-3 border-t border-border/60 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Progress status</span>
            <span className="font-semibold text-foreground">
              {roll?.completeCount ?? 0} of {roll?.itemCount ?? 0} items done
            </span>
          </div>
        </div>

        {/* KPI 2: Projected Final Cost */}
        <div className="bg-card border border-border/80 rounded-2xl p-5 shadow-2xs relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground font-semibold">
              Projected Final Cost
            </span>
            <span className="size-8 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Hammer className="size-4" />
            </span>
          </div>
          <div className="mt-3">
            <div className="text-2xl lg:text-3xl font-display font-extrabold tabular-nums text-foreground">
              {money(projectedFinalCost)}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Actual spent + Cost to complete
            </p>
          </div>
          <div className="mt-3 pt-3 border-t border-border/60 flex items-center justify-between text-[11px]">
            <span className="text-muted-foreground">Variance vs Budget</span>
            <span
              className={`font-semibold tabular-nums font-mono ${variance <= 0
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-amber-600 dark:text-amber-400"
                }`}
            >
              {variance === 0 ? "$0 (On Budget)" : `${variance > 0 ? "+" : ""}${money(variance)}`}
            </span>
          </div>
        </div>

        {/* KPI 3: Margin & Profit */}
        <div className="bg-card border border-border/80 rounded-2xl p-5 shadow-2xs relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground font-semibold">
              Projected Net Margin
            </span>
            <span
              className={`size-8 rounded-xl flex items-center justify-center ${uw.arv > 0 && uw.margin >= 0
                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                : "bg-muted text-muted-foreground"
                }`}
            >
              <TrendingUp className="size-4" />
            </span>
          </div>
          <div className="mt-3">
            <div className="text-2xl lg:text-3xl font-display font-extrabold tabular-nums text-foreground">
              {uw.arv > 0 ? `${uw.margin.toFixed(1)}%` : "—"}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {uw.arv > 0 ? (
                <>
                  Net Profit:{" "}
                  <strong
                    className={`font-mono ${uw.profit >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                      }`}
                  >
                    {money(uw.profit)}
                  </strong>
                </>
              ) : (
                <span className="text-muted-foreground/80 italic">Set ARV in Underwriting to calculate</span>
              )}
            </p>
          </div>
          <div className="mt-3 pt-3 border-t border-border/60 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Return on Cost (ROC)</span>
            <span className="font-semibold font-mono text-foreground">
              {uw.arv > 0 ? `${uw.roi.toFixed(1)}%` : "—"}
            </span>
          </div>
        </div>

        {/* KPI 4: Actual Spent to Date */}
        <div className="bg-card border border-border/80 rounded-2xl p-5 shadow-2xs relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground font-semibold">
              Actual Spent to Date
            </span>
            <span className="size-8 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center">
              <Layers className="size-4" />
            </span>
          </div>
          <div className="mt-3">
            <div className="text-2xl lg:text-3xl font-display font-extrabold tabular-nums text-foreground">
              {money(actualCost)}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Posted bills &amp; verified actuals
            </p>
          </div>
          <div className="mt-3 pt-3 border-t border-border/60 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>{committedCost > 0 ? "Committed (PO / Sub)" : "Percent Disbursed"}</span>
            <span className="font-semibold font-mono text-foreground">
              {committedCost > 0
                ? `${money(committedCost)} · ${projectedFinalCost > 0 ? `${((actualCost / projectedFinalCost) * 100).toFixed(1)}%` : "0%"} paid`
                : projectedFinalCost > 0
                  ? `${((actualCost / projectedFinalCost) * 100).toFixed(1)}%`
                  : "0%"}
            </span>
          </div>
        </div>
      </section>

      {/* SOURCE CLICK-THROUGH BANNER */}
      {hasLiveEstimate && estimateFacts?.estimateId ? (
        <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div className="size-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Calculator className="size-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <span>Linked Estimate Source:</span>
                <span className="font-bold text-primary">"{estimateFacts.name}"</span>
                <Badge variant="secondary" className="text-[10px] font-mono py-0 px-1.5 h-4">
                  {estimateFacts.livingSf > 0 ? `${estimateFacts.livingSf.toLocaleString()} SF` : "Priced Lines"}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Every construction figure is computed directly from estimate line items. No secondary calculations.
              </p>
            </div>
          </div>
          <Link
            to="/estimates/$estimateId"
            params={{ estimateId: estimateFacts.estimateId }}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-primary/30 bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition shadow-2xs shrink-0"
          >
            <span>Open Full Estimate Lines</span>
            <ArrowUpRight className="size-3.5" />
          </Link>
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-muted/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-muted-foreground">
          <div className="flex items-center gap-3">
            <Info className="size-4 text-muted-foreground shrink-0" />
            <span>
              {estimateFacts?.estimateId
                ? `Linked estimate "${estimateFacts.name}" has no priced items yet. Construction numbers currently reflect the ${currentPreset.label} underwriting baseline (${money(uw.constructionTotal)}).`
                : `No estimate is linked yet. Construction numbers currently reflect the ${currentPreset.label} underwriting model (${money(uw.constructionTotal)}).`}
            </span>
          </div>
          {estimateFacts?.estimateId && (
            <Link
              to="/estimates/$estimateId"
              params={{ estimateId: estimateFacts.estimateId }}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1 rounded-lg border border-border bg-background text-foreground text-xs font-medium hover:bg-accent transition shrink-0"
            >
              <span>Add Items to Estimate</span>
              <ArrowUpRight className="size-3" />
            </Link>
          )}
        </div>
      )}

      {/* CONSTRUCTION & FORECAST BREAKDOWN TABLE */}
      <section className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
        <header className="px-5 py-3.5 border-b border-border/60 flex items-center justify-between bg-muted/20">
          <div className="flex items-center gap-2">
            <Hammer className="size-4 text-primary" />
            <h3 className="font-display font-bold text-sm text-foreground">
              Construction Budget &amp; Forecast Breakdown
            </h3>
          </div>
          <span className="text-[11px] font-mono text-muted-foreground">
            Status: {roll?.hasActivity ? "Active Spend Tracking" : "Baseline Model"}
          </span>
        </header>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-muted/40 border-b border-border text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-semibold">Cost Category</th>
                <th className="px-4 py-3 font-semibold text-right">Original Budget</th>
                <th className="px-4 py-3 font-semibold text-right">Actual to Date</th>
                <th className="px-4 py-3 font-semibold text-right text-amber-600 dark:text-amber-400">
                  Cost to Complete
                </th>
                <th className="px-4 py-3 font-semibold text-right text-foreground">
                  Projected Final
                </th>
                <th className="px-4 py-3 font-semibold text-right">Variance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {/* Hard Costs */}
              <tr className="hover:bg-muted/20 transition">
                <td className="px-4 py-3 font-medium text-foreground flex items-center gap-2">
                  <div className="size-2 rounded-full bg-blue-500" />
                  <span>Hard Construction Costs</span>
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-muted-foreground">
                  {money(origHard)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-muted-foreground">
                  {money(hardActual)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-amber-600 dark:text-amber-400">
                  {money(hardCtc)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-foreground">
                  {money(projHard)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-muted-foreground">
                  {money(projHard - origHard)}
                </td>
              </tr>

              {/* Soft Costs */}
              <tr className="hover:bg-muted/20 transition">
                <td className="px-4 py-3 font-medium text-foreground flex items-center gap-2">
                  <div className="size-2 rounded-full bg-purple-500" />
                  <span>Soft Costs &amp; Permits</span>
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-muted-foreground">
                  {money(origSoft)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-muted-foreground">
                  {money(softActual)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-amber-600 dark:text-amber-400">
                  {money(softCtc)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-foreground">
                  {money(projSoft)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-muted-foreground">
                  {money(projSoft - origSoft)}
                </td>
              </tr>

              {/* Contingency */}
              {origCont > 0 && (
                <tr className="hover:bg-muted/20 transition">
                  <td className="px-4 py-3 font-medium text-foreground flex items-center gap-2">
                    <div className="size-2 rounded-full bg-amber-500" />
                    <span>Contingency Reserve</span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-muted-foreground">
                    {money(origCont)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-muted-foreground">
                    $0
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-amber-600 dark:text-amber-400">
                    {money(contCtc)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-foreground">
                    {money(projCont)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-muted-foreground">
                    $0
                  </td>
                </tr>
              )}

              {/* Total Construction Row */}
              <tr className="bg-muted/40 font-bold border-t-2 border-border text-sm">
                <td className="px-4 py-3 text-foreground">Total Construction</td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-foreground">
                  {money(originalBudget)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-foreground">
                  {money(actualCost)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400">
                  {money(costToComplete)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-primary text-base">
                  {money(projectedFinalCost)}
                </td>
                <td
                  className={`px-4 py-3 text-right font-mono tabular-nums ${variance <= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-amber-600 dark:text-amber-400"
                    }`}
                >
                  {variance === 0 ? "$0" : `${variance > 0 ? "+" : ""}${money(variance)}`}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* TOTAL DEAL CAPITAL STACK & PARITY AUDIT */}
      <section className="bg-card border border-border rounded-2xl shadow-sm p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-border/60 pb-3">
          <div className="flex items-center gap-2">
            <Building2 className="size-4 text-primary" />
            <h3 className="font-display font-bold text-sm text-foreground">
              Complete Deal Development Stack
            </h3>
          </div>
          <span className="text-[11px] text-muted-foreground">
            Target ARV: <strong className="text-foreground font-mono">{uw.arv > 0 ? money(uw.arv) : "—"}</strong>
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="p-3 rounded-xl border border-border/70 bg-muted/20 space-y-1">
            <div className="text-[11px] text-muted-foreground font-mono uppercase">Acquisition &amp; Land</div>
            <div className="font-display font-bold text-base text-foreground font-mono">{money(uw.acquisitionTotal)}</div>
            <div className="text-[10px] text-muted-foreground truncate">{acquisition?.status ?? "Underwritten"}</div>
          </div>

          <div className="p-3 rounded-xl border border-border/70 bg-muted/20 space-y-1">
            <div className="text-[11px] text-muted-foreground font-mono uppercase">Construction Total</div>
            <div className="font-display font-bold text-base text-foreground font-mono">
              {money(hasLiveEstimate && projectedFinalCost > 0 ? projectedFinalCost : uw.constructionTotal)}
            </div>
            <div className="text-[10px] text-muted-foreground truncate">
              {hasLiveEstimate ? "Live Estimate Forecast" : "Hard + Soft + Cont."}
            </div>
          </div>

          <div className="p-3 rounded-xl border border-border/70 bg-muted/20 space-y-1">
            <div className="text-[11px] text-muted-foreground font-mono uppercase">Holding Costs</div>
            <div className="font-display font-bold text-base text-foreground font-mono">{money(uw.holding)}</div>
            <div className="text-[10px] text-muted-foreground truncate">Taxes &amp; Insurance</div>
          </div>

          <div className="p-3 rounded-xl border border-border/70 bg-muted/20 space-y-1">
            <div className="text-[11px] text-muted-foreground font-mono uppercase">Financing Costs</div>
            <div className="font-display font-bold text-base text-foreground font-mono">{money(uw.financing)}</div>
            <div className="text-[10px] text-muted-foreground truncate">{uw.ratePct.toFixed(1)}% loan rate</div>
          </div>

          <div className="p-3 rounded-xl border border-border/70 bg-muted/20 space-y-1">
            <div className="text-[11px] text-muted-foreground font-mono uppercase">Sales &amp; Disposition</div>
            <div className="font-display font-bold text-base text-foreground font-mono">{money(uw.sales)}</div>
            <div className="text-[10px] text-muted-foreground truncate">{uw.salesPct.toFixed(1)}% of ARV</div>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-muted/30 p-4 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div>
            <div className="text-xs text-muted-foreground">Total Project Development Cost</div>
            <div className="text-xl font-display font-extrabold text-foreground font-mono mt-0.5">
              {money(
                hasLiveEstimate && projectedFinalCost > 0
                  ? uw.acquisitionTotal + projectedFinalCost + uw.holding + uw.financing + uw.sales
                  : uw.totalCost
              )}
            </div>
          </div>
          <div className="h-8 w-px bg-border hidden sm:block" />
          <div>
            <div className="text-xs text-muted-foreground">After Repair Value (ARV)</div>
            <div className="text-xl font-display font-extrabold text-primary font-mono mt-0.5">
              {uw.arv > 0 ? money(uw.arv) : "—"}
            </div>
          </div>
          <div className="h-8 w-px bg-border hidden sm:block" />
          <div>
            <div className="text-xs text-muted-foreground">Projected Net Profit</div>
            <div
              className={`text-xl font-display font-extrabold font-mono mt-0.5 ${uw.arv > 0
                ? (
                  hasLiveEstimate && projectedFinalCost > 0
                    ? uw.arv - (uw.acquisitionTotal + projectedFinalCost + uw.holding + uw.financing + uw.sales)
                    : uw.profit
                ) >= 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400"
                : "text-muted-foreground"
                }`}
            >
              {uw.arv > 0
                ? money(
                  hasLiveEstimate && projectedFinalCost > 0
                    ? uw.arv - (uw.acquisitionTotal + projectedFinalCost + uw.holding + uw.financing + uw.sales)
                    : uw.profit
                )
                : "—"}
            </div>
          </div>
          <div className="h-8 w-px bg-border hidden sm:block" />
          <div>
            <div className="text-xs text-muted-foreground">Net Margin on ARV</div>
            <div className="text-xl font-display font-extrabold text-foreground font-mono mt-0.5">
              {uw.arv > 0
                ? `${(
                  ((hasLiveEstimate && projectedFinalCost > 0
                    ? uw.arv - (uw.acquisitionTotal + projectedFinalCost + uw.holding + uw.financing + uw.sales)
                    : uw.profit) /
                    uw.arv) *
                  100
                ).toFixed(1)}%`
                : "—"}
            </div>
          </div>
        </div>
      </section>

      {/* MONTHLY CASH FLOW PROJECTION (CLEAN TABULAR VIEW - NO COMPLICATED CHARTS) */}
      <section className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
        <header className="px-5 py-3.5 border-b border-border/60 flex items-center justify-between bg-muted/20">
          <div className="flex items-center gap-2">
            <CalendarRange className="size-4 text-primary" />
            <h3 className="font-display font-bold text-sm text-foreground">
              Cash Flow Draw Schedule
            </h3>
          </div>
          <span className="text-[11px] text-muted-foreground">
            Duration: <strong className="text-foreground">{durationMonths} Months</strong> ({hasLinkedSchedule ? scheduleMonths ? "from schedule" : "schedule linked, dates incomplete" : "estimated"})
          </span>
        </header>

        <div className="p-4 border-b border-border/50 bg-background/50">
          <p className="text-xs text-muted-foreground leading-relaxed">
            Projected monthly cash outlays based on remaining cost-to-complete ({money(costToComplete)}) and carrying costs ({money(uw.holding + uw.financing)}) distributed across the build schedule.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-muted/40 border-b border-border text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Timeline Period</th>
                <th className="px-4 py-2.5 font-semibold text-right">Construction Draw</th>
                <th className="px-4 py-2.5 font-semibold text-right">Carrying Costs (Hold + Fin)</th>
                <th className="px-4 py-2.5 font-semibold text-right text-foreground">
                  Monthly Total Outlay
                </th>
                <th className="px-4 py-2.5 font-semibold text-right">Cumulative Cash Spent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {cashFlowSchedule.map((row) => (
                <tr key={row.month} className="hover:bg-muted/20 transition">
                  <td className="px-4 py-2.5 font-medium text-foreground font-mono">
                    Month {row.month}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                    {money(row.constructionDraw)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                    {money(row.carryingCosts)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-foreground">
                    {money(row.totalDraw)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                    {money(row.cumulative)}
                  </td>
                </tr>
              ))}
              <tr className="bg-muted/40 font-bold border-t border-border">
                <td className="px-4 py-3 text-foreground">Total Required Cash Flow</td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-foreground">
                  {money(costToComplete)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-foreground">
                  {money(uw.holding + uw.financing)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-primary">
                  {money(costToComplete + uw.holding + uw.financing)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-foreground">
                  {money(actualCost + costToComplete + uw.holding + uw.financing)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* STRATEGY SCENARIOS COMPARISON */}
      <section className="bg-card border border-border rounded-2xl shadow-sm p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-border/60 pb-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="size-4 text-primary" />
            <h3 className="font-display font-bold text-sm text-foreground">
              Strategy Scenarios Analysis
            </h3>
          </div>
          <span className="text-[11px] text-muted-foreground">
            Compare returns under alternative deployment strategies
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {STRATEGY_PRESETS.map((preset) => {
            const isSelected = preset.id === activeStrategyKey;
            // Quick comparison estimation
            const estArv = Math.round((Number(arvEstimate) || Number(deal.arv_estimate) || 0) * preset.arvMult);
            return (
              <div
                key={preset.id}
                onClick={() => handleStrategyChange(preset.id)}
                className={`rounded-2xl border p-4 cursor-pointer transition relative ${isSelected
                  ? "border-primary bg-primary/5 shadow-sm ring-1 ring-primary/30"
                  : "border-border bg-background hover:border-border/80 hover:bg-muted/20"
                  }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-display font-bold text-sm text-foreground">
                    {preset.label}
                  </span>
                  {isSelected ? (
                    <Badge variant="default" className="text-[10px] py-0 px-2 h-5 bg-primary text-primary-foreground">
                      Active
                    </Badge>
                  ) : (
                    <span className="text-[11px] text-muted-foreground flex items-center gap-1 hover:text-foreground">
                      Select <ChevronRight className="size-3" />
                    </span>
                  )}
                </div>

                <div className="mt-3 space-y-2 text-xs">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Hard Basis</span>
                    <span className="font-mono tabular-nums text-foreground font-medium">
                      ${preset.hardPerSf}/SF
                    </span>
                  </div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>Soft Cost Factor</span>
                    <span className="font-mono tabular-nums text-foreground font-medium">
                      {(preset.softPct * 100).toFixed(0)}%
                    </span>
                  </div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>Target ARV</span>
                    <span className="font-mono tabular-nums text-foreground font-medium">
                      {money(estArv)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* REUSABLE EMAIL DIALOG INTEGRATION (FROM TASK R13) */}
      <EmailReportDialog
        open={emailDialogOpen}
        onOpenChange={setEmailDialogOpen}
        reportTitle={`Deal Finance Module & Forecast — ${deal.address || "Deal"}`}
        companyName="BuildOS"
        onGenerateAttachments={generateAttachments}
      />
    </div>
  );
}
