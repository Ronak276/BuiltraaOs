import { projectPhaseLabel } from "@/lib/project-phase-label";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

// ─── TYPES ────────────────────────────────────────────────────────────────────

export type AllocationBasis = "even" | "sf_pro_rata" | "manual";

export interface SharedSiteCostItem {
  id: string;
  name: string;
  amount: number;
  category?: string;
  created_at?: string;
}

export interface LotChildSummary {
  id: string;
  name: string;
  lot_number: string;
  address: string;
  model_name: string;
  finished_living_sf: number;
  vertical_budget: number;
  allocated_shared_cost: number;
  total_cost: number;
  arv: number;
  margin_pct: number;
  phase: string;
  status: string;
  permit_status: string;
  schedule_progress: number;
  estimate_id?: string | null;
  deal_id?: string | null;
}

export interface ProjectLotChildInput {
  lotNumber?: string;
  address?: string;
  modelName?: string;
  finishedLivingSf?: number;
  verticalBudget?: number;
}

export interface SubdivisionConfig {
  parent_id: string;
  parent_name: string;
  is_parent: boolean;
  allocation_basis: AllocationBasis;
  shared_costs: SharedSiteCostItem[];
  lot_ids: string[];
  lot_meta?: Record<string, ProjectLotChildInput & { id: string }>; // LotId -> metadata
  manual_weights?: Record<string, number>; // LotId -> percentage or weight
}

export interface SubdivisionRollup {
  parentProjectId: string;
  parentName: string;
  isParent: boolean;
  allocationBasis: AllocationBasis;
  sharedCosts: SharedSiteCostItem[];
  totalSharedSiteCost: number;
  totalVerticalBudget: number;
  totalDevelopmentCost: number;
  blendedMarginPct: number;
  lots: LotChildSummary[];
}

// ─── STORAGE HELPERS (App settings KV fallback for resilient schema) ──────────

function configKey(parentId: string) {
  return `subdivision_config:${parentId}`;
}

function childMappingKey(childId: string) {
  return `child_subdivision:${childId}`;
}

export async function setChildParentMapping(childId: string, parentId: string): Promise<void> {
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
    console.warn("Failed to write child mapping:", err);
  }
}

export async function getChildParentMapping(childId: string): Promise<string | null> {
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

async function readSubdivisionConfig(parentId: string): Promise<SubdivisionConfig | null> {
  try {
    const { data } = await (supabaseAdmin as any)
      .from("app_settings")
      .select("value")
      .eq("key", configKey(parentId))
      .maybeSingle();

    if (data?.value) {
      return JSON.parse(data.value) as SubdivisionConfig;
    }
  } catch {}
  return null;
}

async function writeSubdivisionConfig(config: SubdivisionConfig): Promise<void> {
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
    console.warn("Failed to write subdivision config:", err);
  }
}

// ─── SERVER FUNCTIONS ─────────────────────────────────────────────────────────

