import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ASSUMPTIONS, computeDealBudget, monthsBetween, type DealBudget } from "@/lib/deal-budget";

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
 * Live view of the numbers a deal card holds, shaped for the estimate's
 * developer metrics. `construction` is supplied by the caller (the estimate's
 * own total) so the budget and the estimate can never drift apart.
 */
export function useDealDerivedMetrics(dealId: string | null | undefined, construction: number) {
  return useQuery({
    queryKey: ["deal-derived-metrics", dealId, Math.round(construction)],
    enabled: !!dealId,
    queryFn: async (): Promise<DealDerivedMetrics | null> => {
      if (!dealId) return null;

      const [{ data: deal, error: dealErr }, { data: acq }, { data: sched }] = await Promise.all([
        supabase
          .from("deals")
          .select("id, address, max_buildable_sf, arv_estimate, subject_program, feasibility_data")
          .eq("id", dealId)
          .maybeSingle(),
        supabase
          .from("deal_acquisition")
          .select("purchase_price, commission_fees, other_acquisition_costs")
          .eq("deal_id", dealId)
          .maybeSingle(),
        supabase
          .from("schedules")
          .select("id, start_date")
          .eq("deal_id", dealId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      if (dealErr) throw dealErr;
      if (!deal) return null;

      let months: number | null = null;
      if (sched?.id) {
        const { data: tasks } = await supabase
          .from("schedule_tasks")
          .select("start_date, end_date")
          .eq("schedule_id", sched.id);
        const starts = (tasks ?? []).map((t) => t.start_date).filter(Boolean).sort();
        const ends = (tasks ?? []).map((t) => t.end_date).filter(Boolean).sort();
        months = monthsBetween(
          (starts[0] as string | undefined) ?? (sched.start_date as string | null),
          (ends[ends.length - 1] as string | undefined) ?? null,
        );
      }

      const sp = (deal.subject_program ?? null) as Record<string, { value?: unknown }> | null;
      const envelope = ((deal.feasibility_data ?? {}) as Record<string, unknown>)["max_buildable_envelope"] as
        | Record<string, unknown>
        | undefined;

      const buildableSf =
        num(sp?.["finished_living_sf"]?.value) ??
        num(deal.max_buildable_sf) ??
        num(envelope?.["max_buildable_sf"]);

      const arv = num(deal.arv_estimate);
      const purchase = Number(acq?.purchase_price ?? 0) || 0;
      const acqExtras =
        (Number(acq?.commission_fees ?? 0) || 0) + (Number(acq?.other_acquisition_costs ?? 0) || 0);

      const fd = ((deal.feasibility_data ?? {}) as Record<string, unknown>);
      const uwOverrides = (fd.underwriting_overrides ?? {}) as Record<string, unknown>;
      const landFinanced = uwOverrides.land_financed === "1" || uwOverrides.land_financed === true;

      const budget = computeDealBudget({
        purchase,
        acqExtras,
        construction,
        months: months ?? ASSUMPTIONS.defaultMonths,
        arv: arv ?? 0,
        landFinanced,
      });

      return {
        dealId: deal.id,
        address: deal.address,
        buildableSf,
        arv,
        budget,
        monthsSource: months
          ? `${months.toFixed(1)} mo from the build schedule`
          : `${ASSUMPTIONS.defaultMonths} mo assumed (no schedule yet)`,
        hasAcquisition: purchase > 0 || acqExtras > 0,
      };
    },
  });
}
