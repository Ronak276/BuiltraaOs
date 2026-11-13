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
}

function configKey(parentId: string) {
  return `deal_subdivision_config:${parentId}`;
}

function childMappingKey(childId: string) {
  return `deal_child_subdivision:${childId}`;
}

export async function setDealChildParentMapping(childId: string, parentId: string): Promise<void> {
  try {
    await (supabaseAdmin as any).from("app_settings").upsert(
      {
        key: childMappingKey(childId),
        value: parentId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" }
    );
  } catch (err) {
    console.warn("Failed to write deal child mapping:", err);
  }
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

export async function writeDealSubdivisionConfig(config: DealSubdivisionConfig): Promise<void> {
  try {
    await (supabaseAdmin as any).from("app_settings").upsert(
      {
        key: configKey(config.parent_id),
        value: JSON.stringify(config),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" }
    );
  } catch (err) {
    console.warn("Failed to write deal subdivision config:", err);
  }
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
  lotCount: number;
  allocationBasis?: DealAllocationBasis;
  models?: string[];
  sharedSiteworkBudget?: number;
  lots?: LotChildInput[];
  userId: string;
}

/** Core logic for creating a parent deal with lots */
export async function createParentDealWithLotsInternal(params: CreateParentDealWithLotsParams) {
  const { userId } = params;
  const lotCount = Math.max(Number(params.lotCount) || 3, 1);
  const allocationBasis: DealAllocationBasis = params.allocationBasis || "even";
  const addressBase = params.address?.trim() || params.name.trim();
  const siteworkBudget = typeof params.sharedSiteworkBudget === "number" ? Math.max(0, params.sharedSiteworkBudget) : 0;

  // 1. Create Parent Deal with valid status 'Feasibility'
  let parent: any = null;
  try {
    const res = await (supabaseAdmin as any)
      .from("deals")
      .insert({
        address: addressBase,
        model_name: params.name.trim(),
        city: params.city?.trim() || "Austin",
        state: params.state?.trim() || "TX",
        status: "Feasibility",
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
        model_name: params.name.trim(),
        city: params.city?.trim() || "Austin",
        state: params.state?.trim() || "TX",
        status: "Feasibility",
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

  const defaultModels = params.models?.length
    ? params.models
    : ["Model A - The Cypress (2,400 SF)", "Model B - The Magnolia (2,800 SF)"];

  for (let i = 1; i <= lotCount; i++) {
    const customLot = params.lots?.[i - 1];
    const lotNumber = customLot?.lotNumber?.trim() || `Lot ${i}`;
    const model = customLot?.modelName?.trim() || defaultModels[(i - 1) % defaultModels.length];
    const lotAddress = customLot?.address?.trim() || `${addressBase} - ${lotNumber}`;
    const arv = customLot?.arvEstimate && customLot.arvEstimate > 0
      ? customLot.arvEstimate
      : (i - 1) % 2 === 0 ? 550000 : 620000;

    let child: any = null;
    try {
      const res = await (supabaseAdmin as any)
        .from("deals")
        .insert({
          address: lotAddress,
          model_name: model,
          lot_number: lotNumber,
          parent_deal_id: parentId,
          is_parent: false,
          city: params.city?.trim() || parent.city || "Austin",
          state: params.state?.trim() || parent.state || "TX",
          status: "Feasibility",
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
          model_name: model,
          lot_number: lotNumber,
          city: params.city?.trim() || parent.city || "Austin",
          state: params.state?.trim() || parent.state || "TX",
          status: "Feasibility",
          strategy: "spec",
          arv_estimate: arv,
          owner_id: userId,
        })
        .select()
        .single();
      if (!res.error) child = res.data;
    }

    if (child) {
      childIds.push(child.id);
      await setDealChildParentMapping(child.id, parentId);
    }
  }

  const config: DealSubdivisionConfig = {
    parent_id: parentId,
    parent_name: params.name,
    is_parent: true,
    allocation_basis: allocationBasis,
    shared_costs: sharedCosts,
    lot_ids: childIds,
  };
  await writeDealSubdivisionConfig(config);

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
    address?: string;
    city?: string;
    state?: string;
    lotCount: number;
    allocationBasis?: DealAllocationBasis;
    models?: string[];
    sharedSiteworkBudget?: number;
    lots?: LotChildInput[];
  }) => data)
  .handler(async ({ data, context }) => {
    const userId = (context as any).userId as string;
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

  // Extract square footage for pro-rata calculation if available in model_name (e.g. "2,400 SF")
  const parseSf = (modelName?: string | null): number => {
    if (!modelName) return 2400;
    const m = modelName.match(/([\d,]+)\s*(?:sq\s*ft|sf)/i);
    if (m && m[1]) {
      const num = parseFloat(m[1].replace(/,/g, ""));
      if (!isNaN(num) && num > 0) return num;
    }
    return 2400;
  };

  const totalSf = childDeals.reduce((sum, cd) => sum + parseSf(cd.model_name), 0);

  const lots = childDeals.map((cd, idx) => {
    let allocatedCost = 0;
    if (totalSharedCost > 0) {
      if (allocBasis === "sf_pro_rata" && totalSf > 0) {
        const lotSf = parseSf(cd.model_name);
        allocatedCost = Math.round((lotSf / totalSf) * totalSharedCost);
      } else {
        allocatedCost = Math.round(totalSharedCost / lotCount);
      }
    }

    return {
      id: cd.id,
      lot_number: cd.lot_number || `Lot ${idx + 1}`,
      address: cd.address,
      model_name: cd.model_name || "Model A",
      arv: Number(cd.arv_estimate) || 0,
      allocated_shared_cost: allocatedCost,
      status: cd.status,
    };
  });

  const costPerLot = lotCount > 0 ? Math.round(totalSharedCost / lotCount) : 0;

  return {
    parentDealId: parentId,
    parentName,
    isParent,
    allocationBasis: allocBasis,
    sharedCosts,
    totalSharedCost,
    costPerLot,
    lots,
  };
}

/** Get deal subdivision rollup info */
export const getDealSubdivisionRollup = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: { dealId: string }) => data)
  .handler(async ({ data }) => {
    return getDealSubdivisionRollupInternal(data.dealId);
  });