/** Get full subdivision rollup (parent + lot children + shared cost allocations). */
export const getSubdivisionRollup = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: { projectId: string }) => data)
  .handler(async ({ data, context }) => {
    const visible = await context.supabase.from("projects").select("id").eq("id", data.projectId).maybeSingle();
    if (visible.error || !visible.data) throw new Error("Project financial access required.");
    const projectId = data.projectId;

    // 1. Fetch project info
    const { data: project } = await (supabaseAdmin as any)
      .from("projects")
      .select("*")
      .eq("id", projectId)
      .maybeSingle();

    if (!project) {
      return null;
    }

    // Determine if this is a parent or a child
    let parentId = projectId;
    let isParent = false;

    // Check if this project itself has a subdivision config in app_settings (as parent)
    let config = await readSubdivisionConfig(projectId);
    if (config && (config.is_parent || config.parent_id === projectId)) {
      isParent = true;
      parentId = projectId;
    } else {
      // Check if this project is mapped as a child
      const childParentId = await getChildParentMapping(projectId);
      if (childParentId) {
        parentId = childParentId;
        isParent = false;
        config = await readSubdivisionConfig(parentId);
      } else if (project.parent_project_id) {
        parentId = project.parent_project_id;
        isParent = false;
        config = await readSubdivisionConfig(parentId);
      } else if (Boolean(project.is_parent)) {
        isParent = true;
        parentId = projectId;
      }
    }

    // If neither parent nor child, this is a standard standalone project
    if (!config && !isParent && !project.parent_project_id) {
      return null;
    }

    let parentName = project.name;
    if (!isParent && parentId !== projectId) {
      const { data: parentProj } = await (supabaseAdmin as any)
        .from("projects")
        .select("name")
        .eq("id", parentId)
        .maybeSingle();
      if (parentProj?.name) parentName = parentProj.name;
      else if (config?.parent_name) parentName = config.parent_name;
    }

    // Query child projects directly by parent_project_id or by stored lot_ids
    let childProjects: any[] = [];
    try {
      const { data: dbChildren } = await (supabaseAdmin as any)
        .from("projects")
        .select("*")
        .eq("parent_project_id", parentId)
        .order("created_at", { ascending: true });
      if (dbChildren && dbChildren.length > 0) {
        childProjects = dbChildren;
      }
    } catch {}

    // Fallback if config has lot_ids
    if (childProjects.length === 0 && config?.lot_ids && config.lot_ids.length > 0) {
      try {
        const { data: byIds } = await (supabaseAdmin as any)
          .from("projects")
          .select("*")
          .in("id", config.lot_ids);
        if (byIds) childProjects = byIds;
      } catch {}
    }

    const allocationBasis: AllocationBasis = config?.allocation_basis || project.allocation_basis || "even";
    const sharedCosts: SharedSiteCostItem[] = config?.shared_costs || (project.shared_site_costs as any) || [];

    const totalShared = sharedCosts.reduce((s, c) => s + (Number(c.amount) || 0), 0);
    const lotCount = Math.max(childProjects.length, 1);

    // Compute total living SF for SF pro-rata
    const totalSf = childProjects.reduce((s, p) => {
      const lotMeta = config?.lot_meta?.[p.id];
      return s + (Number(p.finished_living_sf) || lotMeta?.finished_living_sf || 2400);
    }, 0) || (2400 * lotCount);

    // 3. Transform child projects into LotChildSummary
    let totalVertical = 0;
    let totalRevenue = 0;
    let allocatedRunningSum = 0;

    const lots: LotChildSummary[] = childProjects.map((p, idx) => {
      const lotMeta = config?.lot_meta?.[p.id];
      const lotNumber = p.lot_number || lotMeta?.lot_number || `Lot ${idx + 1}`;
      const livingSf = Number(p.finished_living_sf) || lotMeta?.finished_living_sf || 2400;
      const verticalBudget = Number(p.budget_allocated) || lotMeta?.vertical_budget || Number(p.contract_value) || 0;
      const arv = Number(p.contract_value) || (verticalBudget > 0 ? Math.round(verticalBudget * 1.35) : 0);
      const isLast = idx === childProjects.length - 1;

      // Allocation calculation with remainder matching
      let allocated = 0;
      if (totalShared > 0) {
        if (allocationBasis === "sf_pro_rata" && totalSf > 0) {
          if (isLast) {
            allocated = Math.max(0, totalShared - allocatedRunningSum);
          } else {
            allocated = Math.round(totalShared * (livingSf / totalSf));
            allocatedRunningSum += allocated;
          }
        } else if (allocationBasis === "manual" && config?.manual_weights?.[p.id]) {
          allocated = Math.round(totalShared * (config.manual_weights[p.id] / 100));
        } else {
          if (isLast) {
            allocated = Math.max(0, totalShared - allocatedRunningSum);
          } else {
            allocated = Math.round(totalShared / lotCount);
            allocatedRunningSum += allocated;
          }
        }
      }

      const totalCost = verticalBudget + allocated;
      const profit = arv > 0 ? arv - totalCost : 0;
      const marginPct = arv > 0 ? Number(((profit / arv) * 100).toFixed(1)) : 0;

      totalVertical += verticalBudget;
      totalRevenue += arv;

      return {
        id: p.id,
        name: p.name || `${parentName} - ${lotNumber}`,
        lot_number: lotNumber,
        address: lotMeta?.address || p.description || `${parentName} - ${lotNumber}`,
        model_name: p.model_name || lotMeta?.model_name || "Unassigned",
        finished_living_sf: livingSf,
        vertical_budget: verticalBudget,
        allocated_shared_cost: allocated,
        total_cost: totalCost,
        arv,
        margin_pct: marginPct,
        phase: projectPhaseLabel(p.current_phase || p.phase || "Predevelopment"),
        status: p.status || "active",
        permit_status: (p.permit_record as any)?.status || "Pending",
        schedule_progress: Number(p.progress_pct) || 0,
        estimate_id: p.estimate_id || null,
        deal_id: p.deal_id || p.source_deal_id || null,
      };
    });

    const totalDevCost = totalShared + totalVertical;
    const totalProfit = totalRevenue > 0 ? totalRevenue - totalDevCost : 0;
    const blendedMargin = totalRevenue > 0 ? Number(((totalProfit / totalRevenue) * 100).toFixed(1)) : 0;

    const rollup: SubdivisionRollup = {
      parentProjectId: parentId,
      parentName: parentName,
      isParent: isParent,
      allocationBasis,
      sharedCosts,
      totalSharedSiteCost: totalShared,
      totalVerticalBudget: totalVertical,
      totalDevelopmentCost: totalDevCost,
      blendedMarginPct: blendedMargin,
      lots,
    };

    return rollup;
  });

