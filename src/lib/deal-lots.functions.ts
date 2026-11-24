import { parseDealIntakeStage, type DealIntakeStage } from "@/lib/deal-intake";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type DealAllocationBasis = "even" | "sf_pro_rata" | "manual";

export interface DealSharedSiteCostItem {
  id: string;
  name: string;
  amount: number;
  category?: string;
  created_at?: string;
}

export interface DealSubdivisionConfig {
  parent_id: string;
  parent_name: string;
  is_parent: boolean;
  allocation_basis: DealAllocationBasis;
  shared_costs: DealSharedSiteCostItem[];
  lot_ids: string[];
  lot_meta?: Record<string, LotChildInput & { permit?: { status: "Pending" } }>;
}

function configKey(parentId: string) {
  return `deal_subdivision_config:${parentId}`;
}

function childMappingKey(childId: string) {
  return `deal_child_subdivision:${childId}`;
}

export async function getDealChildParentMapping(childId: string): Promise<string | null> {
  try {
    const { data } = await (supabaseAdmin as any)
      .from("app_settings")
      .select("value")
      .eq("key", childMappingKey(childId))
      .maybeSingle();
    return data?.value || null;
  } catch {
    return null;
  }
}

export async function readDealSubdivisionConfig(parentId: string): Promise<DealSubdivisionConfig | null> {
  try {
    const { data } = await (supabaseAdmin as any)
      .from("app_settings")
      .select("value")
      .eq("key", configKey(parentId))
      .maybeSingle();

    if (data?.value) {
      return JSON.parse(data.value) as DealSubdivisionConfig;
    }
  } catch {}
  return null;
}

export interface LotChildInput {
  lotNumber?: string;
  address?: string;
  modelName?: string;
  livingSf?: number;
  lotSf?: number;
  arvEstimate?: number;
}

export interface CreateParentDealWithLotsParams {
  name: string;
  address?: string;
  city?: string;
  state?: string;
  customerId?: string;
  lotCount: number;
  allocationBasis?: DealAllocationBasis;
  models?: string[];
  sharedSiteworkBudget?: number;
  lots?: LotChildInput[];
  userId: string;
  stage?: DealIntakeStage;
}

