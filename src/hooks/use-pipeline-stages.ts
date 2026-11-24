import { DEAL_INTAKE_STAGES } from "@/lib/deal-intake";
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

export const DEFAULT_STAGE_NAMES = DEAL_INTAKE_STAGES;

export const PIPELINE_STAGES_QUERY_KEY = ["deal-pipeline-stages"] as const;

export function isValidStageName(name: string | null | undefined): boolean {
  if (!name || typeof name !== "string") return false;
  const trimmed = name.trim();
  if (!trimmed || trimmed.length < 2 || trimmed.length > 30) return false;
  // Filter out strings that look like street addresses or corrupted deal address entries
  if (/^\d+\s+[A-Za-z0-9\s.,#-]+(?:St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Blvd|Boulevard|Way|Ct|Court|Pl|Place|Ln|Lane|Hwy|Highway)\b/i.test(trimmed)) {
    return false;
  }
  if (/[A-Za-z]+,\s*[A-Z]{2}\b/i.test(trimmed)) {
    return false;
  }
  return true;
}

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

/** Deduplicate an array of pipeline stage rows by name (case-insensitive), preserving the first occurrence. */
export function deduplicateStages(rows: PipelineStageRow[]): PipelineStageRow[] {
  const seen = new Set<string>();
  const unique: PipelineStageRow[] = [];
  for (const r of rows) {
    const rawName = (r.name || "").trim();
    if (!isValidStageName(rawName)) continue;
    const key = rawName.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push({ ...r, name: rawName });
  }
  return unique;
}

async function seedDefaults(): Promise<PipelineStageRow[]> {
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) return [];
  const company_id = await resolveCompanyId();

  // Guard against concurrent seed calls or existing stages
  let checkQuery = supabase.from("deal_pipeline_stages").select("*");
  if (company_id) {
    checkQuery = checkQuery.eq("company_id", company_id);
  } else {
    checkQuery = checkQuery.eq("owner_id", uid).is("company_id", null);
  }
  const { data: existing } = await checkQuery;
  if (existing && existing.length > 0) {
    return deduplicateStages(existing as PipelineStageRow[]);
  }

  const rows = DEFAULT_STAGE_NAMES.map((name, i) => ({
    owner_id: uid,
    company_id,
    name,
    position: i,
    is_default: true,
  }));
  const { data, error } = await supabase.from("deal_pipeline_stages").insert(rows).select("*");
  if (error) {
    // If a concurrent seed happened, retrieve existing stages instead of throwing
    const { data: fallback } = await checkQuery;
    if (fallback && fallback.length > 0) return deduplicateStages(fallback as PipelineStageRow[]);
    throw error;
  }
  return deduplicateStages((data ?? []) as PipelineStageRow[]);
}