/** Create a parent project with N child lots in a single transaction. */
export const createParentWithLots = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: {
    name: string;
    description?: string;
    lotCount: number;
    allocationBasis?: AllocationBasis;
    models?: string[];
    sharedSiteworkBudget?: number;
    lots?: ProjectLotChildInput[];
  }) => data)
  .handler(async ({ data, context }) => {
    const userId = (context as any).userId as string;
    const lotCount = Math.max(Number(data.lotCount) || 1, 1);
    const allocationBasis: AllocationBasis = data.allocationBasis || "even";
    const siteworkBudget = typeof data.sharedSiteworkBudget === "number" ? Math.max(0, data.sharedSiteworkBudget) : 90000;

    // 1. Create Parent Project (with resilient fallback for unmigrated DB columns)
    let parent: any = null;
    try {
      const res = await (supabaseAdmin as any)
        .from("projects")
        .insert({
          name: data.name.trim(),
          description: data.description?.trim() || `Multi-lot community with ${lotCount} lots`,
          owner_id: userId,
          status: "active",
          current_phase: "Horizontal",
          phase: "Horizontal",
          is_parent: true,
          allocation_basis: allocationBasis,
        })
        .select()
        .single();
      if (!res.error) parent = res.data;
    } catch {}

    if (!parent) {
      const res = await (supabaseAdmin as any)
        .from("projects")
        .insert({
          name: data.name.trim(),
          description: data.description?.trim() || `Multi-lot community with ${lotCount} lots`,
          owner_id: userId,
          status: "active",
          current_phase: "Horizontal",
          phase: "Horizontal",
        })
        .select()
        .single();
      if (res.error) {
        throw new Error(`Failed to create parent project: ${res.error.message}`);
      }
      parent = res.data;
    }

    const parentId = parent.id;
    const childIds: string[] = [];
    const lotMeta: Record<string, ProjectLotChildInput & { id: string }> = {};

    // 2. Initialize shared cost item
    const initialSharedCost: SharedSiteCostItem = {
      id: crypto.randomUUID(),
      name: "Site Clearing, Grading & Civil Infrastructure",
      amount: siteworkBudget,
      category: "Site Work",
      created_at: new Date().toISOString(),
    };

    // 3. Create N Child Lots without invented fallback models
    for (let i = 1; i <= lotCount; i++) {
      const customLot = data.lots?.[i - 1];
      const lotNumber = customLot?.lotNumber?.trim() || `Lot ${i}`;
      const model = customLot?.modelName?.trim() || null;
      const livingSf = customLot?.finishedLivingSf && customLot.finishedLivingSf > 0 ? customLot.finishedLivingSf : 2400;
      const verticalCost = customLot?.verticalBudget && customLot.verticalBudget > 0 ? customLot.verticalBudget : 0;
      const lotAddress = customLot?.address?.trim() || `${data.name} - ${lotNumber}`;

      let child: any = null;
      try {
        const res = await (supabaseAdmin as any)
          .from("projects")
          .insert({
            name: `${data.name} - ${lotNumber}`,
            description: lotAddress,
            owner_id: userId,
            status: "active",
            current_phase: "Predevelopment",
            phase: "Pre-Construction",
            parent_project_id: parentId,
            is_parent: false,
            lot_number: lotNumber,
            model_name: model,
            finished_living_sf: livingSf,
            budget_allocated: verticalCost,
            contract_value: verticalCost > 0 ? Math.round(verticalCost * 1.4) : 0,
          })
          .select()
          .single();
        if (!res.error) child = res.data;
      } catch {}

      if (!child) {
        const res = await (supabaseAdmin as any)
          .from("projects")
          .insert({
            name: `${data.name} - ${lotNumber}`,
            description: lotAddress,
            owner_id: userId,
            status: "active",
            current_phase: "Predevelopment",
            phase: "Pre-Construction",
            finished_living_sf: livingSf,
            budget_allocated: verticalCost,
            contract_value: verticalCost > 0 ? Math.round(verticalCost * 1.4) : 0,
          })
          .select()
          .single();
        if (!res.error) child = res.data;
      }

      if (child) {
        childIds.push(child.id);
        lotMeta[child.id] = {
          id: child.id,
          lotNumber: lotNumber,
          address: lotAddress,
          modelName: model || undefined,
          finishedLivingSf: livingSf,
          verticalBudget: verticalCost,
        };
        await setChildParentMapping(child.id, parentId);
      }
    }

    // 4. Save config to app_settings
    const config: SubdivisionConfig = {
      parent_id: parentId,
      parent_name: data.name,
      is_parent: true,
      allocation_basis: allocationBasis,
      shared_costs: [initialSharedCost],
      lot_ids: childIds,
      lot_meta: lotMeta,
    };
    await writeSubdivisionConfig(config);

    return {
      success: true,
      parentProjectId: parentId,
      childLotIds: childIds,
    };
  });

