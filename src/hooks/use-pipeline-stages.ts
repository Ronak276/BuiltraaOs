import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { resolveCompanyId } from "@/hooks/use-company-vendors";

export type PipelineStageRow = {
  id: string;
  owner_id: string;
  company_id: string | null;
  name: string;
  position: number;
  is_default: boolean;
};

export const DEFAULT_STAGE_NAMES = ["New", "Feasibility", "Strategy", "Underwriting", "Decision"] as const;

export const PIPELINE_STAGES_QUERY_KEY = ["deal-pipeline-stages"] as const;

/** Stable accent color for any stage name (custom stages get a color automatically). */
const ACCENTS = [
  "bg-slate-400",
  "bg-primary-soft",
  "bg-primary",
  "bg-amber-400",
  "bg-emerald-500",
  "bg-sky-500",
  "bg-violet-500",
  "bg-rose-400",
];

export function stageAccent(name: string, index?: number): string {
  if (typeof index === "number" && index >= 0) return ACCENTS[index % ACCENTS.length];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return ACCENTS[h % ACCENTS.length];
}

async function seedDefaults(): Promise<PipelineStageRow[]> {
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) return [];
  const company_id = await resolveCompanyId();
  const rows = DEFAULT_STAGE_NAMES.map((name, i) => ({
    owner_id: uid,
    company_id,
    name,
    position: i,
    is_default: true,
  }));
  const { data, error } = await supabase.from("deal_pipeline_stages").insert(rows).select("*");
  if (error) throw error;
  return (data ?? []) as PipelineStageRow[];
}

export function usePipelineStages() {
  const query = useQuery({
    queryKey: PIPELINE_STAGES_QUERY_KEY,
    queryFn: async () => {
      try {
        const { data, error } = await supabase
          .from("deal_pipeline_stages")
          .select("*")
          .order("position", { ascending: true });
        if (error) {
          console.warn("[usePipelineStages] Table unavailable, using defaults:", error.message);
          return DEFAULT_STAGE_NAMES.map((name, i) => ({
            id: `default-${i}`,
            name,
            position: i,
            is_default: true,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            owner_id: "default",
            company_id: null,
          }));
        }
        let rows = (data ?? []) as PipelineStageRow[];
        if (rows.length === 0) {
          try {
            rows = await seedDefaults();
          } catch {
            return DEFAULT_STAGE_NAMES.map((name, i) => ({
              id: `default-${i}`,
              name,
              position: i,
              is_default: true,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              owner_id: "default",
              company_id: null,
            }));
          }
        }
        return rows;
      } catch (err) {
        console.warn("[usePipelineStages] Falling back to default stages:", err);
        return DEFAULT_STAGE_NAMES.map((name, i) => ({
          id: `default-${i}`,
          name,
          position: i,
          is_default: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          owner_id: "default",
          company_id: null,
        }));
      }
    },
    retry: false,
  });

  const stages = query.data ?? [];
  const names = stages.length ? stages.map((s) => s.name) : [...DEFAULT_STAGE_NAMES];
  return { ...query, stages, names };
}

export function useStageActions() {
  const qc = useQueryClient();
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: PIPELINE_STAGES_QUERY_KEY });
    qc.invalidateQueries({ queryKey: ["deals"] });
  };

  const create = async (name: string, position: number) => {
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id;
    if (!uid) throw new Error("Not signed in");
    const company_id = await resolveCompanyId();
    const { error } = await supabase
      .from("deal_pipeline_stages")
      .insert({ owner_id: uid, company_id, name, position, is_default: false });
    if (error) throw error;
    invalidate();
  };

  /** Rename a stage and cascade the new label onto every deal currently in it. */
  const rename = async (id: string, oldName: string, newName: string) => {
    if (!newName.trim() || newName === oldName) return;
    const { error } = await supabase
      .from("deal_pipeline_stages")
      .update({ name: newName.trim() })
      .eq("id", id);
    if (error) throw error;
    const { error: dErr } = await supabase.from("deals").update({ status: newName.trim() }).eq("status", oldName);
    if (dErr) throw dErr;
    invalidate();
  };

  const reorder = async (ordered: PipelineStageRow[]) => {
    for (let i = 0; i < ordered.length; i++) {
      if (ordered[i].position === i) continue;
      const { error } = await supabase.from("deal_pipeline_stages").update({ position: i }).eq("id", ordered[i].id);
      if (error) throw error;
    }
    invalidate();
  };

  /** Delete a stage; any deals in it move to `moveTo`. */
  const remove = async (stage: PipelineStageRow, moveTo: string | null) => {
    if (moveTo) {
      const { error } = await supabase.from("deals").update({ status: moveTo }).eq("status", stage.name);
      if (error) throw error;
    }
    const { error } = await supabase.from("deal_pipeline_stages").delete().eq("id", stage.id);
    if (error) throw error;
    invalidate();
  };

  const resetToDefaults = async (existing: PipelineStageRow[]) => {
    if (existing.length) {
      const { error } = await supabase
        .from("deal_pipeline_stages")
        .delete()
        .in("id", existing.map((s) => s.id));
      if (error) throw error;
    }
    await seedDefaults();
    invalidate();
  };

  return { create, rename, reorder, remove, resetToDefaults, invalidate };
}