export function usePipelineStages() {
  const query = useQuery({
    queryKey: PIPELINE_STAGES_QUERY_KEY,
    queryFn: async () => {
      try {
        const { data: auth } = await supabase.auth.getUser();
        const uid = auth.user?.id;
        const company_id = await resolveCompanyId();

        let q = supabase
          .from("deal_pipeline_stages")
          .select("*")
          .order("position", { ascending: true })
          .order("created_at", { ascending: true });

        if (company_id) {
          q = q.eq("company_id", company_id);
        } else if (uid) {
          q = q.eq("owner_id", uid).is("company_id", null);
        }

        const { data, error } = await q;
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

        // Auto-cleanup: if multiple DB rows share the same name or have invalid names (like addresses), clean them up
        const rawList = (data ?? []) as PipelineStageRow[];
        const seenNames = new Set<string>();
        const badOrDuplicateIds: string[] = [];
        for (const r of rawList) {
          const rawName = (r.name || "").trim();
          if (!isValidStageName(rawName)) {
            badOrDuplicateIds.push(r.id);
            continue;
          }
          const key = rawName.toLowerCase();
          if (seenNames.has(key)) {
            badOrDuplicateIds.push(r.id);
          } else {
            seenNames.add(key);
          }
        }
        if (badOrDuplicateIds.length > 0) {
          void supabase.from("deal_pipeline_stages").delete().in("id", badOrDuplicateIds);
        }

        let rows = deduplicateStages(rawList);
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

  const stages = (query.data && query.data.length > 0)
    ? query.data
    : DEFAULT_STAGE_NAMES.map((name, i) => ({
        id: `default-${i}`,
        name,
        position: i,
        is_default: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        owner_id: "default",
        company_id: null,
      }));
  const names = Array.from(new Set(stages.map((s) => s.name.trim()).filter(isValidStageName)));
  const finalNames = names.length > 0 ? names : [...DEFAULT_STAGE_NAMES];
  return { ...query, stages, names: finalNames };
}

export function useStageActions() {
  const qc = useQueryClient();
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: PIPELINE_STAGES_QUERY_KEY });
    qc.invalidateQueries({ queryKey: ["deals"] });
  };

  const create = async (name: string, position: number) => {
    const trimmed = name.trim();
    if (!trimmed) throw new Error("Stage name cannot be empty");
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id;
    if (!uid) throw new Error("Not signed in");
    const company_id = await resolveCompanyId();

    // Check for duplicate stage names in the same company/owner context
    let dupQuery = supabase.from("deal_pipeline_stages").select("id").ilike("name", trimmed);
    if (company_id) {
      dupQuery = dupQuery.eq("company_id", company_id);
    } else {
      dupQuery = dupQuery.eq("owner_id", uid).is("company_id", null);
    }
    const { data: existingDupes } = await dupQuery;
    if (existingDupes && existingDupes.length > 0) {
      throw new Error(`A stage named "${trimmed}" already exists`);
    }

    const { error } = await supabase
      .from("deal_pipeline_stages")
      .insert({ owner_id: uid, company_id, name: trimmed, position, is_default: false });
    if (error) throw error;
    invalidate();
  };

  /** Rename a stage and cascade the new label onto every deal currently in it. */
  const rename = async (id: string, oldName: string, newName: string) => {
    const from = oldName.trim();
    const to = newName.trim();
    if (!to || to === from) return;

    const company_id = await resolveCompanyId();
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id;

    // Update all duplicate rows with this name in the workspace, or fallback by ID
    let updateQ = supabase.from("deal_pipeline_stages").update({ name: to }).ilike("name", from);
    if (company_id) {
      updateQ = updateQ.or(`company_id.eq.${company_id},owner_id.eq.${uid}`);
    } else if (uid) {
      updateQ = updateQ.eq("owner_id", uid);
    }
    const { error } = await updateQ;
    if (error) {
      const { error: idErr } = await supabase.from("deal_pipeline_stages").update({ name: to }).eq("id", id);
      if (idErr) throw idErr;
    }

    const { error: dErr } = await supabase.from("deals").update({ status: to }).eq("status", from);
    if (dErr) console.warn("Failed to cascade renamed stage to deals:", dErr.message);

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
    const stageName = stage.name.trim();
    const company_id = await resolveCompanyId();
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id;

    if (moveTo) {
      const { error: dErr } = await supabase.from("deals").update({ status: moveTo }).eq("status", stageName);
      if (dErr) console.warn("Failed to cascade deals on stage deletion:", dErr.message);
    }

    // Delete ALL database rows matching this stage name within the workspace
    let delQ = supabase.from("deal_pipeline_stages").delete().ilike("name", stageName);
    if (company_id) {
      delQ = delQ.or(`company_id.eq.${company_id},owner_id.eq.${uid}`);
    } else if (uid) {
      delQ = delQ.eq("owner_id", uid);
    }
    const { error } = await delQ;
    if (error) {
      const { error: idErr } = await supabase.from("deal_pipeline_stages").delete().eq("id", stage.id);
      if (idErr) throw idErr;
    }

    invalidate();
  };

  const resetToDefaults = async (_existing?: PipelineStageRow[]) => {
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id;
    if (!uid) throw new Error("Not signed in");
    const company_id = await resolveCompanyId();

    // Delete all stages for this user or company
    let delQ = supabase.from("deal_pipeline_stages").delete();
    if (company_id) {
      delQ = delQ.or(`company_id.eq.${company_id},owner_id.eq.${uid}`);
    } else {
      delQ = delQ.eq("owner_id", uid);
    }
    const { error } = await delQ;
    if (error) throw error;

    await seedDefaults();
    invalidate();
  };

  return { create, rename, reorder, remove, resetToDefaults, invalidate };
}
