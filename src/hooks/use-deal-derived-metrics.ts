import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { DealBudget } from "@/lib/deal-budget";
import { useDealUnderwriting } from "@/lib/use-deal-underwriting";

const num = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n !== 0 ? n : null;
};

export type DealDerivedMetrics = {
  dealId: string;
  address: string;
  /** Buildable / finished SF carried over from the deal card. */
  buildableSf: number | null;
  /** ARV from the deal card (ARV analysis or manual input). */
  arv: number | null;
  /** Full development budget: construction + acquisition + holding + financing + sales. */
  budget: DealBudget;
  monthsSource: string;
  hasAcquisition: boolean;
};

/**
 * Live view of the deal's development budget sourced directly from the single-source-of-truth
 * `useDealUnderwriting` hook so Estimate Developer Health, Deal Underwriting, Deal P&L, and
 * Deal Finance stay 100% mathematically identical (zero drift).
 */
export function useDealDerivedMetrics(
  dealId: string | null | undefined,
  _construction: number,
): { data: DealDerivedMetrics | null } {
  const { data: dealMeta } = useQuery({
    queryKey: ["deal-uw-meta", dealId],
    enabled: !!dealId,
    queryFn: async () => {
      if (!dealId) return null;
      const { data, error } = await supabase
        .from("deals")
        .select("id, address, max_buildable_sf, arv_estimate, subject_program, feasibility_data")
        .eq("id", dealId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const fd = (dealMeta?.feasibility_data ?? {}) as Record<string, unknown>;
  const strategyKey =
    typeof fd.underwriting_strategy === "string" && fd.underwriting_strategy
      ? fd.underwriting_strategy
      : "build_sell";

  const { uw, scheduleMonths, hasLinkedSchedule, acquisition } = useDealUnderwriting({
    dealId: dealId ?? "",
    feasibilityData: (dealMeta?.feasibility_data as Record<string, unknown>) ?? {},
    maxBuildableSf: dealMeta?.max_buildable_sf ?? null,
    arvEstimate: dealMeta?.arv_estimate ?? null,
    strategyKey,
    dealPurchasePrice: num(fd["purchase_price"]) ?? null,
  });

  if (!dealId || !dealMeta) {
    return { data: null };
  }

  const sp = (dealMeta.subject_program ?? null) as Record<string, { value?: unknown }> | null;
  const envelope = fd["max_buildable_envelope"] as Record<string, unknown> | undefined;
  const buildableSf =
    num(sp?.["finished_living_sf"]?.value) ??
    num(sp?.["living_area_sf"]?.value) ??
    num(dealMeta.max_buildable_sf) ??
    num(envelope?.["max_buildable_sf"]) ??
    num(fd["living_area_sf"]) ??
    num(fd["building_sqft"]) ??
    num(fd["finished_living_sf"]) ??
    num(fd["max_buildable_sf"]) ??
    (uw.builtSf > 0 ? uw.builtSf : null);

  const budget: DealBudget = {
    purchase: uw.land,
    acqExtras: uw.acqFee,
    acquisitionCost: uw.acquisitionTotal,
    construction: uw.constructionTotal,
    holding: uw.holding,
    financing: uw.financing,
    sales: uw.sales,
    loan: uw.loan,
    months: uw.months,
    totalCost: uw.totalCost,
    profit: uw.profit,
    roi: uw.roi,
    margin: uw.margin,
  };

  return {
    data: {
      dealId: dealMeta.id,
      address: dealMeta.address,
      buildableSf,
      arv: uw.arv > 0 ? uw.arv : null,
      budget,
      monthsSource: hasLinkedSchedule
        ? scheduleMonths
          ? `${scheduleMonths.toFixed(1)} mo from the build schedule`
          : "Schedule linked; task dates are incomplete"
        : `${uw.months} mo assumed (no schedule linked)`,
      hasAcquisition: uw.land > 0 || uw.acqFee > 0 || Boolean(acquisition?.purchase_price),
    },
  };
}