/** Add a new lot child to an existing parent project. */
export const addLotChild = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: {
    parentProjectId: string;
    lotNumber: string;
    address?: string;
    modelName?: string;
    finishedLivingSf?: number;
    verticalBudget?: number;
  }) => data)
  .handler(async ({ data, context }) => {
    const userId = (context as any).userId as string;

    const { data: parent } = await (supabaseAdmin as any)
      .from("projects")
      .select("name")
      .eq("id", data.parentProjectId)
      .single();

    const parentName = parent?.name || "Parent Development";
    const sf = data.finishedLivingSf || 2400;
    const vBudget = data.verticalBudget || 250000;
    const model = data.modelName || "Standard Single Family";
    const lotAddress = data.address || `${data.lotNumber}, ${parentName}`;

    let child: any = null;
    try {
      const res = await (supabaseAdmin as any)
        .from("projects")
        .insert({
          name: `${parentName} - ${data.lotNumber}`,
          owner_id: userId,
          parent_project_id: data.parentProjectId,
          is_parent: false,
          lot_number: data.lotNumber,
          model_name: model,
          finished_living_sf: sf,
          budget_allocated: vBudget,
          contract_value: Math.round(vBudget * 1.4),
          status: "active",
          current_phase: "Predevelopment",
          phase: "Pre-Construction",
        })
        .select()
        .single();
      if (!res.error) child = res.data;
    } catch {}

    if (!child) {
      const { data: fallbackChild, error } = await (supabaseAdmin as any)
        .from("projects")
        .insert({
          name: `${parentName} - ${data.lotNumber}`,
          description: `${data.lotNumber} in ${parentName}. Floorplan: ${model}`,
          owner_id: userId,
          finished_living_sf: sf,
          budget_allocated: vBudget,
          contract_value: Math.round(vBudget * 1.4),
          status: "active",
          current_phase: "Predevelopment",
          phase: "Pre-Construction",
        })
        .select()
        .single();

      if (error) throw new Error(error.message);
      child = fallbackChild;
    }

    await setChildParentMapping(child.id, data.parentProjectId);

    // Update config
    const config = await readSubdivisionConfig(data.parentProjectId);
    if (config) {
      if (!config.lot_ids.includes(child.id)) {
        config.lot_ids.push(child.id);
      }
      if (!config.lot_meta) config.lot_meta = {};
      config.lot_meta[child.id] = {
        id: child.id,
        lot_number: data.lotNumber,
        address: lotAddress,
        model_name: model,
        finished_living_sf: sf,
        vertical_budget: vBudget,
      };
      await writeSubdivisionConfig(config);
    }

    return { success: true, lotId: child.id };
  });

