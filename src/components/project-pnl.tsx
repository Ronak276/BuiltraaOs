import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEstimateBills } from "@/hooks/use-estimate-bills";
import { deriveLineCosting } from "@/lib/estimate-costing";
import { formatUSD } from "@/lib/formatters";
import type { Database } from "@/integrations/supabase/types";

export type PnlProject = Pick<Database["public"]["Tables"]["projects"]["Row"],
  "id" | "name" | "estimate_id" | "deal_id" | "source_deal_id" | "contract_value"> & { budget_allocated?: number | null };

export const PROJECT_PNL_COLUMNS = ["Construction Budget", "Actual Bills", "Projected Cost", "Revenue", "Net Profit", "Margin"];

export function useProjectPnl(project: PnlProject) {
  const dealId = project.deal_id || project.source_deal_id;
  const inputs = useQuery({
    queryKey: ["projects", "pnl", project.id, project.estimate_id, dealId],
    queryFn: async () => {
      const estimates = () => supabase.from("estimates").select("id, params, tax_pct, margin_pct");
      const [directEstimate, projectEstimate, dealRevenue, projectCosts] = await Promise.all([
        project.estimate_id ? estimates().eq("id", project.estimate_id).maybeSingle() : null,
        estimates().eq("project_id", project.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
        dealId ? supabase.from("deals").select("arv_estimate, project_id").eq("id", dealId).maybeSingle() : null,
        (supabase as any).from("project_cost_items").select("amount, is_excluded, spine_category, description, subcategory").eq("project_id", project.id),
      ]);
      const error = directEstimate?.error || projectEstimate.error || dealRevenue?.error || projectCosts.error;
      if (error) throw error;

      let estimate = directEstimate?.data ?? projectEstimate.data;
      const dealBelongsToProject = dealRevenue?.data?.project_id === project.id
        || (!dealRevenue?.data?.project_id && !!project.deal_id);
      if (!estimate && dealId && dealBelongsToProject) {
        const fallback = await estimates().eq("deal_id", dealId).is("project_id", null)
          .order("created_at", { ascending: false }).limit(1).maybeSingle();
        if (fallback.error) throw fallback.error;
        estimate = fallback.data;
      }

      const lines = estimate
        ? await supabase.from("estimate_items")
          .select("id, quantity, unit_cost, markup_pct, actual_cost, cost_to_complete, is_complete")
          .eq("estimate_id", estimate.id)
        : null;
      if (lines?.error) throw lines.error;

      const costs = (projectCosts.data ?? []) as {
        amount: number;
        is_excluded: boolean | null;
        spine_category?: string | null;
        description?: string | null;
        subcategory?: string | null;
      }[];

      // Keep real estate acquisition, land purchase, and closing statements out of construction actual bills
      const isConstructionCost = (c: typeof costs[0]) => {
        if (c.is_excluded) return false;
        const cat = (c.spine_category || "").toUpperCase();
        if (cat === "ACQ") return false; // Acquisition / Land purchase / Closing fees
        const desc = `${c.description || ""} ${c.subcategory || ""}`.toLowerCase();
        if (/closing|settlement|alta|purchase price|sales price of property/i.test(desc)) return false;
        return true;
      };

      return {
        estimate,
        lines: lines?.data ?? [],
        revenue: dealBelongsToProject ? dealRevenue?.data?.arv_estimate ?? null : null,
        projectActual: costs
          .filter(isConstructionCost)
          .reduce((sum, cost) => sum + Number(cost.amount || 0), 0),
      };
    },
  });

  const estimate = inputs.data?.estimate;
  const bills = useEstimateBills(estimate?.id ?? "");
  const loading = inputs.isLoading || (!!estimate && bills.isLoading);
  if (!inputs.data || loading || bills.isError) {
    return { loading, error: inputs.isError || bills.isError, values: null };
  }

  let lineBudget = 0;
  let lineActual = 0;
  let lineRemaining = 0;
  for (const item of inputs.data.lines) {
    const line = deriveLineCosting(item, bills.index);
    const markup = 1 + Number(item.markup_pct || 0) / 100;
    lineBudget += line.estimated * markup;
    lineActual += line.actual;
    lineRemaining += line.costToComplete * markup;
  }

  const adjustment = (1 + Number(estimate?.tax_pct || 0) / 100)
    * (1 + Number(estimate?.margin_pct || 0) / 100);
  const params = estimate?.params as Record<string, unknown> | null | undefined;
  const storedBudget = Number(params?.total_cost ?? params?.totalCost ?? params?.grand_total) || 0;
  const budget = Number(project.budget_allocated) || lineBudget * adjustment || storedBudget || null;
  const itemIds = new Set(inputs.data.lines.map((item) => item.id));

  // Filter unallocated bills: exclude closing, ALTA settlement, and purchase price lines
  const unallocated = bills.bills
    .filter((bill) => {
      if (bill.item_id && itemIds.has(bill.item_id)) return false;
      const status = String(bill.status ?? "").toLowerCase();
      if (["void", "committed", "po", "subcontract"].includes(status)) return false;
      const ref = `${bill.reference || ""} ${bill.document_name || ""} ${bill.vendor_name || ""}`.toLowerCase();
      if (/alta|settlement|closing|purchase price|closing disclosure/i.test(ref)) return false;
      return true;
    })
    .reduce((sum, bill) => sum + Number(bill.amount || 0), 0);

  const actual = lineActual + unallocated || inputs.data.projectActual;
  const projected = lineBudget !== 0 || lineRemaining !== 0
    ? actual + lineRemaining * adjustment
    : budget != null || actual !== 0 ? Math.max(actual, budget ?? 0) : null;
  const revenue = Number(project.contract_value) || Number(inputs.data.revenue) || null;
  const profit = revenue != null && projected != null ? revenue - projected : null;
  const margin = revenue != null && revenue > 0 && profit != null ? (profit / revenue) * 100 : null;
  return { loading, error: false, values: [budget, actual, projected, revenue, profit, margin] };
}

/** The same project P&L is rendered on the project page and in Portfolio. */
export function ProjectPnl({ project, row = false, showMargin = true }: {
  project: PnlProject;
  row?: boolean;
  showMargin?: boolean;
}) {
  const pnl = useProjectPnl(project);
  return <ProjectPnlValues pnl={pnl} row={row} showMargin={showMargin} />;
}

export function ProjectPnlValues({ pnl, row = false, showMargin = true }: {
  pnl: ReturnType<typeof useProjectPnl>;
  row?: boolean;
  showMargin?: boolean;
}) {
  const { loading, error, values } = pnl;
  if (loading || error || !values) {
    const message = error ? "Could not load financials." : "Loading financials…";
    return row ? <td colSpan={PROJECT_PNL_COLUMNS.length} className="p-3 text-muted-foreground">{message}</td>
      : <p role={error ? "alert" : "status"} className="text-sm text-muted-foreground">{message}</p>;
  }

  const amounts = values.map((amount, index) => {
    if (!showMargin && index >= 4) return "Restricted";
    if (amount == null) return "—";
    return index === 5 ? `${amount.toFixed(1)}%` : formatUSD(amount, { decimals: 2 });
  });

  if (row) return amounts.map((amount, index) => (
    <td key={PROJECT_PNL_COLUMNS[index]} className="p-3 text-right tabular-nums whitespace-nowrap">{amount}</td>
  ));
  return (
    <dl className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
      {amounts.map((amount, index) => (
        <div key={PROJECT_PNL_COLUMNS[index]}>
          <dt className="text-xs text-muted-foreground">{PROJECT_PNL_COLUMNS[index]}</dt>
          <dd className="mt-1 font-semibold tabular-nums">{amount}</dd>
        </div>
      ))}
    </dl>
  );
}
