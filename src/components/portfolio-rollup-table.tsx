import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useAllDealFinance } from "@/hooks/use-finance";
import { dealCostLines } from "@/lib/finance/cost-statement";
import { usd, pct } from "@/lib/finance/types";
import {
  TrendingUp,
  ArrowUpRight,
  Download,
  Search,
  Building2,
  Wallet,
  Coins,
  Receipt,
  Hourglass,
  Layers,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";

export type PortfolioRollupTableProps = {
  searchQuery?: string;
  lifecycleFilter?: string;
  onSelectProject?: (dealId: string) => void;
};

export type ProjectPositionRow = {
  id: string;
  address: string;
  cityState: string;
  lifecycle: string;
  status: string;
  totalBudget: number;
  actual: number;
  committed: number;
  costToComplete: number;
  projectedCost: number;
  variance: number;
  arv: number;
  projectedProfit: number;
  projectedMargin: number;
};

const LIFECYCLE_BADGE_STYLE: Record<string, string> = {
  pipeline: "bg-blue-500/10 text-blue-500 border-blue-500/20",
  preconstruction: "bg-purple-500/10 text-purple-500 border-purple-500/20",
  permitting: "bg-amber-500/10 text-amber-500 border-amber-500/20",
  construction: "bg-emerald-500/10 text-emerald-500 border-emerald-500/20",
  disposition: "bg-cyan-500/10 text-cyan-500 border-cyan-500/20",
  completed: "bg-muted text-muted-foreground border-border",
};

const LIFECYCLE_LABEL: Record<string, string> = {
  pipeline: "Pipeline",
  preconstruction: "Pre-Con",
  permitting: "Permitting",
  construction: "Construction",
  disposition: "Disposition",
  completed: "Completed",
};

export function PortfolioRollupTable({
  searchQuery = "",
  lifecycleFilter = "all",
  onSelectProject,
}: PortfolioRollupTableProps) {
  const navigate = useNavigate();
  const { data: allDealsFinance = [], isLoading } = useAllDealFinance(true);
  const [internalSearch, setInternalSearch] = useState("");
  const [activePhase, setActivePhase] = useState<string>(lifecycleFilter);

  // Sync when parent filter changes
  useEffect(() => {
    setActivePhase(lifecycleFilter);
  }, [lifecycleFilter]);

  // Process rows using 100% existing P&L data synchronized with Deal Finance & Underwriting
  const rows = useMemo<ProjectPositionRow[]>(() => {
    return allDealsFinance.map((f) => {
      const lines = dealCostLines(f);
      const linesBaseline = lines.reduce((s, l) => s + l.baseline, 0);
      const linesToDate = lines.reduce((s, l) => s + l.toDate, 0);
      const linesToComplete = lines.reduce((s, l) => s + l.toComplete, 0);

      // Total development budget & projected cost: prefer full development stack from Underwriting (f.uw.totalCost)
      // to ensure exact parity with Deal Finance module ($2,469,919) and avoid omitting financing/holding/contingency.
      const totalBudget = f.uw?.totalCost > 0 ? f.uw.totalCost : (linesBaseline || 0);
      const actual = linesToDate;
      const projectedCost = f.uw?.totalCost > 0 ? f.uw.totalCost : (linesBaseline || (linesToDate + linesToComplete));
      const costToComplete = Math.max(0, projectedCost - actual);
      const variance = projectedCost - totalBudget;

      const committedBills =
        f.bills?.reduce((s, b) => s + (Number(b.amount) || 0), 0) ?? 0;
      const committedAcq = f.uw?.settlementVerified ? f.uw.acquisitionTotal : (Number(f.uw?.land) || 0);
      const committedTasks = f.tasks?.reduce((s, t) => s + (Number(t.amount) || 0), 0) ?? 0;
      const committed = Math.max(actual, committedBills + committedAcq, committedTasks);

      const arv = Number(f.deal.arv) || f.uw?.arv || 0;
      // Net profit and margin must match Finance Module ($2,469,919 development cost & -73.5% margin)
      const projectedProfit = f.uw?.profit !== undefined && f.uw.profit !== null && arv === (f.uw.arv || 0)
        ? f.uw.profit
        : (arv > 0 ? arv - projectedCost : (f.uw?.profit ?? 0));
      const projectedMargin = f.uw?.margin !== undefined && f.uw.margin !== null && arv === (f.uw.arv || 0)
        ? f.uw.margin
        : (arv > 0 ? (projectedProfit / arv) * 100 : (f.uw?.margin ?? 0));

      // Normalize lifecycle
      let rawLc = (f.deal.lifecycle || "pipeline").toLowerCase().replace(/[-_\s]/g, "");
      if (rawLc.includes("construction") || rawLc.includes("undercon")) rawLc = "construction";
      else if (rawLc.includes("precon")) rawLc = "preconstruction";
      else if (rawLc.includes("permit")) rawLc = "permitting";
      else if (rawLc.includes("dispos")) rawLc = "disposition";
      else if (rawLc.includes("complet") || rawLc.includes("close")) rawLc = "completed";
      else if (!rawLc || rawLc === "active") rawLc = "pipeline";

      return {
        id: f.deal.id,
        address: f.deal.address || "Untitled Project",
        cityState: [f.deal.city, f.deal.state].filter(Boolean).join(", "),
        lifecycle: rawLc,
        status: f.deal.status || "Active",
        totalBudget,
        actual,
        committed,
        costToComplete,
        projectedCost,
        variance,
        arv,
        projectedProfit,
        projectedMargin,
      };
    });
  }, [allDealsFinance]);

  // Counts per lifecycle
  const phaseCounts = useMemo(() => {
    const c: Record<string, number> = {
      all: rows.length,
      pipeline: 0,
      preconstruction: 0,
      permitting: 0,
      construction: 0,
      disposition: 0,
      completed: 0,
    };
    for (const r of rows) {
      if (c[r.lifecycle] !== undefined) c[r.lifecycle] += 1;
      else c.pipeline += 1;
    }
    return c;
  }, [rows]);

  // Filter rows by query and lifecycle phase
  const filteredRows = useMemo(() => {
    const q = (searchQuery || internalSearch).trim().toLowerCase();
    const effectivePhase = activePhase.toLowerCase().replace(/[-_\s]/g, "");

    return rows.filter((r) => {
      if (effectivePhase !== "all" && effectivePhase !== "") {
        if (effectivePhase === "construction" && r.lifecycle !== "construction") return false;
        if (effectivePhase === "preconstruction" && r.lifecycle !== "preconstruction") return false;
        if (effectivePhase === "permitting" && r.lifecycle !== "permitting") return false;
        if (effectivePhase === "disposition" && r.lifecycle !== "disposition") return false;
        if (effectivePhase === "completed" && r.lifecycle !== "completed") return false;
        if (effectivePhase === "pipeline" && r.lifecycle !== "pipeline") return false;
      }
      if (!q) return true;
      return (
        r.address.toLowerCase().includes(q) ||
        r.cityState.toLowerCase().includes(q) ||
        r.status.toLowerCase().includes(q) ||
        r.lifecycle.toLowerCase().includes(q)
      );
    });
  }, [rows, searchQuery, internalSearch, activePhase]);

  // Aggregate Portfolio Totals
  const portfolioTotals = useMemo(() => {
    const sum = filteredRows.reduce(
      (acc, r) => {
        acc.totalBudget += r.totalBudget;
        acc.actual += r.actual;
        acc.committed += r.committed;
        acc.costToComplete += r.costToComplete;
        acc.projectedCost += r.projectedCost;
        acc.variance += r.variance;
        acc.arv += r.arv;
        acc.projectedProfit += r.projectedProfit;
        return acc;
      },
      {
        totalBudget: 0,
        actual: 0,
        committed: 0,
        costToComplete: 0,
        projectedCost: 0,
        variance: 0,
        arv: 0,
        projectedProfit: 0,
      },
    );

    const projectedMargin = sum.arv > 0 ? (sum.projectedProfit / sum.arv) * 100 : 0;
    return { ...sum, projectedMargin };
  }, [filteredRows]);

  const handleRowClick = (dealId: string) => {
    if (onSelectProject) {
      onSelectProject(dealId);
      return;
    }
    // Deep-link directly into the project's P&L tab
    void navigate({
      to: "/deals/$dealId",
      params: { dealId },
      search: { tab: "financials" },
    });
  };

  const exportCsv = () => {
    if (!filteredRows.length) return toast.error("No data to export");
    const headers = [
      "Project Address",
      "City/State",
      "Lifecycle",
      "Total Budget",
      "Actual Spent",
      "Committed",
      "Cost to Complete",
      "Projected Final Cost",
      "Variance",
      "ARV",
      "Projected Net Profit",
      "Projected Margin %",
    ];

    const dataLines = filteredRows.map((r) =>
      [
        `"${r.address.replace(/"/g, '""')}"`,
        `"${r.cityState}"`,
        r.lifecycle,
        r.totalBudget,
        r.actual,
        r.committed,
        r.costToComplete,
        r.projectedCost,
        r.variance,
        r.arv,
        r.projectedProfit,
        `${r.projectedMargin.toFixed(1)}%`,
      ].join(","),
    );

    const totalsLine = [
      `"PORTFOLIO TOTALS (${filteredRows.length} Projects)"`,
      '""',
      '""',
      portfolioTotals.totalBudget,
      portfolioTotals.actual,
      portfolioTotals.committed,
      portfolioTotals.costToComplete,
      portfolioTotals.projectedCost,
      portfolioTotals.variance,
      portfolioTotals.arv,
      portfolioTotals.projectedProfit,
      `${portfolioTotals.projectedMargin.toFixed(1)}%`,
    ].join(",");

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...dataLines, totalsLine].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `portfolio_project_position_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("Project Position exported to CSV");
  };

  return (
    <div className="space-y-6">
      {/* Portfolio Summary KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-card border border-border rounded-xl p-4 shadow-2xs">
          <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            <Wallet className="size-3.5 text-primary" />
            <span>Total Budget</span>
          </div>
          <div className="mt-2 text-xl font-display font-bold tabular-nums text-foreground">
            {isLoading ? <Skeleton className="h-6 w-24" /> : usd(portfolioTotals.totalBudget)}
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">Across {filteredRows.length} projects</p>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-2xs">
          <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            <Receipt className="size-3.5 text-emerald-500" />
            <span>Actual Spend</span>
          </div>
          <div className="mt-2 text-xl font-display font-bold tabular-nums text-foreground">
            {isLoading ? <Skeleton className="h-6 w-24" /> : usd(portfolioTotals.actual)}
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {portfolioTotals.totalBudget > 0
              ? `${((portfolioTotals.actual / portfolioTotals.totalBudget) * 100).toFixed(0)}% of total budget`
              : "Incurred cash to date"}
          </p>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-2xs">
          <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            <Coins className="size-3.5 text-blue-500" />
            <span>Committed</span>
          </div>
          <div className="mt-2 text-xl font-display font-bold tabular-nums text-foreground">
            {isLoading ? <Skeleton className="h-6 w-24" /> : usd(portfolioTotals.committed)}
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">POs &amp; active contracts</p>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-2xs">
          <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            <Hourglass className="size-3.5 text-amber-500" />
            <span>Cost to Complete</span>
          </div>
          <div className="mt-2 text-xl font-display font-bold tabular-nums text-foreground">
            {isLoading ? <Skeleton className="h-6 w-24" /> : usd(portfolioTotals.costToComplete)}
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">Remaining cash required</p>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-2xs">
          <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            <Building2 className="size-3.5 text-purple-500" />
            <span>Projected Final</span>
          </div>
          <div className="mt-2 text-xl font-display font-bold tabular-nums text-foreground">
            {isLoading ? <Skeleton className="h-6 w-24" /> : usd(portfolioTotals.projectedCost)}
          </div>
          <p
            className={`mt-1 text-[11px] font-medium ${
              portfolioTotals.variance > 0
                ? "text-destructive"
                : portfolioTotals.variance < 0
                ? "text-emerald-500"
                : "text-muted-foreground"
            }`}
          >
            {portfolioTotals.variance > 0
              ? `+${usd(portfolioTotals.variance)} over budget`
              : portfolioTotals.variance < 0
              ? `${usd(Math.abs(portfolioTotals.variance))} under budget`
              : "On budget"}
          </p>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-2xs">
          <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            <TrendingUp className="size-3.5 text-emerald-500" />
            <span>Projected Margin</span>
          </div>
          <div className="mt-2 text-xl font-display font-bold tabular-nums text-emerald-500">
            {isLoading ? <Skeleton className="h-6 w-24" /> : pct(portfolioTotals.projectedMargin, 1)}
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
            {usd(portfolioTotals.projectedProfit)} net profit
          </p>
        </div>
      </div>

      {/* Structured Roll-Up Table Container */}
      <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
        {/* Table Controls Header */}
        <div className="px-5 py-3.5 border-b border-border/80 flex flex-col gap-3 bg-muted/20">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h3 className="font-display font-bold text-sm tracking-tight text-foreground">
                Project Position
              </h3>
              <span className="inline-flex items-center gap-1 rounded bg-primary/10 text-primary border border-primary/20 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase">
                <Layers className="size-3" />
                Roll-up View
              </span>
              <span className="text-xs text-muted-foreground">
                ({filteredRows.length} {filteredRows.length === 1 ? "project" : "projects"})
              </span>
            </div>

            <div className="flex items-center gap-2">
              {!searchQuery && (
                <div className="relative w-48 sm:w-64">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                  <Input
                    value={internalSearch}
                    onChange={(e) => setInternalSearch(e.target.value)}
                    placeholder="Filter projects..."
                    className="h-8 pl-8 text-xs bg-background"
                  />
                </div>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={exportCsv}
                className="h-8 text-xs gap-1.5 font-mono font-medium"
              >
                <Download className="size-3.5" />
                CSV
              </Button>
            </div>
          </div>

          {/* Lifecycle Phase Quick Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pt-1 pb-0.5 scrollbar-none">
            {[
              { id: "all", label: "All Portfolio", count: phaseCounts.all },
              { id: "pipeline", label: "Pipeline", count: phaseCounts.pipeline },
              { id: "preconstruction", label: "Pre-Con", count: phaseCounts.preconstruction },
              { id: "permitting", label: "Permitting", count: phaseCounts.permitting },
              { id: "construction", label: "Under Construction", count: phaseCounts.construction },
              { id: "disposition", label: "Disposition", count: phaseCounts.disposition },
              { id: "completed", label: "Completed", count: phaseCounts.completed },
            ].map((p) => {
              const isSelected = activePhase.toLowerCase().replace(/[-_\s]/g, "") === p.id.replace(/[-_\s]/g, "");
              return (
                <button
                  key={p.id}
                  onClick={() => setActivePhase(p.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono font-medium transition whitespace-nowrap border ${
                    isSelected
                      ? "bg-primary text-primary-foreground border-primary shadow-2xs font-semibold"
                      : "bg-background/80 text-muted-foreground hover:text-foreground border-border/80 hover:bg-muted"
                  }`}
                >
                  <span>{p.label}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                      isSelected ? "bg-white/20 text-primary-foreground" : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {p.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* The Single Master Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                <th className="py-3 px-4 font-semibold min-w-[220px]">Project</th>
                <th className="py-3 px-4 font-semibold text-right min-w-[120px]">Total Budget</th>
                <th className="py-3 px-4 font-semibold text-right min-w-[110px]">Actual Spend</th>
                <th className="py-3 px-4 font-semibold text-right min-w-[110px]">Committed</th>
                <th className="py-3 px-4 font-semibold text-right min-w-[120px]">Cost to Complete</th>
                <th className="py-3 px-4 font-semibold text-right min-w-[130px]">Projected Final</th>
                <th className="py-3 px-4 font-semibold text-right min-w-[120px]">Projected Margin</th>
                <th className="py-3 px-3 text-center w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="py-3 px-4">
                      <Skeleton className="h-4 w-40 mb-1" />
                      <Skeleton className="h-3 w-24" />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Skeleton className="h-4 w-20 ml-auto" />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Skeleton className="h-4 w-18 ml-auto" />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Skeleton className="h-4 w-18 ml-auto" />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Skeleton className="h-4 w-20 ml-auto" />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Skeleton className="h-4 w-20 ml-auto" />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Skeleton className="h-4 w-16 ml-auto" />
                    </td>
                    <td className="py-3 px-3 text-center">
                      <Skeleton className="h-4 w-4 mx-auto" />
                    </td>
                  </tr>
                ))
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground text-sm">
                    No projects found matching the criteria.
                  </td>
                </tr>
              ) : (
                filteredRows.map((r) => {
                  const badgeCls =
                    LIFECYCLE_BADGE_STYLE[r.lifecycle] || "bg-muted text-muted-foreground border-border";
                  const phaseLabel = LIFECYCLE_LABEL[r.lifecycle] || r.lifecycle;

                  return (
                    <tr
                      key={r.id}
                      onClick={() => handleRowClick(r.id)}
                      className="group cursor-pointer hover:bg-muted/40 transition-colors"
                      title="Click to open this project's P&L"
                    >
                      {/* Project Name & Phase */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-display font-semibold text-foreground group-hover:text-primary transition-colors text-sm">
                            {r.address}
                          </span>
                          <Badge
                            variant="outline"
                            className={`text-[9px] font-mono uppercase px-1.5 py-0 border ${badgeCls}`}
                          >
                            {phaseLabel}
                          </Badge>
                        </div>
                        {r.cityState && (
                          <span className="text-[11px] text-muted-foreground">{r.cityState}</span>
                        )}
                      </td>

                      {/* Total Budget */}
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-foreground">
                        {usd(r.totalBudget)}
                      </td>

                      {/* Actual Spend */}
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-foreground">
                        {usd(r.actual)}
                      </td>

                      {/* Committed */}
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-foreground">
                        {usd(r.committed)}
                      </td>

                      {/* Cost to Complete */}
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-foreground">
                        {usd(r.costToComplete)}
                      </td>

                      {/* Projected Final Cost */}
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium">
                        <div className="text-foreground">{usd(r.projectedCost)}</div>
                        {r.variance !== 0 && (
                          <div
                            className={`text-[10px] ${
                              r.variance > 0 ? "text-destructive font-semibold" : "text-emerald-500 font-semibold"
                            }`}
                          >
                            {r.variance > 0 ? `+${usd(r.variance)}` : `-${usd(Math.abs(r.variance))}`}
                          </div>
                        )}
                      </td>

                      {/* Projected Margin */}
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                        <span
                          className={
                            r.projectedMargin >= 15
                              ? "text-emerald-600 dark:text-emerald-400"
                              : r.projectedMargin > 0
                              ? "text-foreground"
                              : "text-destructive"
                          }
                        >
                          {pct(r.projectedMargin, 1)}
                        </span>
                        <div className="text-[10px] text-muted-foreground font-normal">
                          {usd(r.projectedProfit)}
                        </div>
                      </td>

                      {/* Click Action Icon */}
                      <td className="py-3 px-3 text-center">
                        <ArrowUpRight className="size-4 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all inline-block" />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>

            {/* Portfolio Grand Totals Footer */}
            {filteredRows.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-border bg-muted/60 text-xs font-bold text-foreground">
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-2">
                      <span className="font-display uppercase tracking-wider text-xs">
                        Portfolio Totals
                      </span>
                      <span className="font-mono text-[10px] font-normal text-muted-foreground">
                        ({filteredRows.length} {filteredRows.length === 1 ? "project" : "projects"})
                      </span>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                    {usd(portfolioTotals.totalBudget)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                    {usd(portfolioTotals.actual)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                    {usd(portfolioTotals.committed)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                    {usd(portfolioTotals.costToComplete)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                    <div>{usd(portfolioTotals.projectedCost)}</div>
                    {portfolioTotals.variance !== 0 && (
                      <div
                        className={`text-[10px] font-medium ${
                          portfolioTotals.variance > 0 ? "text-destructive" : "text-emerald-500"
                        }`}
                      >
                        {portfolioTotals.variance > 0
                          ? `+${usd(portfolioTotals.variance)}`
                          : `-${usd(Math.abs(portfolioTotals.variance))}`}
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                    <span
                      className={
                        portfolioTotals.projectedMargin >= 15
                          ? "text-emerald-600 dark:text-emerald-400"
                          : portfolioTotals.projectedMargin > 0
                          ? "text-foreground"
                          : "text-destructive"
                      }
                    >
                      {pct(portfolioTotals.projectedMargin, 1)}
                    </span>
                    <div className="text-[10px] text-muted-foreground font-normal">
                      {usd(portfolioTotals.projectedProfit)}
                    </div>
                  </td>
                  <td className="py-3.5 px-3"></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
