import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type Args = {
  estimateId: string | null;
  scheduleId: string | null;
  userId: string;
};

type Result =
  | { projectId: string; created: boolean }
  | { error: string };

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function str(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s.length ? s : null;
}

export const autoCreateOrAttachProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: Args) => input)
  .handler(async ({ data, context }): Promise<Result> => {
    const { estimateId, scheduleId, userId } = data;
    // Cast away generated types — some fields the spec references live in
    // params JSONB / are added incrementally and aren't in the typed schema.
    const supabase = context.supabase as unknown as {
      from: (t: string) => any;
    };

    try {
      if (!estimateId) {
        return { error: "An estimate is required to create a project. Generate an estimate first." };
      }
      // STEP 1 — Load estimate
      const { data: estimate, error: estErr } = await supabase
        .from("estimates")
        .select("*")
        .eq("id", estimateId)
        .maybeSingle();

      if (estErr) return { error: estErr.message };
      if (!estimate) return { error: "Estimate not found" };

      const params = (estimate.params ?? {}) as Record<string, unknown>;
      const estDealId: string | null = estimate.deal_id ?? null;
      const totalCost =
        num(estimate.total_cost) ??
        num(params.total_cost) ??
        num(params.totalCost);
      const propertyType =
        str(estimate.property_type) ?? str(params.property_type);
      const finishedLivingSf =
        num(estimate.finished_living_sf) ??
        num(params.finished_living_sf) ??
        num(params.buildable_sf);
      const grossConstructionSf =
        num(estimate.gross_construction_sf) ??
        num(params.gross_construction_sf);
      const bedrooms = num(estimate.bedrooms) ?? num(params.bedrooms);
      const bathrooms = num(estimate.bathrooms) ?? num(params.bathrooms);
      const finishLevel =
        str(estimate.finish_level) ?? str(params.finish_level);

      // STEP 2 — Idempotency
      let existingProjectId: string | null = null;

      if (estDealId) {
        const { data: byDeal, error: byDealErr } = await supabase
          .from("projects")
          .select("id")
          .eq("deal_id", estDealId)
          .limit(1)
          .maybeSingle();
        if (byDealErr) return { error: byDealErr.message };
        if (byDeal) existingProjectId = byDeal.id as string;
      }

      if (!existingProjectId) {
        const { data: byEst, error: byEstErr } = await supabase
          .from("projects")
          .select("id")
          .eq("estimate_id", estimateId)
          .limit(1)
          .maybeSingle();
        if (byEstErr) return { error: byEstErr.message };
        if (byEst) existingProjectId = byEst.id as string;
      }

      let newProjectId: string | null = null;
      let deal: { id: string; address: string | null } | null = null;

      if (!existingProjectId) {
        // STEP 3 — Load deal
        if (estDealId) {
          const { data: dealRow, error: dealErr } = await supabase
            .from("deals")
            .select(
              "id, address, city, state, apn, arv_estimate, zoning_code, zoning_summary, feasibility_data",
            )
            .eq("id", estDealId)
            .maybeSingle();
          if (dealErr) return { error: dealErr.message };
          if (dealRow) {
            deal = { id: dealRow.id, address: dealRow.address ?? null };
          }
        }

        // STEP 4 — Create project
        const insertPayload = {
          owner_id: userId,
          name: deal?.address ?? "Project from Estimate",
          address: deal?.address ?? null,
          deal_id: estDealId,
          estimate_id: estimateId,
          current_phase: "Pre-Construction",
          status: "Active",
          contract_value: totalCost,
          property_type: propertyType,
          finished_living_sf: finishedLivingSf,
          gross_construction_sf: grossConstructionSf,
          bedrooms: bedrooms,
          bathrooms: bathrooms,
          finish_level: finishLevel,
          converted_from_deal: deal ? true : false,
          created_at: new Date().toISOString(),
        };

        const { data: created, error: insErr } = await supabase
          .from("projects")
          .insert(insertPayload)
          .select("id")
          .single();

        if (insErr) return { error: insErr.message };
        newProjectId = created.id as string;
      } else if (estDealId) {
        // Need deal id for the bidirectional link step
        const { data: dealRow } = await supabase
          .from("deals")
          .select("id, address")
          .eq("id", estDealId)
          .maybeSingle();
        if (dealRow) {
          deal = { id: dealRow.id, address: dealRow.address ?? null };
        }
      }

      const projectId = (existingProjectId ?? newProjectId) as string;

      // STEP 5 — Link bidirectionally
      if (scheduleId) {
        const { error: schedErr } = await supabase
          .from("schedules")
          .update({ project_id: projectId })
          .eq("id", scheduleId);
        if (schedErr) return { error: schedErr.message };
      }

      const { error: estUpdErr } = await supabase
        .from("estimates")
        .update({ project_id: projectId })
        .eq("id", estimateId);
      if (estUpdErr) return { error: estUpdErr.message };

      if (deal?.id) {
        const { error: dealUpdErr } = await supabase
          .from("deals")
          .update({ project_id: projectId, converted_to_project: true })
          .eq("id", deal.id);
        if (dealUpdErr) return { error: dealUpdErr.message };
      }

      // STEP 6
      return { projectId, created: existingProjectId ? false : true };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  });
