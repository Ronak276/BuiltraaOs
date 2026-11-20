/**
 * Single source of truth for a deal's underwriting numbers.
 *
 * Both the Underwriting tab and the Deal Financials tab read from this hook so
 * the two views can never drift: same query keys (shared react-query cache),
 * same inputs, same `computeUnderwriting` result. Any change to acquisition,
 * the linked estimate, the schedule, holding/financing documents or manual
 * overrides propagates to every consumer.
 */
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { computeUnderwriting, type UwOverrides } from "@/lib/underwriting-model";
import { monthsBetween } from "@/lib/deal-budget";
import { deriveLineCosting, rollupCosting, type CostingItem } from "@/lib/estimate-costing";
import type { HoldingActualsRecord } from "@/lib/holding-costs.functions";
import type { FinancingActualsRecord } from "@/lib/financing-docs.functions";

export const STRATEGY_PRESETS: {
  id: string;
  label: string;
  hardPerSf: number;
  softPct: number;
  arvMult: number;
}[] = [
  { id: "build_sell", label: "Build & Sell", hardPerSf: 250, softPct: 0.15, arvMult: 1.0 },
  { id: "build_hold", label: "Build & Hold", hardPerSf: 265, softPct: 0.18, arvMult: 0.95 },
  { id: "renovate", label: "Renovate", hardPerSf: 160, softPct: 0.12, arvMult: 0.85 },
];

export function readOverrides(feasibility_data: unknown): UwOverrides {
  const fd = (feasibility_data ?? {}) as Record<string, unknown>;
  return (fd.underwriting_overrides ?? {}) as UwOverrides;
}

export type DealAcquisitionRow = {
  id: string;
  purchase_price: number | null;
  status: string | null;
  actual_close_date: string | null;
  settlement_allocations: Record<string, number | string | null> | null;
  settlement_extracted_at: string | null;
  settlement_doc_type: string | null;
  settlement_file_name: string | null;
} | null;