/** Core logic for creating a parent deal with lots */
export async function createParentDealWithLotsInternal(params: CreateParentDealWithLotsParams) {
  const { userId } = params;
  const stage = params.stage ?? "Feasibility";
  const lotCount = Math.max(Number(params.lotCount) || 3, 1);
  const allocationBasis: DealAllocationBasis = params.allocationBasis || "even";
  const addressBase = params.address?.trim() || params.name.trim();
  const siteworkBudget = typeof params.sharedSiteworkBudget === "number" ? Math.max(0, params.sharedSiteworkBudget) : 0;

  if (allocationBasis === "sf_pro_rata" && siteworkBudget > 0 &&
      Array.from({ length: lotCount }, (_, index) => params.lots?.[index]?.livingSf).some((sf) => !sf || !Number.isFinite(sf) || sf <= 0)) {
    throw new Error("Enter Living SF for each lot to allocate sitework by SF.");
  }

  // 1. Create Parent Deal with valid status 'Feasibility'
  let parent: any = null;
  try {
    const res = await (supabaseAdmin as any)
      .from("deals")
      .insert({
        address: addressBase,
        ...(params.customerId ? { customer_id: params.customerId } : {}),
        model_name: params.name.trim(),
        city: params.city?.trim() || null,
        state: params.state?.trim() || null,
        status: stage,
        decision: null,
        strategy: "subdivide",
        is_parent: true,
        owner_id: userId,
      })
      .select()
      .single();
    if (!res.error) parent = res.data;
  } catch {}

  if (!parent) {
    const res = await (supabaseAdmin as any)
      .from("deals")
      .insert({
        address: addressBase,
        ...(params.customerId ? { customer_id: params.customerId } : {}),
        model_name: params.name.trim(),
        city: params.city?.trim() || null,
        state: params.state?.trim() || null,
        status: stage,
        decision: null,
        strategy: "subdivide",
        owner_id: userId,
      })
      .select()
      .single();
    if (res.error) throw new Error(`Failed to create parent deal: ${res.error.message}`);
    parent = res.data;
  }

  const parentId = parent.id;
  const childIds: string[] = [];
  const lotMeta: NonNullable<DealSubdivisionConfig["lot_meta"]> = {};

  // Shared cost items: Use user-provided sitework budget if > 0
  const sharedCosts: DealSharedSiteCostItem[] = [];
  if (siteworkBudget > 0) {
    sharedCosts.push({
      id: crypto.randomUUID(),
      name: "Site Clearing, Grading & Civil Infrastructure",
      amount: siteworkBudget,
      category: "Site Work",
      created_at: new Date().toISOString(),
    });
  }

  try {
    for (let i = 1; i <= lotCount; i++) {
      const customLot = params.lots?.[i - 1];
      const lotNumber = customLot?.lotNumber?.trim() || `Lot ${i}`;
      const model = customLot?.modelName?.trim() || null;
      const lotAddress = customLot?.address?.trim() || `${addressBase} - ${lotNumber}`;
      const livingSf = customLot?.livingSf && customLot.livingSf > 0 ? customLot.livingSf : undefined;
      const arv = customLot?.arvEstimate && customLot.arvEstimate > 0 ? customLot.arvEstimate : null;

      let child: any = null;
      try {
        const res = await (supabaseAdmin as any)
          .from("deals")
          .insert({
            address: lotAddress,
            ...(params.customerId ? { customer_id: params.customerId } : {}),
            model_name: model,
            lot_number: lotNumber,
            parent_deal_id: parentId,
            is_parent: false,
            city: params.city?.trim() || null,
            state: params.state?.trim() || null,
            status: stage,
            strategy: "spec",
            arv_estimate: arv,
            owner_id: userId,
          })
          .select()
          .single();
        if (!res.error) child = res.data;
      } catch {}

      if (!child) {
        const res = await (supabaseAdmin as any)
          .from("deals")
          .insert({
            address: lotAddress,
            ...(params.customerId ? { customer_id: params.customerId } : {}),
            model_name: model,
            lot_number: lotNumber,
            city: params.city?.trim() || null,
            state: params.state?.trim() || null,
            status: stage,
            strategy: "spec",
            arv_estimate: arv,
            owner_id: userId,
          })
          .select()
          .single();
        if (res.error) throw new Error(`Failed to create ${lotNumber}: ${res.error.message}`);
        child = res.data;
      }

      if (!child) throw new Error(`Failed to create ${lotNumber}`);
      childIds.push(child.id);
      lotMeta[child.id] = {
        lotNumber,
        address: lotAddress,
        modelName: model || undefined,
        livingSf,
        lotSf: customLot?.lotSf,
        arvEstimate: arv || undefined,
        permit: { status: "Pending" },
      };
    }

    const { data: estimates, error: estimateError } = await supabaseAdmin
      .from("estimates")
      .insert(childIds.map((id) => ({
        owner_id: userId,
        deal_id: id,
        name: `Estimate — ${lotMeta[id].address}`,
        status: "draft",
        estimate_type: "construction",
      })))
      .select("id, deal_id");
    if (estimateError || estimates?.length !== childIds.length) {
      throw new Error(estimateError?.message ?? "Failed to create estimates for all lots");
    }

    const startDate = new Date().toISOString().slice(0, 10);
    const { error: scheduleError } = await supabaseAdmin.from("schedules").insert(estimates.map((estimate) => ({
      owner_id: userId,
      deal_id: estimate.deal_id,
      estimate_id: estimate.id,
      title: `Schedule — ${lotMeta[estimate.deal_id!].address}`,
      schedule_type: "predevelopment",
      start_date: startDate,
    })));
    if (scheduleError) throw new Error(scheduleError.message);

    const config: DealSubdivisionConfig = {
      parent_id: parentId,
      parent_name: params.name,
      is_parent: true,
      allocation_basis: allocationBasis,
      shared_costs: sharedCosts,
      lot_ids: childIds,
      lot_meta: lotMeta,
    };
    const { error: configError } = await (supabaseAdmin as any).from("app_settings").upsert([
      { key: configKey(parentId), value: JSON.stringify(config) },
      ...childIds.map((id) => ({ key: childMappingKey(id), value: parentId })),
    ], { onConflict: "key" });
    if (configError) throw new Error(configError.message);

  } catch (error) {
    // Delete dependent records before deals, since their deal foreign keys are nullable.
    if (childIds.length) {
      const results = await Promise.all([
        supabaseAdmin.from("schedules").delete().eq("owner_id", userId).in("deal_id", childIds),
        supabaseAdmin.from("estimates").delete().eq("owner_id", userId).in("deal_id", childIds),
      ]);
      for (const result of results) {
        if (result.error) console.error("Failed to clean up subdivision records:", result.error);
      }
    }
    const { error: cleanupError } = await supabaseAdmin.from("deals").delete()
      .eq("owner_id", userId).in("id", [parentId, ...childIds]);
    if (cleanupError) console.error("Failed to clean up subdivision deals:", cleanupError);
    throw error;
  }

  return {
    success: true,
    parentDealId: parentId,
    childDealIds: childIds,
  };
}

/** Create a parent deal with N child lots in deals table */
export const createParentDealWithLots = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: {
    name: string;
    stage?: DealIntakeStage;
    address?: string;
    city?: string;
    state?: string;
    customerId?: string;
    lotCount: number;
    allocationBasis?: DealAllocationBasis;
    models?: string[];
    sharedSiteworkBudget?: number;
    lots?: LotChildInput[];
  }) => {
    const stage = parseDealIntakeStage(data.stage);
    if (data.stage !== undefined && !stage) throw new Error("Choose a valid deal stage.");
    return { ...data, stage };
  })
  .handler(async ({ data, context }) => {
    const userId = (context as any).userId as string;
    if (data.customerId) {
      const { data: customer } = await context.supabase.from("company_contacts").select("id").eq("id", data.customerId).maybeSingle();
      if (!customer) throw new Error("Choose an accessible customer.");
    }
    return createParentDealWithLotsInternal({ ...data, userId });
  });

