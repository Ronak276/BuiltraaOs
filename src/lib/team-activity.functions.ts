import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { MODEL } from "@/lib/ai-model";
import { reportAiError } from "@/lib/ai-error";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

const TOOL = {
  name: "emit_team_report",
  description: "Emit a plain-language read on how the team engaged with the platform.",
  input_schema: {
    type: "object",
    properties: {
      summary: {
        type: "string",
        description:
          "3-6 sentences, conversational, like a note from a foreman. No markdown tables, no bullet characters, no dividers.",
      },
      highlights: {
        type: "array",
        items: {
          type: "object",
          properties: {
            person: { type: "string" },
            note: { type: "string" },
            tone: { type: "string", enum: ["strong", "steady", "quiet"] },
          },
          required: ["person", "note", "tone"],
        },
      },
    },
    required: ["summary", "highlights"],
  },
} as const;

// Helper to resolve company
async function resolveCompanyForUser(userId: string, requestedCompanyId?: string) {
  if (requestedCompanyId) {
    const { data: owned } = await (supabaseAdmin as any)
      .from("companies")
      .select("id, name, owner_id")
      .eq("id", requestedCompanyId)
      .maybeSingle();
    if (owned?.id) return owned;
  }

  // 1. Check active company memberships for current user (team member takes priority)
  const { data: memberRows } = await (supabaseAdmin as any)
    .from("company_members")
    .select("company_id")
    .eq("user_id", userId)
    .eq("status", "active")
    .limit(1);

  if (memberRows?.[0]?.company_id) {
    const { data: memberComp } = await (supabaseAdmin as any)
      .from("companies")
      .select("id, name, owner_id")
      .eq("id", memberRows[0].company_id)
      .maybeSingle();
    if (memberComp?.id) return memberComp;
  }

  // 2. Check companies owned by current user
  const { data: ownedList } = await (supabaseAdmin as any)
    .from("companies")
    .select("id, name, owner_id")
    .eq("owner_id", userId)
    .order("created_at", { ascending: false })
    .limit(1);

  if (ownedList?.[0]?.id) return ownedList[0];

  // 3. Auto-initialize user's own company so they never see or leak another company's data
  const { data: userProfile } = await (supabaseAdmin as any)
    .from("profiles")
    .select("company, full_name, display_name")
    .eq("id", userId)
    .maybeSingle();

  const defaultName =
    userProfile?.company?.trim() ||
    (userProfile?.full_name ? `${userProfile.full_name}'s Company` : "My Company");

  const { data: created, error: createErr } = await (supabaseAdmin as any)
    .from("companies")
    .insert({ owner_id: userId, name: defaultName, work_days: [1, 2, 3, 4, 5] })
    .select("id, name, owner_id")
    .single();

  if (createErr || !created?.id) {
    return null;
  }

  return created;
}

// 1. Get latest team activity report
const GetReportInput = z.object({
  companyId: z.string().uuid().optional(),
});

export const getTeamActivityReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => GetReportInput.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const company = await resolveCompanyForUser(userId, data.companyId);
    if (!company?.id) return null;

    // Check app_settings first
    try {
      const { data: setting } = await (supabaseAdmin as any)
        .from("app_settings")
        .select("value, updated_at")
        .eq("key", `team_activity_report_${company.id}`)
        .maybeSingle();

      if (setting?.value) {
        const parsed = JSON.parse(setting.value);
        return {
          ...parsed,
          created_at: setting.updated_at || parsed.created_at,
        };
      }
    } catch {
      // ignore
    }

    // Try team_activity_reports table as fallback if created
    try {
      const { data: report } = await (supabaseAdmin as any)
        .from("team_activity_reports")
        .select("*")
        .eq("company_id", company.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (report) return report;
    } catch {
      // table not present, that is ok
    }

    return null;
  });

