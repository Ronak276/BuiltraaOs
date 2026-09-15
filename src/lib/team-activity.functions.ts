import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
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

export const generateTeamActivityReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { periodStart: string; periodEnd: string }) =>
    z
      .object({
        periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: company } = await supabase
      .from("companies").select("id, name").limit(1).maybeSingle();
    if (!company?.id) throw new Error("Set up your company profile first.");

    const { data: sessions } = await supabase
      .from("user_sessions")
      .select("user_id, display_name, started_at, last_seen_at, ended_at, page_views")
      .eq("company_id", company.id)
      .gte("started_at", `${data.periodStart}T00:00:00Z`)
      .lte("started_at", `${data.periodEnd}T23:59:59Z`);

    const { data: entries } = await supabase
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

    const timeLines = (entries ?? []).reduce<Record<string, { hours: number; billable: number }>>((acc, e) => {
      const k = e.person_name || "Unassigned";
      acc[k] = acc[k] ?? { hours: 0, billable: 0 };
      acc[k].hours += Number(e.hours) || 0;
      acc[k].billable += Number(e.billable_amount) || 0;
      return acc;
    }, {});

    const prompt = `You are Foreman, the construction operations assistant for ${company.name ?? "this builder"}.
Report period: ${data.periodStart} to ${data.periodEnd}.

Platform engagement per person:
${sessionLines.join("\n") || "No sign-in activity recorded."}

Logged time per person:
${Object.entries(timeLines).map(([n, v]) => `${n}: ${v.hours.toFixed(1)} hours, $${v.billable.toFixed(2)} billable`).join("\n") || "No time logged."}

Write like a short note to the business owner. Say who is carrying load, who has gone quiet, and anything worth a follow-up. Never invent activity that is not in the data above. Plain sentences only — no tables, no bullet characters, no dividers.`;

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

    if (!res.ok) {
      throw new Error(
        reportAiError("team-activity-report", res.status, await res.text(), "The team activity report"),
      );
    }

    const json = (await res.json()) as { content?: Array<{ type: string; name?: string; input?: unknown }> };
    const emit = json.content?.find((b) => b.type === "tool_use" && b.name === TOOL.name);
    const parsed = z
      .object({
        summary: z.string(),
        highlights: z.array(
          z.object({ person: z.string(), note: z.string(), tone: z.enum(["strong", "steady", "quiet"]) }),
        ),
      })
      .safeParse(emit?.input);
    if (!parsed.success) throw new Error("Foreman could not complete the report. Please try again.");

    const stats = {
      people: perPerson.size,
      sessions: rows.length,
      minutes: [...perPerson.values()].reduce((s, p) => s + p.minutes, 0),
      loggedHours: Object.values(timeLines).reduce((s, v) => s + v.hours, 0),
    };

    const { data: saved, error } = await supabase
      .from("team_activity_reports")
      .insert({
        company_id: company.id,
        owner_id: userId,
        period_start: data.periodStart,
        period_end: data.periodEnd,
        summary: parsed.data.summary,
        highlights: parsed.data.highlights,
        stats,
        model: MODEL,
      } as never)
      .select("*")
      .single();
    if (error) throw new Error(error.message);

    return saved;
  });
