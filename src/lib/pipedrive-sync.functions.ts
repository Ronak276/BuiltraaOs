import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const PD_BASE = "https://api.pipedrive.com/v1";
const TARGET_PIPELINE = "BUILTRAA PIPELINE";

// In-memory cache; re-resolved on failure
let cachedPipeline: { pipelineId: number; stageId: number } | null = null;

async function pd<T = any>(
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<T> {
  const token = process.env.PIPEDRIVE_API_TOKEN;
  if (!token) throw new Error("PIPEDRIVE_API_TOKEN not configured");
  const sep = path.includes("?") ? "&" : "?";
  const url = `${PD_BASE}${path}${sep}api_token=${token}`;
  const res = await fetch(url, {
    method: init?.method ?? "GET",
    headers: { "Content-Type": "application/json" },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  const json = (await res.json()) as any;
  if (!res.ok || json?.success === false) {
    throw new Error(`Pipedrive ${path} failed: ${res.status} ${JSON.stringify(json)}`);
  }
  return json as T;
}

async function resolvePipeline(force = false): Promise<{ pipelineId: number; stageId: number }> {
  if (cachedPipeline && !force) return cachedPipeline;
  const pipes = await pd<{ data: Array<{ id: number; name: string }> }>("/pipelines");
  const match = pipes.data.find(
    (p) => p.name?.trim().toLowerCase() === TARGET_PIPELINE.toLowerCase(),
  );
  if (!match) throw new Error(`Pipeline "${TARGET_PIPELINE}" not found`);
  const stages = await pd<{ data: Array<{ id: number; order_nr: number }> }>(
    `/stages?pipeline_id=${match.id}`,
  );
  const first = [...stages.data].sort((a, b) => a.order_nr - b.order_nr)[0];
  if (!first) throw new Error(`Pipeline ${match.id} has no stages`);
  cachedPipeline = { pipelineId: match.id, stageId: first.id };
  return cachedPipeline;
}

async function syncProfile(profile: any): Promise<{ personId: number; dealId: number }> {
  let resolved: { pipelineId: number; stageId: number };
  try {
    resolved = await resolvePipeline();
  } catch {
    resolved = await resolvePipeline(true);
  }

  // 1) Org (if company provided)
  let orgId: number | undefined;
  if (profile.company) {
    const org = await pd<{ data: { id: number } }>("/organizations", {
      method: "POST",
      body: { name: profile.company },
    });
    orgId = org.data.id;
  }

  // 2) Person
  const displayName = profile.full_name || profile.display_name || profile.company || "Builtraa user";
  const person = await pd<{ data: { id: number } }>("/persons", {
    method: "POST",
    body: {
      name: displayName,
      email: profile.email ? [{ value: profile.email, primary: true }] : undefined,
      phone: profile.phone ? [{ value: profile.phone, primary: true }] : undefined,
      org_id: orgId,
    },
  });
  const personId = person.data.id;

  // Person note with persona/intent fields
  const personNote =
    `Builtraa signup\n` +
    `Role: ${profile.role ?? "—"}\n` +
    `User type: ${profile.user_type ?? "—"}\n` +
    `Primary use case: ${profile.primary_use_case ?? "—"}\n` +
    `Annual volume: ${profile.annual_volume ?? "—"}\n` +
    `Heard about: ${profile.heard_about ?? "—"}`;
  await pd("/notes", {
    method: "POST",
    body: { content: personNote.replace(/\n/g, "<br>"), person_id: personId },
  }).catch(() => {});

  // 3) Deal in BUILTRAA PIPELINE → first stage
  const dealTitle = `${profile.company || displayName} — Builtraa signup`;
  const dealPayload = {
    title: dealTitle,
    person_id: personId,
    org_id: orgId,
    pipeline_id: resolved.pipelineId,
    stage_id: resolved.stageId,
  };
  console.log("[pipedrive-signup-sync] creating deal", dealPayload);
  const deal = await pd<{ data: { id: number } }>("/deals", {
    method: "POST",
    body: dealPayload,
  });
  const dealId = deal.data.id;

  const dealNote =
    `Builtraa signup\n` +
    `User type: ${profile.user_type ?? "—"}\n` +
    `Primary use case: ${profile.primary_use_case ?? "—"}\n` +
    `Annual volume: ${profile.annual_volume ?? "—"}\n` +
    `Heard about: ${profile.heard_about ?? "—"}`;
  await pd("/notes", {
    method: "POST",
    body: { content: dealNote.replace(/\n/g, "<br>"), deal_id: dealId },
  }).catch(() => {});

  return { personId, dealId };
}

/** Fire-and-forget from client after profile save. Auth required. */
export const syncSignupToPipedrive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: profile, error } = await supabaseAdmin
      .from("profiles")
      .select("*")
      .eq("id", context.userId)
      .single();
    if (error || !profile) throw new Error("profile not found");
    if (profile.pipedrive_synced) return { ok: true, skipped: true };

    // get email from auth.users
    const { data: userRes } = await supabaseAdmin.auth.admin.getUserById(context.userId);
    const email = userRes?.user?.email ?? null;

    try {
      const { personId, dealId } = await syncProfile({ ...profile, email });
      await supabaseAdmin
        .from("profiles")
        .update({
          pipedrive_person_id: String(personId),
          pipedrive_deal_id: String(dealId),
          pipedrive_synced: true,
        })
        .eq("id", context.userId);
      return { ok: true, personId, dealId };
    } catch (e) {
      console.error("[pipedrive-signup-sync] failed for", context.userId, e);
      // Leave pipedrive_synced = false. Do not throw to caller.
      return { ok: false, error: e instanceof Error ? e.message : "sync failed" };
    }
  });

/** Internal retry: re-sync any profile where pipedrive_synced = false. Admin-only. */
export const retryUnsyncedPipedriveProfiles = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Internal retry endpoint — gate by a server-side allowlist env var (comma-separated user IDs)
    const allowlist = (process.env.PIPEDRIVE_RETRY_ALLOWLIST ?? "").split(",").map((s) => s.trim());
    if (!allowlist.includes(context.userId)) throw new Error("Forbidden");

    const { data: rows } = await supabaseAdmin
      .from("profiles")
      .select("*")
      .eq("pipedrive_synced", false)
      .eq("onboarding_completed", true)
      .limit(50);

    const results: Array<{ id: string; ok: boolean; error?: string }> = [];
    for (const profile of rows ?? []) {
      try {
        const { data: userRes } = await supabaseAdmin.auth.admin.getUserById(profile.id);
        const { personId, dealId } = await syncProfile({
          ...profile,
          email: userRes?.user?.email ?? null,
        });
        await supabaseAdmin
          .from("profiles")
          .update({
            pipedrive_person_id: String(personId),
            pipedrive_deal_id: String(dealId),
            pipedrive_synced: true,
          })
          .eq("id", profile.id);
        results.push({ id: profile.id, ok: true });
      } catch (e) {
        results.push({ id: profile.id, ok: false, error: e instanceof Error ? e.message : "fail" });
      }
    }
    return { processed: results.length, results };
  });

export const testPipedriveConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    try {
      const me = await pd<{ data: { name: string; email: string; company_name?: string } }>(
        "/users/me",
      );
      const { pipelineId, stageId } = await resolvePipeline(true);
      return {
        ok: true,
        user: { name: me.data.name, email: me.data.email, company: me.data.company_name ?? null },
        pipeline: { name: TARGET_PIPELINE, id: pipelineId, firstStageId: stageId },
        checkedAt: new Date().toISOString(),
      };
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : "Unknown error",
        checkedAt: new Date().toISOString(),
      };
    }
  });
