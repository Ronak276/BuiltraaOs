import { supabase } from "@/integrations/supabase/client";

/**
 * Move a deal into construction: find or create the project that represents it,
 * then link the two. Safe to call twice — an existing project is reused and updated.
 */
export async function convertDealToProject(dealId: string): Promise<string> {
  const { data: deal, error: dealErr } = await supabase
    .from("deals")
    .select("id, address, city, state, arv_estimate, project_id, owner_id, max_buildable_sf, strategy, zoning_code, feasibility_data")
    .eq("id", dealId)
    .maybeSingle();
  if (dealErr) throw new Error(dealErr.message);
  if (!deal) throw new Error("Deal not found");

  let projectId = deal.project_id as string | null;

  if (!projectId) {
    const { data: existing } = await supabase
      .from("projects")
      .select("id, name")
      .or(`deal_id.eq.${dealId},source_deal_id.eq.${dealId}`)
      .limit(1)
      .maybeSingle();
    projectId = existing?.id ?? null;
  }

  // Carry over the newest estimate on the deal, if there is one.
  const { data: est } = await supabase
    .from("estimates")
    .select("id, params, name")
    .eq("deal_id", dealId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const projectName = [deal.address, deal.city].filter(Boolean).join(", ") || deal.address || "New project";
  const estParams = (est?.params ?? {}) as Record<string, unknown>;
  const livingSf =
    typeof estParams.living_sf === "number"
      ? estParams.living_sf
      : typeof estParams.total_sf === "number"
      ? estParams.total_sf
      : typeof deal.max_buildable_sf === "number"
      ? deal.max_buildable_sf
      : null;

  const beds = typeof estParams.bedrooms === "number" ? estParams.bedrooms : null;
  const baths = typeof estParams.bathrooms === "number" ? estParams.bathrooms : null;
  const propType =
    typeof estParams.asset_type === "string"
      ? estParams.asset_type.toUpperCase()
      : "Single Family";
  const contractVal = typeof deal.arv_estimate === "number" ? deal.arv_estimate : null;
  const desc = [deal.address, deal.city, deal.state].filter(Boolean).join(", ") || null;

  if (!projectId) {
    const { data: created, error: insErr } = await supabase
      .from("projects")
      .insert({
        owner_id: deal.owner_id,
        name: projectName,
        deal_id: dealId,
        source_deal_id: dealId,
        estimate_id: est?.id ?? null,
        current_phase: "Pre-Construction",
        phase: "Pre-Construction",
        converted_from_deal: true,
        contract_value: contractVal,
        finished_living_sf: livingSf,
        bedrooms: beds,
        bathrooms: baths,
        property_type: propType,
        description: desc,
      })
      .select("id")
      .single();
    if (insErr) throw new Error(insErr.message);
    projectId = created.id;
  } else {
    // If project already exists, heal and backfill missing or stale fields
    const patch: Record<string, unknown> = {
      deal_id: dealId,
      source_deal_id: dealId,
    };
    if (projectName) patch.name = projectName;
    if (contractVal != null) patch.contract_value = contractVal;
    if (livingSf != null) patch.finished_living_sf = livingSf;
    if (beds != null) patch.bedrooms = beds;
    if (baths != null) patch.bathrooms = baths;
    if (propType) patch.property_type = propType;
    if (est?.id) patch.estimate_id = est.id;
    if (desc) patch.description = desc;

    await supabase.from("projects").update(patch as never).eq("id", projectId);
  }

  const { error: updErr } = await supabase
    .from("deals")
    .update({ project_id: projectId, converted_to_project: true })
    .eq("id", dealId);
  if (updErr) throw new Error(updErr.message);

  if (est?.id) {
    await supabase.from("estimates").update({ project_id: projectId }).eq("id", est.id);
    await supabase.from("schedules").update({ project_id: projectId }).eq("estimate_id", est.id);
  }
  await supabase.from("schedules").update({ project_id: projectId }).eq("deal_id", dealId);

  return projectId;
}

/** Portfolio phases beyond the evaluation pipeline. Each one is a single stage. */
export const ACTIVE_PROJECT_PHASES = [
  "preconstruction",
  "permitting",
  "construction",
  "disposition",
  "completed",
] as const;

export type DealLifecycle = "pipeline" | (typeof ACTIVE_PROJECT_PHASES)[number];

export const DEAL_LIFECYCLE_LABELS: Record<DealLifecycle, string> = {
  pipeline: "Pipeline",
  preconstruction: "Pre-Construction",
  permitting: "Permitting",
  construction: "Under Construction",
  disposition: "Disposition",
  completed: "Completed",
};

export function mapLifecycleToProjectPhase(phase: DealLifecycle): "Pre-Construction" | "Horizontal" | "Vertical" | "Closeout" {
  switch (phase) {
    case "preconstruction":
    case "permitting":
      return "Pre-Construction";
    case "construction":
      return "Vertical";
    case "disposition":
    case "completed":
      return "Closeout";
    default:
      return "Pre-Construction";
  }
}

/**
 * Move a property between portfolio phases. Entering any active phase turns the
 * deal into a project (idempotent); returning to pipeline just unsets the phase.
 */
export async function setDealLifecycle(
  dealId: string,
  phase: DealLifecycle,
): Promise<string | null> {
  let projectId: string | null = null;
  if (phase !== "pipeline") {
    projectId = await convertDealToProject(dealId);
  }
  if (projectId) {
    const phaseLabel = DEAL_LIFECYCLE_LABELS[phase] || "Pre-Construction";
    const validPhase = mapLifecycleToProjectPhase(phase);
    await supabase.from("projects").update({ current_phase: phaseLabel, phase: validPhase }).eq("id", projectId);
  }
  const patch: Record<string, any> = {
    lifecycle: phase,
    converted_to_project: phase !== "pipeline",
  };
  // When moving to an active project phase, synchronize status to Decision and decision to Go
  if (phase !== "pipeline") {
    patch.status = "Decision";
    patch.decision = "Go";
  }
  const { error } = await supabase.from("deals").update(patch).eq("id", dealId);
  if (error) throw new Error(error.message);
  return projectId;
}


