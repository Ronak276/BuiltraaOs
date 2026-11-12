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
  }) => data)
  .handler(async ({ data, context }) => {
    const userId = (context as any).userId as string;
    const lotCount = Math.max(Number(data.lotCount) || 3, 1);
    const allocationBasis: DealAllocationBasis = data.allocationBasis || "even";
    const addressBase = data.address?.trim() || data.name.trim();

    // 1. Create Parent Deal
    let parent: any = null;
    try {
      const res = await (supabaseAdmin as any)
        .from("deals")
        .insert({
          address: addressBase,
          model_name: data.name.trim(),
          city: data.city?.trim() || "Austin",
          state: data.state?.trim() || "TX",
          status: "Evaluation",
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
          model_name: data.name.trim(),
          city: data.city?.trim() || "Austin",
          state: data.state?.trim() || "TX",
          status: "Evaluation",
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

    // Default shared cost item
    const initialSharedCost: DealSharedSiteCostItem = {
      id: crypto.randomUUID(),
      name: "Site Clearing, Grading & Civil Infrastructure",
      amount: 90000,
      category: "Site Work",
      created_at: new Date().toISOString(),
    };

    const defaultModels = data.models?.length
      ? data.models
      : ["Model A - The Cypress (2,400 SF)", "Model B - The Magnolia (2,800 SF)"];

    for (let i = 1; i <= lotCount; i++) {
      const lotNumber = `Lot ${i}`;
      const model = defaultModels[(i - 1) % defaultModels.length];
      const lotAddress = `${100 + i * 2} ${addressBase.split(" ")[0]} Way`;
      const arv = (i - 1) % 2 === 0 ? 550000 : 620000;

      let child: any = null;
      try {
        const res = await (supabaseAdmin as any)
          .from("deals")
          .insert({
            address: `${lotAddress} (${lotNumber})`,
            model_name: model,
            lot_number: lotNumber,
            parent_deal_id: parentId,
            is_parent: false,
            city: data.city?.trim() || parent.city || "Austin",
            state: data.state?.trim() || parent.state || "TX",
            status: "Evaluation",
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
            address: `${lotAddress} (${lotNumber})`,
            model_name: model,
            lot_number: lotNumber,
            city: data.city?.trim() || parent.city || "Austin",
            state: data.state?.trim() || parent.state || "TX",
            status: "Evaluation",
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
      parent_name: data.name,
      is_parent: true,
      allocation_basis: allocationBasis,
      shared_costs: [initialSharedCost],
      lot_ids: childIds,
    };
    await writeDealSubdivisionConfig(config);

    return {
      success: true,
      parentDealId: parentId,
      childDealIds: childIds,
    };
  });

/** Get deal subdivision rollup info */
export const getDealSubdivisionRollup = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: { dealId: string }) => data)
  .handler(async ({ data }) => {
    const dealId = data.dealId;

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
    const costPerLot = Math.round(totalSharedCost / lotCount);

    const lots = childDeals.map((cd, idx) => ({
      id: cd.id,
      lot_number: cd.lot_number || `Lot ${idx + 1}`,
      address: cd.address,
      model_name: cd.model_name || "Model A",
      arv: Number(cd.arv_estimate) || 0,
      allocated_shared_cost: costPerLot,
      status: cd.status,
    }));

    return {
      parentDealId: parentId,
      parentName,
      isParent,
      allocationBasis: config?.allocation_basis || "even",
      sharedCosts,
      totalSharedCost,
      costPerLot,
      lots,
    };
  });