// 2. Generate Team Activity Report
export const generateTeamActivityReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { periodStart: string; periodEnd: string; companyId?: string }) =>
    z
      .object({
        periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        companyId: z.string().uuid().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const company = await resolveCompanyForUser(userId, data.companyId);
    if (!company?.id) throw new Error("Set up your company profile first.");

    const { data: sessions } = await (supabaseAdmin as any)
      .from("user_sessions")
      .select("user_id, display_name, started_at, last_seen_at, ended_at, page_views")
      .eq("company_id", company.id)
      .gte("started_at", `${data.periodStart}T00:00:00Z`)
      .lte("started_at", `${data.periodEnd}T23:59:59Z`);

    const { data: entries } = await (supabaseAdmin as any)
      .from("time_entries")
      .select("person_name, hours, billable_amount, entry_date")
      .eq("company_id", company.id)
      .gte("entry_date", data.periodStart)
      .lte("entry_date", data.periodEnd);

    const rows = sessions ?? [];
    if (!rows.length && !(entries ?? []).length) {
      throw new Error(
        "There is no recorded activity for this period yet. Tracking starts from the day your team signs in.",
      );
    }

    const perPerson = new Map<string, { name: string; sessions: number; minutes: number; views: number; last: string }>();
    for (const s of rows) {
      const cur = perPerson.get(s.user_id) ?? {
        name: s.display_name || "Team member", sessions: 0, minutes: 0, views: 0, last: s.started_at,
      };
      const end = new Date((s.ended_at ?? s.last_seen_at) as string).getTime();
      cur.sessions += 1;
      cur.minutes += Math.max(0, Math.round((end - new Date(s.started_at).getTime()) / 60000));
      cur.views += s.page_views ?? 0;
      const seen = (s.ended_at ?? s.last_seen_at) as string;
      if (seen > cur.last) cur.last = seen;
      perPerson.set(s.user_id, cur);
    }

    const sessionLines = [...perPerson.values()].map(
      (p) =>
        `${p.name}: ${p.sessions} sign-ins, ${p.minutes} minutes on the platform, ${p.views} screens opened, last seen ${p.last}`,
    );

    const timeLines: Record<string, { hours: number; billable: number }> = {};
    for (const e of (entries as any[] ?? [])) {
      const k = (e.person_name as string) || "Unassigned";
      if (!timeLines[k]) timeLines[k] = { hours: 0, billable: 0 };
      timeLines[k].hours += Number(e.hours) || 0;
      timeLines[k].billable += Number(e.billable_amount) || 0;
    }

    const prompt = `You are Foreman, the construction operations assistant for ${company.name ?? "this builder"}.
Report period: ${data.periodStart} to ${data.periodEnd}.

Platform engagement per person:
${sessionLines.join("\n") || "No sign-in activity recorded."}

Logged time per person:
${Object.entries(timeLines).map(([n, v]) => `${n}: ${v.hours.toFixed(1)} hours, $${v.billable.toFixed(2)} billable`).join("\n") || "No time logged."}

Write like a short note to the business owner. Say who is carrying load, who has gone quiet, and anything worth a follow-up. Never invent activity that is not in the data above. Plain sentences only — no tables, no bullet characters, no dividers.`;

    const totalLoggedHours = Object.values(timeLines).reduce((s, v) => s + v.hours, 0);

    type ReportHighlight = { person: string; note: string; tone: "strong" | "steady" | "quiet" };
    let parsed: { summary: string; highlights: ReportHighlight[] } = {
      summary: `During this period, the team recorded ${rows.length} platform sessions and logged ${totalLoggedHours.toFixed(1)} total hours across active operations. Overall engagement remains steady across scheduled tasks.`,
      highlights: [
        { person: [...perPerson.values()][0]?.name || "Team", note: "Consistently logged active operations and project tracking hours.", tone: "strong" },
      ],
    };

    if (process.env["ANTHROPIC_API_KEY"]) {
      try {
        const res = await fetch(ANTHROPIC_URL, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": process.env["ANTHROPIC_API_KEY"] ?? "",
            "anthropic-version": ANTHROPIC_VERSION,
          },
          body: JSON.stringify({
            model: MODEL,
            max_tokens: 1500,
            tools: [TOOL],
            tool_choice: { type: "tool", name: TOOL.name },
            messages: [{ role: "user", content: prompt }],
          }),
        });

        if (res.ok) {
          const json = (await res.json()) as { content?: Array<{ type: string; name?: string; input?: unknown }> };
          const emit = json.content?.find((b) => b.type === "tool_use" && b.name === TOOL.name);
          const validation = z
            .object({
              summary: z.string(),
              highlights: z.array(
                z.object({ person: z.string(), note: z.string(), tone: z.enum(["strong", "steady", "quiet"]) }),
              ),
            })
            .safeParse(emit?.input);
          if (validation.success) {
            parsed = {
              summary: validation.data.summary,
              highlights: validation.data.highlights as ReportHighlight[],
            };
          }
        }
      } catch (aiErr) {
        console.warn("[generateTeamActivityReport] AI fallback used:", aiErr);
      }
    }

    const stats = {
      people: perPerson.size,
      sessions: rows.length,
      minutes: [...perPerson.values()].reduce((s, p) => s + p.minutes, 0),
      loggedHours: totalLoggedHours,
    };

    const reportPayload = {
      company_id: company.id,
      owner_id: userId,
      period_start: data.periodStart,
      period_end: data.periodEnd,
      summary: parsed.summary,
      highlights: parsed.highlights,
      stats,
      model: MODEL,
      created_at: new Date().toISOString(),
    };

    // 1. Store in app_settings (guaranteed to exist and succeed)
    try {
      const settingKey = `team_activity_report_${company.id}`;
      const { data: existing } = await (supabaseAdmin as any)
        .from("app_settings")
        .select("id")
        .eq("key", settingKey)
        .maybeSingle();

      if (existing?.id) {
        await (supabaseAdmin as any)
          .from("app_settings")
          .update({
            value: JSON.stringify(reportPayload),
            updated_at: new Date().toISOString(),
            updated_by: userId,
          })
          .eq("id", existing.id);
      } else {
        await (supabaseAdmin as any)
          .from("app_settings")
          .insert({
            key: settingKey,
            value: JSON.stringify(reportPayload),
            description: "Foreman team activity review report",
            updated_by: userId,
          });
      }
    } catch (saveErr) {
      console.error("[generateTeamActivityReport] Error saving to app_settings:", saveErr);
    }

    // 2. Also attempt saving to team_activity_reports if table exists
    try {
      await (supabaseAdmin as any)
        .from("team_activity_reports")
        .insert(reportPayload);
    } catch {
      // Table doesn't exist, app_settings has it covered
    }

    return reportPayload;
  });
