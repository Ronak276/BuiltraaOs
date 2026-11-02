import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { TopBar, PrimaryButton } from "@/components/app-shell";
import { toast } from "sonner";
import { useState, useMemo } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Trash2, Lock, Search, FileText, Layers, ArrowRight } from "lucide-react";
import { confirm } from "@/components/confirm-dialog";
import { deleteEstimateCascade } from "@/lib/delete-records";
import { ConstructionEstimateDialog } from "@/components/construction-estimate-dialog";
import { formatUSD, formatDateUS } from "@/lib/formatters";


export const Route = createFileRoute("/_authenticated/estimates/")({
  head: () => ({ meta: [{ title: "BuildOS — Estimates & Budgets" }] }),
  validateSearch: (search: Record<string, unknown>): {
    new?: "construction" | "1";
    tab?: "all" | "working" | "budgets";
  } => ({
    new: search.new === "construction" || search.new === "1" ? (search.new as "construction" | "1") : undefined,
    tab: search.tab === "working" || search.tab === "budgets" || search.tab === "all" ? (search.tab as "all" | "working" | "budgets") : undefined,
  }),
  component: EstimatesIndex,
});


type EstimateKind = null | "chooser" | "construction";

function EstimatesIndex() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { new: newParam, tab: tabParam } = Route.useSearch();
  const [kind, setKind] = useState<EstimateKind>(
    newParam === "construction" ? "construction" : newParam === "1" ? "chooser" : null,
  );

  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [sectionTab, setSectionTab] = useState<"all" | "working" | "budgets">(
    tabParam === "working" || tabParam === "budgets" ? tabParam : "all",
  );

  const handleTabChange = (newTab: "all" | "working" | "budgets") => {
    setSectionTab(newTab);
    void navigate({
      to: "/estimates",
      search: {
        ...(newParam ? { new: newParam } : {}),
        tab: newTab === "all" ? undefined : newTab,
      },
      replace: true,
    });
  };

  const { data: estimates = [] } = useQuery({
    queryKey: ["estimates"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("estimates")
        .select("*, deal:deals!estimates_deal_id_fkey(id,address), project:projects!estimates_project_id_fkey(id,name), items:estimate_items(quantity, unit_cost, markup_pct)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const removeEstimate = async (id: string, name: string, attached: boolean) => {
    const ok = await confirm({
      title: `Delete "${name}"?`,
      description: attached
        ? "This removes the estimate along with its line items, files and signature requests. The deal or project it's attached to stays — it just won't have this estimate anymore. This can't be undone."
        : "This removes the estimate along with its line items, files and signature requests. This can't be undone.",
      confirmLabel: "Delete estimate",
      destructive: true,
    });
    if (!ok) return;
    setDeletingId(id);
    try {
      await deleteEstimateCascade(id);
      await qc.invalidateQueries({ queryKey: ["estimates"] });
      toast.success("Estimate deleted");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't delete the estimate");
    } finally {
      setDeletingId(null);
    }
  };

  const computeTotal = (e: any) => {
    const items = (e.items ?? []) as Array<{ quantity?: number; unit_cost?: number; markup_pct?: number }>;
    if (!items.length) {
      const p = (e.params ?? {}) as Record<string, unknown>;
      return Number(p.total_cost || p.totalCost || p.grand_total || p.grandTotal || p.build_cost || 0);
    }
    const subtotal = items.reduce((acc, it) => {
      const q = Number(it.quantity || 0);
      const c = Number(it.unit_cost || 0);
      const m = Number(it.markup_pct || 0);
      return acc + (q * c * (1 + m / 100));
    }, 0);
    const tax = subtotal * (Number(e.tax_pct || 0) / 100);
    const margin = (subtotal + tax) * (Number(e.margin_pct || 0) / 100);
    return subtotal + tax + margin;
  };

  // Load locked / approved budgets from app_settings as well for robust fallback
  const { data: lockedEstimateIds = new Set<string>() } = useQuery({
    queryKey: ["locked_estimates_map"],
    queryFn: async () => {
      const set = new Set<string>();
      try {
        const { data } = await (supabase as any)
          .from("app_settings")
          .select("key, value")
          .like("key", "estimate_lock:%");
        if (data) {
          for (const row of (data as any[])) {
            try {
              const parsed = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
              if (parsed?.is_locked) {
                const estId = row.key.replace("estimate_lock:", "");
                set.add(estId);
              }
            } catch {}
          }
        }
      } catch {}
      return set;
    },
  });

  const isBudget = (e: any) =>
    e.status === "approved" || e.status === "budget" || lockedEstimateIds.has(e.id);

  const workingEstimates = estimates.filter((e) => !isBudget(e));
  const approvedBudgets = estimates.filter((e) => isBudget(e));

  const [searchQuery, setSearchQuery] = useState("");

  const workingTotal = useMemo(() => {
    return workingEstimates.reduce((acc, e) => acc + computeTotal(e), 0);
  }, [workingEstimates]);

  const budgetsTotal = useMemo(() => {
    return approvedBudgets.reduce((acc, e) => acc + computeTotal(e), 0);
  }, [approvedBudgets]);

  const totalPipeline = workingTotal + budgetsTotal;

  const matchesSearch = (e: any) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    const deal = (e as any).deal as { id: string; address: string } | null;
    const project = (e as any).project as { id: string; name: string } | null;
    return (
      (e.name || "").toLowerCase().includes(q) ||
      (e.estimate_type || "").toLowerCase().includes(q) ||
      (e.status || "").toLowerCase().includes(q) ||
      (deal?.address || "").toLowerCase().includes(q) ||
      (project?.name || "").toLowerCase().includes(q)
    );
  };

  const filteredWorking = workingEstimates.filter(matchesSearch);
  const filteredBudgets = approvedBudgets.filter(matchesSearch);

  const renderEstimateTable = (items: typeof estimates, isBudgetSection: boolean) => (
    <div className="bg-card border border-border rounded-2xl shadow-xs overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-muted-foreground font-mono text-xs bg-muted/20 border-b border-border">
            <tr>
              <th className="px-6 py-3.5 font-medium">Name</th>
              <th className="px-6 py-3.5 font-medium">Type</th>
              <th className="px-6 py-3.5 font-medium">Attached to</th>
              <th className="px-6 py-3.5 font-medium text-right">{isBudgetSection ? "Approved Baseline" : "Estimated Total"}</th>
              <th className="px-6 py-3.5 font-medium">State</th>
              <th className="px-6 py-3.5 font-medium text-right">Created</th>
              <th className="px-4 py-3.5 font-medium text-right sr-only">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {items.map((e) => {
              const deal = (e as any).deal as { id: string; address: string } | null;
              const project = (e as any).project as { id: string; name: string } | null;
              const total = computeTotal(e);
              return (
                <tr key={e.id} className="group hover:bg-muted/40 transition-colors">
                  <td className="px-6 py-3.5">
                    <Link
                      to="/estimates/$estimateId"
                      params={{ estimateId: e.id }}
                      className="font-medium hover:text-accent-yellow flex items-center gap-2 group-hover:translate-x-0.5 transition-transform"
                    >
                      {isBudgetSection && <Lock className="size-3.5 text-emerald-500 shrink-0" />}
                      <span className="font-semibold text-foreground">{e.name}</span>
                    </Link>
                  </td>
                  <td className="px-6 py-3.5 capitalize text-muted-foreground text-xs font-mono">
                    {e.estimate_type ?? "general"}
                  </td>
                  <td className="px-6 py-3.5 text-xs">
                    {deal ? (
                      <Link to="/deals/$dealId" params={{ dealId: deal.id }} className="text-accent-yellow hover:underline flex items-center gap-1">
                        <span>Deal · {deal.address}</span>
                      </Link>
                    ) : project ? (
                      <Link to="/projects/$projectId" params={{ projectId: project.id }} className="text-accent-yellow hover:underline flex items-center gap-1">
                        <span>Project · {project.name}</span>
                      </Link>
                    ) : (
                      <span className="text-muted-foreground italic">Unattached</span>
                    )}
                  </td>
                  <td className="px-6 py-3.5 text-right font-mono font-semibold text-foreground">
                    {total > 0 ? formatUSD(Math.round(total), { decimals: 0 }) : "—"}
                  </td>
                  <td className="px-6 py-3.5">
                    {isBudgetSection ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shadow-xs">
                        <Lock className="size-3" /> Approved Budget
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/30 capitalize shadow-xs">
                        {e.status || "draft"}
                      </span>
                    )}
                  </td>
                  <td className="px-6 py-3.5 text-right font-mono text-muted-foreground text-xs">
                    {formatDateUS(e.created_at)}
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    <button
                      type="button"
                      aria-label={`Delete ${isBudgetSection ? "budget" : "estimate"} ${e.name}`}
                      disabled={deletingId === e.id}
                      onClick={() => void removeEstimate(e.id, e.name, Boolean(deal || project))}
                      className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground/60 transition hover:bg-destructive/10 hover:text-destructive disabled:opacity-40 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
            {items.length === 0 && (
              <tr>
                <td colSpan={7} className="px-6 py-12 text-center text-muted-foreground text-sm font-mono">
                  {searchQuery
                    ? "No results matching your search query."
                    : isBudgetSection
                    ? "No approved budgets yet. Approve an estimate to convert it into a locked budget."
                    : "No working estimates found."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <>
      <TopBar
        title="Estimates & Budgets"
        action={<PrimaryButton onClick={() => setKind("chooser")}>+ NEW ESTIMATE</PrimaryButton>}
      />
      <div className="w-full px-6 lg:px-10 py-6 space-y-6 min-w-0">
        {/* KPI Summary Cards (Click to filter view) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Card 1: Working Estimates */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => handleTabChange("working")}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") handleTabChange("working"); }}
            title="Click to view Working Estimates"
            className={`group relative bg-card border rounded-2xl p-5 shadow-xs flex items-center justify-between cursor-pointer transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 select-none ${
              sectionTab === "working"
                ? "border-amber-500 ring-2 ring-amber-500/30 bg-amber-500/[0.04]"
                : "border-border hover:border-amber-500/50"
            }`}
          >
            <div className="space-y-1">
              <div className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-amber-500" />
                Working Estimates
              </div>
              <div className="text-2xl font-display font-bold text-foreground">
                {formatUSD(Math.round(workingTotal), { decimals: 0 })}
              </div>
              <div className="text-xs text-muted-foreground font-mono">
                {workingEstimates.length} active proposals in draft
              </div>
              <div className="text-[11px] font-mono flex items-center gap-1 pt-1 text-amber-600 dark:text-amber-400 opacity-80 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all">
                <span>{sectionTab === "working" ? "Currently viewing" : "Filter working estimates"}</span>
                <ArrowRight className="size-3" />
              </div>
            </div>
            <div
              className={`size-12 rounded-xl flex items-center justify-center transition-all ${
                sectionTab === "working"
                  ? "bg-amber-500 text-white shadow-xs"
                  : "bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 group-hover:bg-amber-500 group-hover:text-white"
              }`}
            >
              <FileText className="size-5" />
            </div>
          </div>

          {/* Card 2: Approved Budgets */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => handleTabChange("budgets")}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") handleTabChange("budgets"); }}
            title="Click to view Approved Budgets"
            className={`group relative bg-card border rounded-2xl p-5 shadow-xs flex items-center justify-between cursor-pointer transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 select-none ${
              sectionTab === "budgets"
                ? "border-emerald-500 ring-2 ring-emerald-500/30 bg-emerald-500/[0.04]"
                : "border-border hover:border-emerald-500/50"
            }`}
          >
            <div className="space-y-1">
              <div className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-emerald-500" />
                Approved Budgets
              </div>
              <div className="text-2xl font-display font-bold text-foreground">
                {formatUSD(Math.round(budgetsTotal), { decimals: 0 })}
              </div>
              <div className="text-xs text-muted-foreground font-mono">
                {approvedBudgets.length} locked baseline budgets
              </div>
              <div className="text-[11px] font-mono flex items-center gap-1 pt-1 text-emerald-600 dark:text-emerald-400 opacity-80 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all">
                <span>{sectionTab === "budgets" ? "Currently viewing" : "Filter approved budgets"}</span>
                <ArrowRight className="size-3" />
              </div>
            </div>
            <div
              className={`size-12 rounded-xl flex items-center justify-center transition-all ${
                sectionTab === "budgets"
                  ? "bg-emerald-500 text-white shadow-xs"
                  : "bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 group-hover:bg-emerald-500 group-hover:text-white"
              }`}
            >
              <Lock className="size-5" />
            </div>
          </div>

          {/* Card 3: Total Pipeline */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => handleTabChange("all")}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") handleTabChange("all"); }}
            title="Click to view all"
            className={`group relative bg-card border rounded-2xl p-5 shadow-xs flex items-center justify-between cursor-pointer transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 select-none sm:col-span-2 lg:col-span-1 ${
              sectionTab === "all"
                ? "border-primary ring-2 ring-primary/30 bg-primary/[0.04]"
                : "border-border hover:border-primary/50"
            }`}
          >
            <div className="space-y-1">
              <div className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-primary" />
                Total Pipeline
              </div>
              <div className="text-2xl font-display font-bold text-foreground">
                {formatUSD(Math.round(totalPipeline), { decimals: 0 })}
              </div>
              <div className="text-xs text-muted-foreground font-mono">
                {estimates.length} total scopes tracked
              </div>
              <div className="text-[11px] font-mono flex items-center gap-1 pt-1 text-primary opacity-80 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all">
                <span>{sectionTab === "all" ? "Currently viewing all" : "View entire portfolio"}</span>
                <ArrowRight className="size-3" />
              </div>
            </div>
            <div
              className={`size-12 rounded-xl flex items-center justify-center transition-all ${
                sectionTab === "all"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "bg-primary/10 border border-primary/20 text-primary group-hover:bg-primary group-hover:text-primary-foreground"
              }`}
            >
              <Layers className="size-5" />
            </div>
          </div>
        </div>

        {/* Toolbar: Navigation Tabs & Search */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 bg-card border border-border rounded-2xl p-3 shadow-xs">
          <div className="flex rounded-xl bg-muted/40 p-1 text-xs font-mono">
            <button
              onClick={() => handleTabChange("all")}
              className={`px-3.5 py-1.5 rounded-lg transition font-medium ${
                sectionTab === "all"
                  ? "bg-background shadow-xs text-foreground font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              All ({estimates.length})
            </button>
            <button
              onClick={() => handleTabChange("working")}
              className={`px-3.5 py-1.5 rounded-lg transition font-medium flex items-center gap-2 ${
                sectionTab === "working"
                  ? "bg-background shadow-xs text-foreground font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>Working Estimates</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-amber-500/20 text-amber-700 dark:text-amber-400 font-semibold">
                {workingEstimates.length}
              </span>
            </button>
            <button
              onClick={() => handleTabChange("budgets")}
              className={`px-3.5 py-1.5 rounded-lg transition font-medium flex items-center gap-2 ${
                sectionTab === "budgets"
                  ? "bg-background shadow-xs text-foreground font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Lock className="size-3 text-emerald-500" />
              <span>Approved Budgets</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 font-semibold">
                {approvedBudgets.length}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-3 flex-1 max-w-md md:ml-auto">
            <div className="relative w-full">
              <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                placeholder="Search by name, address, or deal..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full h-9 pl-9 pr-3 rounded-xl border border-border bg-background text-xs placeholder:text-muted-foreground focus:outline-none focus:border-primary transition"
              />
            </div>
          </div>
        </div>

        {/* Section 1: Working Estimates */}
        {(sectionTab === "all" || sectionTab === "working") && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display font-bold text-lg flex items-center gap-2">
                  <span>Working Estimates</span>
                  <span className="text-xs font-mono text-muted-foreground font-normal">
                    ({filteredWorking.length})
                  </span>
                </h2>
                <p className="text-xs text-muted-foreground">
                  In-progress proposals, pricing models, and draft estimates pending approval.
                </p>
              </div>
            </div>
            {renderEstimateTable(filteredWorking, false)}
          </div>
        )}

        {/* Section 2: Approved Budgets */}
        {(sectionTab === "all" || sectionTab === "budgets") && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display font-bold text-lg flex items-center gap-2">
                  <Lock className="size-4 text-emerald-500" />
                  <span>Approved Budgets</span>
                  <span className="text-xs font-mono text-muted-foreground font-normal">
                    ({filteredBudgets.length})
                  </span>
                </h2>
                <p className="text-xs text-muted-foreground">
                  Locked baselines actively executing. Actual bills and invoices measure against these figures.
                </p>
              </div>
            </div>
            {renderEstimateTable(filteredBudgets, true)}
          </div>
        )}
      </div>

      <Dialog open={kind === "chooser"} onOpenChange={(o) => !o && setKind(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Estimate</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-3 py-2">
            <button
              onClick={() => setKind("construction")}
              className="border border-border p-4 text-left hover:border-accent-yellow transition"
            >
              <div className="font-display font-bold uppercase text-sm">Construction Estimate</div>
              <div className="text-xs text-muted-foreground mt-1">
                AI-generated GC-style line-item estimate (Hivesta format, 16 categories).
              </div>
            </button>
            <button
              onClick={async () => {
                try {
                  const { data: auth } = await supabase.auth.getUser();
                  if (!auth.user) throw new Error("Sign in required");
                  const { data, error } = await supabase
                    .from("estimates")
                    .insert({
                      owner_id: auth.user.id,
                      name: "Custom Blank Estimate",
                      grand_total: 0,
                      status: "draft",
                    })
                    .select("id")
                    .single();
                  if (error) throw error;
                  qc.invalidateQueries({ queryKey: ["estimates"] });
                  setCreateOpen(false);
                  navigate({ to: "/estimates/$estimateId", params: { estimateId: data.id } });
                } catch (err: any) {
                  toast.error(err.message || "Failed to create blank estimate");
                }
              }}
              className="border border-border p-4 text-left hover:border-primary transition group cursor-pointer"
            >
              <div className="font-display font-bold uppercase text-sm group-hover:text-primary transition">Blank Estimate</div>
              <div className="text-xs text-muted-foreground mt-1">Start with an empty budget sheet to add custom trade lines directly.</div>
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <ConstructionEstimateDialog
        open={kind === "construction"}
        onClose={() => setKind(null)}
        onCreated={(id) => {
          qc.invalidateQueries({ queryKey: ["estimates"] });
          setKind(null);
          navigate({ to: "/estimates/$estimateId", params: { estimateId: id } });
        }}
      />
    </>
  );
}
