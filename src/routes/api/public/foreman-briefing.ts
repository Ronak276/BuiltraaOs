// Daily Foreman portfolio briefing job.
//
// Called by pg_cron at 09:00 UTC (5 AM Eastern daylight time). Public route —
// authenticates the caller with a bearer secret before doing any work.
//
// Safety rails: single-flight lease, bounded batch per run, idempotent per
// (owner, date), and a circuit breaker that parks the job on 402/403/429.
import { createFileRoute } from "@tanstack/react-router";

const LOCK_KEY = "daily";
const LEASE_MS = 10 * 60 * 1000; // 10 minutes
const MAX_ACCOUNTS_PER_RUN = 25;

async function getAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}

function unauthorized() {
  return new Response("Unauthorized", { status: 401 });
}

async function handle(request: Request) {
  const auth = request.headers.get("authorization") ?? "";
  const provided = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!provided) return unauthorized();

  const {
    generateBriefingForOwner,
    easternDate,
    AiDeniedError,
  } = await import("@/lib/foreman-briefing.server");

  const supabase = await getAdmin();
  const now = new Date();
  const nowIso = now.toISOString();

  // ---- paused-state guard + single-flight lease -------------------------
  const { data: run } = await supabase
    .from("foreman_briefing_runs")
    .select("*")
    .eq("lock_key", LOCK_KEY)
    .maybeSingle();

  // Caller must present either the deployment secret or the DB-held job token
  // (used by the scheduled job, so the token never leaves the database).
  const envSecret = process.env.FOREMAN_CRON_SECRET ?? "";
  const dbToken = run?.cron_token ?? "";
  const authorized =
    (envSecret && provided === envSecret) || (dbToken && provided === dbToken);
  if (!authorized) return unauthorized();

  let probeOnly = false;

  if (run?.paused_reason) {
    if (run.paused_reason.startsWith("rate_limited")) {
      // Rate-limit parks clear on the next scheduled run.
      await supabase
        .from("foreman_briefing_runs")
        .update({ paused_reason: null, paused_at: null })
        .eq("lock_key", LOCK_KEY);
    } else {
      // 402/403 pause: one probe account per run to detect recovery.
      probeOnly = true;
    }
  }

  // Allow force param or reset stale leases older than LEASE_MS
  const isForce = new URL(request.url).searchParams.get("force") === "true";

  if (!isForce && run?.locked_until && new Date(run.locked_until) > now) {
    return Response.json({ ok: true, skipped: "already_running" });
  }

  const { data: leased } = await supabase
    .from("foreman_briefing_runs")
    .update({
      locked_until: new Date(now.getTime() + LEASE_MS).toISOString(),
      last_run_at: nowIso,
      last_status: "running",
      updated_at: nowIso,
    })
    .eq("lock_key", LOCK_KEY)
    .select("lock_key")
    .maybeSingle();

  if (!leased) return Response.json({ ok: true, skipped: "lease_not_acquired" });

  const date = easternDate(now);
  const limit = probeOnly ? 1 : MAX_ACCOUNTS_PER_RUN;

  const results = { date, processed: 0, created: 0, skipped: 0, failed: 0, paused: false as boolean | string };

  try {
    // Accounts with any portfolio data: distinct deal owners, plus project owners.
    const [{ data: dealOwners }, { data: projectOwners }] = await Promise.all([
      supabase.from("deals").select("owner_id").limit(5000),
      supabase.from("projects").select("owner_id").limit(5000),
    ]);
    const owners = Array.from(
      new Set([
        ...((dealOwners ?? []) as any[]).map((r) => r.owner_id),
        ...((projectOwners ?? []) as any[]).map((r) => r.owner_id),
      ]),
    ).filter(Boolean);

    // Skip accounts already done today (idempotent progress marking).
    const { data: done } = await supabase
      .from("foreman_briefings")
      .select("owner_id")
      .eq("briefing_date", date)
      .eq("status", "complete");
    const doneSet = new Set(((done ?? []) as any[]).map((r) => r.owner_id));

    const pending = owners.filter((o) => !doneSet.has(o)).slice(0, limit);

    for (const ownerId of pending) {
      results.processed += 1;
      try {
        const r = await generateBriefingForOwner(supabase, ownerId, { date, generatedBy: "cron" });
        if (r.status === "created") results.created += 1;
        else results.skipped += 1;

        if (probeOnly) {
          // Probe succeeded — clear the pause and let the next run resume batches.
          await supabase
            .from("foreman_briefing_runs")
            .update({ paused_reason: null, paused_at: null })
            .eq("lock_key", LOCK_KEY);
          probeOnly = false;
        }
      } catch (err: any) {
        results.failed += 1;
        if (err instanceof AiDeniedError) {
          const reason =
            err.status === 429
              ? `rate_limited: ${err.message}`.slice(0, 500)
              : `ai_denied_${err.status}: ${err.message}`.slice(0, 500);
          await supabase
            .from("foreman_briefing_runs")
            .update({ paused_reason: reason, paused_at: new Date().toISOString() })
            .eq("lock_key", LOCK_KEY);
          results.paused = reason;
          console.error("[foreman-briefing] circuit breaker tripped", reason);
          break; // halt the whole batch
        }
        console.error("[foreman-briefing] account failed", ownerId, err?.message ?? err);
      }
    }

    await supabase
      .from("foreman_briefing_runs")
      .update({
        locked_until: null,
        last_status: results.paused ? "paused" : "ok",
        accounts_processed: results.processed,
        updated_at: new Date().toISOString(),
      })
      .eq("lock_key", LOCK_KEY);

    return Response.json({ ok: true, ...results });
  } catch (err: any) {
    console.error("[foreman-briefing] run failed", err?.message ?? err);
    await supabase
      .from("foreman_briefing_runs")
      .update({ locked_until: null, last_status: `error: ${String(err?.message ?? err).slice(0, 300)}`, updated_at: new Date().toISOString() })
      .eq("lock_key", LOCK_KEY);
    return Response.json({ ok: false, error: String(err?.message ?? err) }, { status: 500 });
  }
}

export const Route = createFileRoute("/api/public/foreman-briefing")({
  server: {
    handlers: {
      POST: ({ request }) => handle(request),
      GET: ({ request }) => handle(request),
    },
  },
});