/** Internal calculation for deal subdivision rollup */
export async function getDealSubdivisionRollupInternal(dealId: string) {
  const { data: deal } = await (supabaseAdmin as any)
    .from("deals")
    .select("*")
    .eq("id", dealId)
    .maybeSingle();

  if (!deal) return null;

  let parentId = dealId;
  let isParent = false;

  let config = await readDealSubdivisionConfig(dealId);
  if (config && (config.is_parent || config.parent_id === dealId)) {
    isParent = true;
    parentId = dealId;
  } else {
    const childParentId = await getDealChildParentMapping(dealId);
    if (childParentId) {
      parentId = childParentId;
      isParent = false;
      config = await readDealSubdivisionConfig(parentId);
    } else if (deal.parent_deal_id) {
      parentId = deal.parent_deal_id;
      isParent = false;
      config = await readDealSubdivisionConfig(parentId);
    } else if (Boolean(deal.is_parent)) {
      isParent = true;
      parentId = dealId;
    }
  }

  if (!config && !isParent && !deal.parent_deal_id) {
    return null;
  }

  let parentName = deal.model_name || deal.address;
  if (!isParent && parentId !== dealId) {
    const { data: parentDeal } = await (supabaseAdmin as any)
      .from("deals")
      .select("address, model_name")
      .eq("id", parentId)
      .maybeSingle();
    if (parentDeal) parentName = parentDeal.model_name || parentDeal.address;
  }

  let childDeals: any[] = [];
  try {
    const { data: dbChildren } = await (supabaseAdmin as any)
      .from("deals")
      .select("*")
      .eq("parent_deal_id", parentId)
      .order("created_at", { ascending: true });
    if (dbChildren && dbChildren.length > 0) childDeals = dbChildren;
  } catch {}

  if (childDeals.length === 0 && config?.lot_ids && config.lot_ids.length > 0) {
    try {
      const { data: byIds } = await (supabaseAdmin as any)
        .from("deals")
        .select("*")
        .in("id", config.lot_ids);
      if (byIds) childDeals = byIds;
    } catch {}
  }

  const sharedCosts: DealSharedSiteCostItem[] = config?.shared_costs || [];
  const totalSharedCost = sharedCosts.reduce((s, c) => s + (Number(c.amount) || 0), 0);
  const lotCount = Math.max(childDeals.length, 1);
  const allocBasis = config?.allocation_basis || "even";

  const getSf = (id: string) => Number(config?.lot_meta?.[id]?.livingSf) || 0;
  const totalSf = childDeals.reduce((sum, child) => sum + getSf(child.id), 0);
  const allocationReady = allocBasis !== "sf_pro_rata" || childDeals.every((child) => getSf(child.id) > 0);

  // Exact math with remainder distribution to ensure sum matches exactly
  let allocatedRunningSum = 0;
  const lots = childDeals.map((cd, idx) => {
    let allocatedCost = 0;
    const isLast = idx === childDeals.length - 1;
    const lotSf = getSf(cd.id);

    if (totalSharedCost > 0 && allocationReady) {
      if (allocBasis === "sf_pro_rata" && totalSf > 0) {
        if (isLast) {
          allocatedCost = Math.max(0, totalSharedCost - allocatedRunningSum);
        } else {
          allocatedCost = Math.round((lotSf / totalSf) * totalSharedCost);
          allocatedRunningSum += allocatedCost;
        }
      } else {
        if (isLast) {
          allocatedCost = Math.max(0, totalSharedCost - allocatedRunningSum);
        } else {
          allocatedCost = Math.round(totalSharedCost / lotCount);
          allocatedRunningSum += allocatedCost;
        }
      }
    }

    const meta = config?.lot_meta?.[cd.id];
    const sfPercent = totalSf > 0 ? Number(((lotSf / totalSf) * 100).toFixed(2)) : 0;

    return {
      id: cd.id,
      lot_number: cd.lot_number || `Lot ${idx + 1}`,
      address: cd.address,
      model_name: cd.model_name || meta?.model_name || "Unassigned",
      living_sf: lotSf,
      sf_percentage: sfPercent,
      arv: Number(cd.arv_estimate) || 0,
      allocated_shared_cost: allocatedCost,
      status: cd.status,
      permit: meta?.permit ?? null,
    };
  });

  const costPerLot = lotCount > 0 ? Math.round(totalSharedCost / lotCount) : 0;

  return {
    parentDealId: parentId,
    parentName,
    isParent,
    allocationBasis: allocBasis,
    allocationReady,
    sharedCosts,
    totalSharedCost,
    totalSf,
    costPerLot,
    lots,
  };
}

/** Get deal subdivision rollup info */
export const getDealSubdivisionRollup = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: { dealId: string }) => data)
  .handler(async ({ data, context }) => {
    const visible = await context.supabase.from("deals").select("id").eq("id", data.dealId).maybeSingle();
    if (visible.error || !visible.data) throw new Error("Deal financial access required.");
    return getDealSubdivisionRollupInternal(data.dealId);
  });