export function useDealUnderwriting({
  dealId,
  feasibilityData,
  maxBuildableSf,
  arvEstimate,
  strategyKey,
  landOverride,
  dealPurchasePrice,
}: {
  dealId: string;
  feasibilityData: unknown;
  maxBuildableSf: number | null;
  arvEstimate: number | null;
  strategyKey: string;
  /** Locally-edited purchase price (Underwriting tab input) before it is saved. */
  landOverride?: number | "" | null;
  /** Deal-level purchase price fallback if not on acquisition record */
  dealPurchasePrice?: number | null;
}) {
  const preset = STRATEGY_PRESETS.find((p) => p.id === strategyKey) ?? STRATEGY_PRESETS[0];
  const overrides = readOverrides(feasibilityData);

  // Source of truth for the land price is deal_acquisition (Acquisition stage
  // of the build roadmap: contract uploader / ALTA extraction / manual entry).
  const { data: acquisition } = useQuery({
    queryKey: ["deal_acquisition", dealId],
    enabled: !!dealId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deal_acquisition")
        .select(
          "id, purchase_price, status, actual_close_date, settlement_allocations, settlement_extracted_at, settlement_doc_type, settlement_file_name",
        )
        .eq("deal_id", dealId)
        .maybeSingle();
      if (data?.purchase_price) return data as DealAcquisitionRow;
      if (typeof window !== "undefined") {
        try {
          const raw = localStorage.getItem(`deal_acquisition_${dealId}`);
          if (raw) return { ...(data || {}), ...JSON.parse(raw) } as DealAcquisitionRow;
        } catch {}
      }
      return data as DealAcquisitionRow;
    },
  });

  /** SF actually being built + hard/soft split + live cost tracking, from the linked estimate. */
  const { data: estimateFacts } = useQuery({
    queryKey: ["deal_uw_estimate", dealId],
    enabled: !!dealId,
    queryFn: async () => {
      // 1. Direct match on deal_id
      let { data: est, error } = await supabase
        .from("estimates")
        .select("id, name, params")
        .eq("deal_id", dealId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) console.warn("[useDealUnderwriting] Direct estimate query warning:", error);

      // 2. Fallback: check linked project via deals.project_id or projects.deal_id
      if (!est) {
        try {
          const { data: dRow } = await supabase
            .from("deals")
            .select("project_id")
            .eq("id", dealId)
            .maybeSingle();

          let pId = dRow?.project_id;
          if (!pId) {
            const { data: pRow } = await supabase
              .from("projects")
              .select("id, estimate_id")
              .or(`deal_id.eq.${dealId},source_deal_id.eq.${dealId}`)
              .limit(1)
              .maybeSingle();
            pId = pRow?.id;
            if (pRow?.estimate_id) {
              const { data: byEstId } = await supabase
                .from("estimates")
                .select("id, name, params")
                .eq("id", pRow.estimate_id)
                .maybeSingle();
              if (byEstId) est = byEstId;
            }
          }

          if (!est && pId) {
            const { data: pRow } = await supabase
              .from("projects")
              .select("estimate_id")
              .eq("id", pId)
              .maybeSingle();
            if (pRow?.estimate_id) {
              const { data: byEstId } = await supabase
                .from("estimates")
                .select("id, name, params")
                .eq("id", pRow.estimate_id)
                .maybeSingle();
              if (byEstId) est = byEstId;
            }

            if (!est) {
              const { data: byProjEst } = await supabase
                .from("estimates")
                .select("id, name, params")
                .eq("project_id", pId)
                .order("created_at", { ascending: false })
                .limit(1)
                .maybeSingle();
              if (byProjEst) est = byProjEst;
            }
          }

          // 3. Fallback: match by address if deal was re-created or re-imported
          if (!est) {
            const { data: dInfo } = await supabase
              .from("deals")
              .select("address")
              .eq("id", dealId)
              .maybeSingle();
            const addr = (dInfo?.address || "").trim().toLowerCase();
            if (addr && addr.length > 5) {
              const cleanAddr = addr.split(",")[0].trim();
              const { data: byAddrEst } = await supabase
                .from("estimates")
                .select("id, name, params")
                .ilike("name", `%${cleanAddr}%`)
                .order("created_at", { ascending: false })
                .limit(1)
                .maybeSingle();
              if (byAddrEst) est = byAddrEst;
            }
          }
        } catch (e) {
          console.warn("[useDealUnderwriting] Linked project estimate lookup warning:", e);
        }
      }

      if (!est) return null;

      const [
        { data: items, error: itemsErr },
        { data: rawBills },
        { data: localBillsSetting },
        { data: dismissedBillsSetting },
      ] = await Promise.all([
        supabase
          .from("estimate_items")
          .select(
            "id, quantity, unit_cost, markup_pct, category_name, description, actual_cost, cost_to_complete, is_complete",
          )
          .eq("estimate_id", est.id),
        supabase
          .from("estimate_item_bills")
          .select("id, item_id, amount, status")
          .eq("estimate_id", est.id),
        (supabase as any)
          .from("app_settings")
          .select("value")
          .eq("key", `estimate_bills:${est.id}`)
          .maybeSingle(),
        (supabase as any)
          .from("app_settings")
          .select("value")
          .eq("key", `estimate_bills_dismissed:${est.id}`)
          .maybeSingle(),
      ]);
      if (itemsErr) {
        console.warn("[useDealUnderwriting] estimate_items query warning:", itemsErr);
        return null;
      }

      const dismissedBillIds = new Set<string>();
      if (dismissedBillsSetting?.value) {
        try {
          const parsed =
            typeof dismissedBillsSetting.value === "string"
              ? JSON.parse(dismissedBillsSetting.value)
              : dismissedBillsSetting.value;
          if (Array.isArray(parsed)) {
            for (const did of parsed) dismissedBillIds.add(String(did));
          }
        } catch {}
      }

      let localBills: any[] = [];
      if (localBillsSetting?.value) {
        try {
          localBills =
            typeof localBillsSetting.value === "string"
              ? JSON.parse(localBillsSetting.value)
              : localBillsSetting.value;
          if (!Array.isArray(localBills)) localBills = [];
        } catch {}
      }

      const allBillsMap = new Map<string, any>();
      for (const b of localBills) {
        if (b && b.id && !dismissedBillIds.has(String(b.id))) {
          allBillsMap.set(String(b.id), b);
        }
      }
      for (const b of rawBills ?? []) {
        if (b && b.id && !dismissedBillIds.has(String(b.id))) {
          allBillsMap.set(String(b.id), { ...allBillsMap.get(String(b.id)), ...b });
        }
      }

      const billsIndex: Record<string, { total: number; count: number }> = {};
      let totalAllBills = 0;
      for (const b of allBillsMap.values()) {
        const st = String(b.status || "").toLowerCase();
        if (st === "void") continue;
        const amt = Number(b.amount) || 0;
        totalAllBills += amt;
        if (b.item_id) {
          const cur = billsIndex[b.item_id] ?? { total: 0, count: 0 };
          billsIndex[b.item_id] = { total: cur.total + amt, count: cur.count + 1 };
        }
      }

      let hard = 0;
      let soft = 0;
      let projectedHard = 0;
      let projectedSoft = 0;
      for (const it of items ?? []) {
        const markupMult = 1 + (Number(it.markup_pct) || 0) / 100;
        const base = (Number(it.quantity) || 0) * (Number(it.unit_cost) || 0);
        const line = base * markupMult;
        const c = deriveLineCosting(it as CostingItem, billsIndex);
        const projLine = c.projectedCost * markupMult;

        if (/soft/i.test(String(it.category_name ?? ""))) {
          soft += line;
          projectedSoft += projLine;
        } else {
          hard += line;
          projectedHard += projLine;
        }
      }

      const params = (est.params ?? {}) as Record<string, unknown>;
      const livingSf = Number(params.total_sf) || 0;
      const lanai = Number(params.lanai_sf) || 0;
      const porch = Number(params.front_porch_sf) || 0;

      const fallbackCost = Number(params.total_cost || params.totalCost || params.grand_total || params.grandTotal || params.build_cost || 0);
      if (hard === 0 && soft === 0 && fallbackCost > 0) {
        hard = Math.round(fallbackCost * 0.85);
        soft = Math.round(fallbackCost * 0.15);
        projectedHard = hard;
        projectedSoft = soft;
      }

      const roll = rollupCosting((items ?? []) as CostingItem[], billsIndex);
      if (totalAllBills > roll.actual) {
        roll.actual = totalAllBills;
        roll.actualRemaining = Math.max(0, roll.estimated - roll.actual);
        roll.projectedCost = roll.actual + roll.costToComplete;
        if (roll.actual > 0) roll.hasActivity = true;
      }

      return {
        estimateId: est.id as string,
        name: est.name as string,
        livingSf,
        lanai,
        porch,
        hard: Math.round(hard),
        soft: Math.round(soft),
        projectedHard: Math.round(projectedHard),
        projectedSoft: Math.round(projectedSoft),
        hasPricedItems:
          hard > 0 ||
          soft > 0 ||
          roll.actual > 0 ||
          (items ?? []).some(
            (it) => ((it as any).actual_cost != null && Number((it as any).actual_cost) > 0) ||
                    ((it as any).cost_to_complete != null && Number((it as any).cost_to_complete) > 0) ||
                    (Number(it.quantity) || 0) * (Number(it.unit_cost) || 0) > 0,
          ),
        itemCount: (items ?? []).length,
        /** actual-to-date / cost-to-complete / projected final cost */
        roll,
      };
    },
  });

  /** Build duration from the linked project schedule, when one exists. */
  const { data: scheduleInfo } = useQuery({
    queryKey: ["deal_uw_schedule", dealId, estimateFacts?.estimateId],
    enabled: !!dealId,
    queryFn: async () => {
      const { data: directSchedule, error } = await supabase
        .from("schedules")
        .select("id, start_date")
        .eq("deal_id", dealId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      let sched = directSchedule;
      if (!sched) {
        const { data: dealRow } = await supabase
          .from("deals")
          .select("project_id")
          .eq("id", dealId)
          .maybeSingle();
        let projectId = dealRow?.project_id ?? null;
        if (!projectId) {
          const { data: project } = await supabase
            .from("projects")
            .select("id")
            .or(`deal_id.eq.${dealId},source_deal_id.eq.${dealId}`)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          projectId = project?.id ?? null;
        }
        if (projectId) {
          const { data: projectSchedule } = await supabase
            .from("schedules")
            .select("id, start_date")
            .eq("project_id", projectId)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          sched = projectSchedule;
        }
      }
      if (!sched && estimateFacts?.estimateId) {
        const { data: estimateSchedule } = await supabase
          .from("schedules")
          .select("id, start_date")
          .eq("estimate_id", estimateFacts.estimateId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        sched = estimateSchedule;
      }
      if (!sched) return null;
      const { data: tasks } = await supabase
        .from("schedule_tasks")
        .select("start_date, end_date")
        .eq("schedule_id", sched.id);
      const starts = (tasks ?? []).map((t) => t.start_date).filter(Boolean).sort();
      const ends = (tasks ?? []).map((t) => t.end_date).filter(Boolean).sort();
      return {
        exists: true,
        months: monthsBetween(
          (starts[0] as string | undefined) ?? (sched.start_date as string | null),
          (ends[ends.length - 1] as string | undefined) ?? null,
        ),
      };
    },
  });
  const scheduleMonths = scheduleInfo?.months ?? null;
  const hasLinkedSchedule = scheduleInfo?.exists ?? false;

  const fd = (feasibilityData ?? {}) as Record<string, unknown>;
  const county = (fd.county_property_data ?? {}) as Record<string, unknown>;
  const derivedEnv = (fd.derived_envelope ?? {}) as Record<string, unknown>;
  const zoningEnv = (fd.zoning_envelope ?? {}) as Record<string, unknown>;
  const maxEnv = (fd.max_buildable_envelope ?? {}) as Record<string, unknown>;
  const envObj = (fd.envelope ?? {}) as Record<string, unknown>;

  const countyLotSize = Number(county.lot_size_sf) || Number(fd.lot_size_sf) || 0;
  const countyLotFallback = countyLotSize > 0 ? Math.round(countyLotSize * 0.45 * 2) : 0;

  const envelopeSf =
    Number(maxBuildableSf) ||
    Number(fd.max_buildable_sf) ||
    Number(derivedEnv.max_buildable_sf) ||
    Number(zoningEnv.max_buildable_sf) ||
    Number(maxEnv.max_buildable_sf) ||
    Number(envObj.max_buildable_sf) ||
    countyLotFallback ||
    0;

  const existingStructure = (county.existing_structure ?? {}) as Record<string, unknown>;
  const existingSqft =
    Number(existingStructure.sqft) ||
    Number(fd.existing_structure_sqft) ||
    Number(fd.existing_sqft) ||
    0;

  const defaultLivingSf =
    (envelopeSf > 0 ? envelopeSf : null) ??
    (existingSqft > 0 ? existingSqft : null) ??
    ((estimateFacts?.livingSf ?? 0) > 0 ? (estimateFacts?.livingSf ?? null) : null) ??
    0;

  const rawArv =
    Number(arvEstimate) ||
    Number(fd.arv_estimate) ||
    Number(fd.estimated_arv) ||
    Number(fd.arv) ||
    Number((county as any)?.total_market_value) ||
    0;
  const arv = Math.round(rawArv * preset.arvMult);
  const alloc = (acquisition?.settlement_allocations ?? null) as Record<string, number> | null;
  const rawLandAlloc = alloc && Number(alloc.land_purchase) > 0 ? Number(alloc.land_purchase) : null;
  const rawAcqPrice = acquisition?.purchase_price && Number(acquisition.purchase_price) > 0 ? Number(acquisition.purchase_price) : null;
  const rawDealPrice = dealPurchasePrice && Number(dealPurchasePrice) > 0 ? Number(dealPurchasePrice) : null;
  const fallbackFromArv = arv > 0 ? Math.round(arv * 0.25) : 0;
  const countyLandVal = Number((county as any).land_value) || Number((county as any).tax_assessed_value) || 0;

  let resolvedLand = Number(
    (landOverride === "" || landOverride == null ? null : landOverride) ??
      overrides.land_cost ??
      rawAcqPrice ??
      rawLandAlloc ??
      rawDealPrice ??
      (fallbackFromArv > 0 ? fallbackFromArv : null) ??
      (countyLandVal > 0 ? countyLandVal : null) ??
      0,
  );

  if (resolvedLand <= 0 && typeof window !== "undefined") {
    try {
      const rawOv = localStorage.getItem(`deal_uw_overrides_${dealId}`);
      if (rawOv) {
        const p = JSON.parse(rawOv);
        if (Number(p.land_cost) > 0) resolvedLand = Number(p.land_cost);
      }
    } catch {}
  }

  const landFromDb = resolvedLand;

  const settlementVerified = (!!acquisition?.settlement_extracted_at && !!alloc) || (alloc && Number(alloc.land_purchase) > 0);
  const actuals = useMemo(
    () =>
      settlementVerified || resolvedLand > 0
        ? {
            land: alloc && Number(alloc.land_purchase) > 0 ? Number(alloc.land_purchase) : null,
            acqFee:
              (Number(alloc?.acquisition_fee) || 0) +
                (Number(alloc?.commissions) || 0) +
                (Number(alloc?.other) || 0) || null,
            taxes: Number(alloc?.taxes) || null,
            lenderFees: Number(alloc?.lender_fees) || null,
            source: (acquisition?.settlement_doc_type ?? "alta") as string,
            closingDate: acquisition?.actual_close_date ?? null,
          }
        : null,
    [settlementVerified, alloc, acquisition?.settlement_doc_type, acquisition?.actual_close_date, resolvedLand],
  );

  const settlementRequired =
    !settlementVerified &&
    ((acquisition?.status ?? "") === "closed" || !!acquisition?.actual_close_date);

  const holdingRecord = useMemo(
    () => (fd.holding_actuals as HoldingActualsRecord | null | undefined) ?? null,
    [fd],
  );
  const financingRecord = useMemo(
    () => (fd.financing_actuals as FinancingActualsRecord | null | undefined) ?? null,
    [fd],
  );

  const uw = useMemo(
    () =>
      computeUnderwriting({
        envelopeSf,
        estimateSf: estimateFacts?.livingSf ?? 0,
        defaultLivingSf,
        // Construction uses projected final cost, not cost-to-complete or static estimated basis
        estimateHardCost:
          estimateFacts?.projectedHard && estimateFacts.projectedHard > 0
            ? estimateFacts.projectedHard
            : estimateFacts?.hard ?? 0,
        estimateSoftCost:
          estimateFacts?.projectedSoft && estimateFacts.projectedSoft > 0
            ? estimateFacts.projectedSoft
            : estimateFacts?.soft ?? 0,
        presetHardPerSf: preset.hardPerSf,
        presetSoftPct: preset.softPct,
        landCost: landFromDb,
        arv,
        scheduleMonths: scheduleMonths ?? null,
        overrides,
        actuals,
        holdingActuals: holdingRecord,
        financingActuals: financingRecord,
      }),
    [
      envelopeSf,
      estimateFacts,
      defaultLivingSf,
      preset,
      landFromDb,
      arv,
      scheduleMonths,
      overrides,
      actuals,
      holdingRecord,
      financingRecord,
    ],
  );

  return {
    preset,
    overrides,
    acquisition,
    estimateFacts,
    scheduleMonths: scheduleMonths ?? null,
    hasLinkedSchedule,
    envelopeSf,
    defaultLivingSf,
    arv,
    landFromDb,
    actuals,
    settlementVerified,
    settlementRequired,
    holdingRecord,
    financingRecord,
    uw,
  };
}

/** Local purchase-price editing state kept in sync with the DB value. */
export function useLocalAcquisitionPrice(purchasePrice: number | null | undefined) {
  const [localAcq, setLocalAcq] = useState<number | "" | null>(null);
  useEffect(() => {
    setLocalAcq(purchasePrice ?? "");
  }, [purchasePrice]);
  return [localAcq, setLocalAcq] as const;
}
