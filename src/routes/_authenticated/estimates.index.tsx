import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { TopBar, PrimaryButton } from "@/components/app-shell";
import { toast } from "sonner";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Trash2, Lock } from "lucide-react";
import { confirm } from "@/components/confirm-dialog";
import { deleteEstimateCascade } from "@/lib/delete-records";
import { ConstructionEstimateDialog } from "@/components/construction-estimate-dialog";


export const Route = createFileRoute("/_authenticated/estimates/")({
  head: () => ({ meta: [{ title: "BuildOS — Estimates & Budgets" }] }),
  validateSearch: (search: Record<string, unknown>): { new?: "construction" | "1" } =>
    search.new === "construction" || search.new === "1"
      ? { new: search.new as "construction" | "1" }
      : {},
  component: EstimatesIndex,
});


type EstimateKind = null | "chooser" | "construction";

function EstimatesIndex() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { new: newParam } = Route.useSearch();
  const [kind, setKind] = useState<EstimateKind>(
    newParam === "construction" ? "construction" : newParam === "1" ? "chooser" : null,
  );

  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [sectionTab, setSectionTab] = useState<"all" | "working" | "budgets">("all");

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
    if (!items.length) return 0;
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

  const isBudget = (e: any) => e.status === "approved" || e.status === "budget";

  const workingEstimates = estimates.filter((e) => !isBudget(e));
  const approvedBudgets = estimates.filter((e) => isBudget(e));

  const renderEstimateTable = (items: typeof estimates, isBudgetSection: boolean) => (
    <div className="bg-card border border-border overflow-hidden">
      <table className="w-full text-left text-sm">
        <thead className="text-muted-foreground font-mono text-xs bg-muted/20 border-b border-border">
          <tr>
            <th className="px-6 py-3 font-medium">Name</th>
            <th className="px-6 py-3 font-medium">Type</th>
            <th className="px-6 py-3 font-medium">Attached to</th>
            <th className="px-6 py-3 font-medium text-right">{isBudgetSection ? "Approved Baseline" : "Estimated Total"}</th>
            <th className="px-6 py-3 font-medium">State</th>
            <th className="px-6 py-3 font-medium text-right">Created</th>
            <th className="px-6 py-3 font-medium text-right sr-only">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {items.map((e) => {
            const deal = (e as any).deal as { id: string; address: string } | null;
            const project = (e as any).project as { id: string; name: string } | null;
            const total = computeTotal(e);
            return (
              <tr key={e.id} className="group hover:bg-white/5 transition-colors">
                <td className="px-6 py-3">
                  <Link
                    to="/estimates/$estimateId"
                    params={{ estimateId: e.id }}
                    className="font-medium hover:text-accent-yellow flex items-center gap-2"
                  >
                    {isBudgetSection && <Lock className="size-3.5 text-emerald-500 shrink-0" />}
                    <span>{e.name}</span>
                  </Link>
                </td>
                <td className="px-6 py-3 capitalize text-muted-foreground">
                  {e.estimate_type ?? "general"}
                </td>
                <td className="px-6 py-3 text-xs">
                  {deal ? (
                    <Link to="/deals/$dealId" params={{ dealId: deal.id }} className="text-accent-yellow hover:underline">
                      Deal · {deal.address}
                    </Link>
                  ) : project ? (
                    <Link to="/projects/$projectId" params={{ projectId: project.id }} className="text-accent-yellow hover:underline">
                      Project · {project.name}
                    </Link>
                  ) : (
                    <span className="text-muted-foreground italic">Unattached</span>
                  )}
                </td>
                <td className="px-6 py-3 text-right font-mono font-medium text-foreground">
                  {total > 0 ? `$${Math.round(total).toLocaleString()}` : "—"}
                </td>
                <td className="px-6 py-3">
                  {isBudgetSection ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                      <Lock className="size-3" /> Approved Budget
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/30 capitalize">
                      {e.status || "draft"}
                    </span>
                  )}
                </td>
                <td className="px-6 py-3 text-right font-mono text-muted-foreground text-xs">
                  {new Date(e.created_at).toLocaleDateString()}
                </td>
                <td className="px-3 py-3 text-right">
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
                {isBudgetSection
                  ? "No approved budgets yet. Approve an estimate to convert it into a locked budget."
                  : "No working estimates found."}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <TopBar
        title="Estimates & Budgets"
        action={<PrimaryButton onClick={() => setKind("chooser")}>+ NEW ESTIMATE</PrimaryButton>}
      />
      <div className="p-8 max-w-7xl space-y-8">
        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
          <div className="flex rounded-lg border border-border bg-muted/40 p-1 text-xs font-mono">
            <button
              onClick={() => setSectionTab("all")}
              className={`px-3 py-1.5 rounded-md transition font-medium ${
                sectionTab === "all"
                  ? "bg-background shadow-xs text-foreground font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              All ({estimates.length})
            </button>
            <button
              onClick={() => setSectionTab("working")}
              className={`px-3 py-1.5 rounded-md transition font-medium flex items-center gap-1.5 ${
                sectionTab === "working"
                  ? "bg-background shadow-xs text-foreground font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>Working Estimates</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-amber-500/20 text-amber-600 dark:text-amber-400">
                {workingEstimates.length}
              </span>
            </button>
            <button
              onClick={() => setSectionTab("budgets")}
              className={`px-3 py-1.5 rounded-md transition font-medium flex items-center gap-1.5 ${
                sectionTab === "budgets"
                  ? "bg-background shadow-xs text-foreground font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Lock className="size-3 text-emerald-500" />
              <span>Approved Budgets</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
                {approvedBudgets.length}
              </span>
            </button>
          </div>

          <p className="text-xs text-muted-foreground font-mono">
            S15: Estimates and budgets are two states of one object. Approved estimates become locked budgets.
          </p>
        </div>

        {/* Section 1: Working Estimates */}
        {(sectionTab === "all" || sectionTab === "working") && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display font-bold text-lg flex items-center gap-2">
                  <span>Working Estimates</span>
                  <span className="text-xs font-mono text-muted-foreground font-normal">
                    ({workingEstimates.length})
                  </span>
                </h2>
                <p className="text-xs text-muted-foreground">
                  In-progress proposals, pricing models, and draft estimates pending approval.
                </p>
              </div>
            </div>
            {renderEstimateTable(workingEstimates, false)}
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
                    ({approvedBudgets.length})
                  </span>
                </h2>
                <p className="text-xs text-muted-foreground">
                  Locked baselines actively executing. Actual bills and invoices measure against these figures.
                </p>
              </div>
            </div>
            {renderEstimateTable(approvedBudgets, true)}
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
              disabled
              className="border border-border p-4 text-left opacity-50 cursor-not-allowed"
            >
              <div className="font-display font-bold uppercase text-sm">Blank Estimate</div>
              <div className="text-xs text-muted-foreground mt-1">Coming soon.</div>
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
