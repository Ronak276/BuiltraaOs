import { supabase } from "@/integrations/supabase/client";

/**
 * Move a deal into construction: find or create the project that represents it,
 * then link the two. Safe to call twice — an existing project is reused.
 */
export async function convertDealToProject(dealId: string): Promise<string> {
  const { data: deal, error: dealErr } = await supabase
    .from("deals")
    .select("id, address, city, state, arv_estimate, project_id, owner_id")
    .eq("id", dealId)
    .maybeSingle();
  if (dealErr) throw new Error(dealErr.message);
  if (!deal) throw new Error("Deal not found");

  let projectId = deal.project_id as string | null;

  if (!projectId) {
    const { data: existing } = await supabase
      .from("projects")
      .select("id")
      .eq("deal_id", dealId)
      .limit(1)
      .maybeSingle();
    projectId = existing?.id ?? null;
  }

  // Carry over the newest estimate on the deal, if there is one.
  const { data: est } = await supabase
    .from("estimates")
    .select("id")
    .eq("deal_id", dealId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!projectId) {
    const { data: created, error: insErr } = await supabase
      .from("projects")
      .insert({
        owner_id: deal.owner_id,
        name: [deal.address, deal.city].filter(Boolean).join(", ") || "New project",
        deal_id: dealId,
        source_deal_id: dealId,
        estimate_id: est?.id ?? null,
        current_phase: "Pre-Construction",
        converted_from_deal: true,
      })
      .select("id")
      .single();
    if (insErr) throw new Error(insErr.message);
    projectId = created.id;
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
    await supabase.from("projects").update({ current_phase: phaseLabel }).eq("id", projectId);
  }
  const { error } = await supabase.from("deals").update({ lifecycle: phase }).eq("id", dealId);
  if (error) throw new Error(error.message);
  return projectId;
}