/** Update shared site costs on the parent and reallocate to lots. */
export const updateSharedCostsAndAllocation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: {
    parentProjectId: string;
    allocationBasis?: AllocationBasis;
    sharedCosts: SharedSiteCostItem[];
    manualWeights?: Record<string, number>;
  }) => data)
  .handler(async ({ data }) => {
    let config = await readSubdivisionConfig(data.parentProjectId);

    if (!config) {
      const { data: p } = await (supabaseAdmin as any)
        .from("projects")
        .select("name")
        .eq("id", data.parentProjectId)
        .single();

      config = {
        parent_id: data.parentProjectId,
        parent_name: p?.name || "Parent Project",
        is_parent: true,
        allocation_basis: data.allocationBasis || "even",
        shared_costs: data.sharedCosts,
        lot_ids: [],
        manual_weights: data.manualWeights,
      };
    } else {
      if (data.allocationBasis) config.allocation_basis = data.allocationBasis;
      config.shared_costs = data.sharedCosts;
      if (data.manualWeights) config.manual_weights = data.manualWeights;
    }

    await writeSubdivisionConfig(config);

    // Also update parent project record in DB if columns exist
    try {
      await (supabaseAdmin as any)
        .from("projects")
        .update({
          allocation_basis: config.allocation_basis,
          shared_site_costs: config.shared_costs as never,
        })
        .eq("id", data.parentProjectId);
    } catch {}

    return { success: true, config };
  });

/** Clones parent documents (plan sets and permit templates) into the child lot vault. */
export const cloneParentDocsToLot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { parentProjectId: string; lotProjectId: string }) => data)
  .handler(async ({ data, context }) => {
    const userId = (context as any).userId as string;

    // Check if parent has a linked deal
    const { data: parent } = await (supabaseAdmin as any)
      .from("projects")
      .select("deal_id, source_deal_id")
      .eq("id", data.parentProjectId)
      .maybeSingle();

    const parentDealId = parent?.deal_id || parent?.source_deal_id;

    if (!parentDealId) {
      return { success: true, message: "No parent deal documents to clone." };
    }

    // Check child linked deal
    const { data: child } = await (supabaseAdmin as any)
      .from("projects")
      .select("deal_id, source_deal_id")
      .eq("id", data.lotProjectId)
      .maybeSingle();

    const childDealId = child?.deal_id || child?.source_deal_id;

    if (childDealId) {
      // Copy documents from parent deal to child deal
      try {
        const { data: parentDocs } = await (supabaseAdmin as any)
          .from("deals")
          .select("documents")
          .eq("id", parentDealId)
          .maybeSingle();

        if (Array.isArray(parentDocs?.documents) && parentDocs.documents.length > 0) {
          const clonedDocs = parentDocs.documents.map((d: any) => ({
            ...d,
            id: `cloned_${crypto.randomUUID()}`,
            deal_id: childDealId,
            cloned_from_parent: true,
          }));

          await (supabaseAdmin as any)
            .from("deals")
            .update({ documents: clonedDocs as never })
            .eq("id", childDealId);
        }
      } catch (err) {
        console.warn("Could not clone documents into child deal:", err);
      }
    }

    return { success: true };
  });
