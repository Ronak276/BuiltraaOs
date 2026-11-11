import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MODEL } from "@/lib/ai-model";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

const DAILY_LOG_TOOL = {
  name: "emit_daily_log",
  description:
    "Emit the structured daily log plus the clean written note, and ask follow-up questions that follow ONLY from what the person actually reported.",
  input_schema: {
    type: "object",
    properties: {
      topics: {
        type: "array",
        description:
          "What this log is actually about, e.g. ['design'], ['permitting'], ['field_work','inspection'], ['financing'], ['admin'], ['client_communication'].",
        items: { type: "string" },
      },
      crew_on_site: { type: ["string", "null"], description: "Who was on site. Null unless stated." },
      work_completed: { type: ["string", "null"], description: "Work actually completed." },
      work_in_progress: { type: ["string", "null"], description: "Work started but not finished." },
      deliveries: { type: ["string", "null"], description: "Deliveries that arrived, were missed, or 'Unknown'." },
      weather: { type: ["string", "null"], description: "Weather conditions on site, or 'Unknown'." },
      delays: { type: ["string", "null"], description: "Delays, blockers, or 'Unknown'." },
      inspections: { type: ["string", "null"], description: "Inspections passed, failed, scheduled, or 'Unknown'." },
      safety: { type: ["string", "null"], description: "Safety incidents, observations, or 'Unknown'." },
      next_steps: { type: ["string", "null"], description: "What happens next, with any dates mentioned." },
      details: {
        type: "array",
        description:
          "Any other facts captured that don't fit the construction fields — design approvals, who owes a decision, documents sent, dates resolved to real calendar dates, etc.",
        items: {
          type: "object",
          properties: {
            label: { type: "string", description: "Short plain-language label, e.g. 'Designs received'." },
            value: { type: "string", description: "The fact, with relative dates resolved to real dates." },
          },
          required: ["label", "value"],
        },
      },
      composed_note: {
        type: "string",
        description:
          "The finished log in clean plain English: a short opening line, then short '- ' bullet lines for the concrete details. Explicitly include any fields entered as or left Unknown (e.g. '- Weather: Unknown'). Never claim 'no delays reported', 'none scheduled', or 'no incidents observed' unless the user explicitly stated that.",
      },
      missing_questions: {
        type: "array",
        description:
          "Follow-up questions that come directly out of what the person said. Empty when nothing meaningful is left to ask.",
        items: {
          type: "object",
          properties: {
            field: {
              type: "string",
              description:
                "snake_case key for the answer — either one of the construction fields (crew_on_site, work_completed, work_in_progress, deliveries, delays, inspections, safety, next_steps) or a new key you invent for this topic, e.g. 'designs_received_date', 'approver'.",
            },
            question: { type: "string", description: "One short conversational question." },
            suggestions: {
              type: "array",
              description: "Up to 4 short tappable answer chips that fit THIS question.",
              items: { type: "string" },
            },
          },
          required: ["field", "question", "suggestions"],
        },
      },
      suggested_task: {
        type: ["object", "null"],
        description:
          "A follow-up task this log implies (e.g. chase an approval, order materials), or null when nothing is pending.",
        properties: {
          title: { type: "string", description: "Short action title, e.g. 'Follow up with Angelica on design approval'." },
          assignee: { type: ["string", "null"], description: "Person responsible if named, else null." },
          due_date: { type: ["string", "null"], description: "YYYY-MM-DD if a date is implied, else null." },
        },
        required: ["title", "assignee", "due_date"],
      },
    },
    required: ["topics", "composed_note", "missing_questions", "details", "suggested_task"],
  },
} as const;

const SYSTEM_PROMPT = `You are Foreman, the assistant inside BuildOS, helping someone capture a daily log for a job. A daily log is NOT always a construction field report — it can be about design, permitting, financing, client communication, or admin.

How to behave:
1. Read what the person wrote, plus any photos or documents, plus the job context. Work out what the log is actually ABOUT and put that in topics.
2. Ask follow-up questions that follow ONLY from what they said. Stay on their subject. NEVER ask a question their note gives you no reason to ask.
   - "Designs received, waiting on approval" is a design/admin log. Correct follow-ups: when the designs came in, who they came from, whose approval is pending, whether the approval request has been sent and how. WRONG follow-ups: who was on site, deliveries, weather, inspections, safety — none of that is in play.
   - Only ask about crew, deliveries, inspections, delays, or safety when the note describes work happening in the field.
3. Ask 4 to 5 relevant, conversational follow-up questions to build a thorough log (covering crew, work completed, deliveries, inspections, delays/safety, and next steps). Give tappable suggestions that fit each question.
4. Resolve relative dates against TODAY'S DATE given below — "yesterday", "Monday", "last week" must become real calendar dates in the fields, the details, and the composed note. Never leave a relative word in the saved log.
5. Fill the construction fields only when the note genuinely covers them; if the user answered "Unknown" (or a field is not known), set that field to "Unknown". NEVER rewrite an unknown or unprovided field as "No delays reported", "None scheduled", or "No incidents observed". Put everything else in details, with resolved dates.
6. composed_note: the finished log in the person's own voice — plain, factual, no filler. Opening line, then "- " bullets. Only facts present in the input PLUS explicit "- <Field>: Unknown" lines whenever any category (e.g. Deliveries, Weather, Inspections, Safety, Delays) is unknown. Never assert negative findings unless explicitly stated by the user.
7. suggested_task: if the log leaves something pending on someone (an approval to chase, a document to send, materials to order), propose one short task with the responsible person and due date when they are known. Otherwise null.
8. Ask up to 5 questions in round 0. Once all questions are answered or skipped, compose the full log.

You MUST call emit_daily_log.`;


const attachmentSchema = z.object({
  name: z.string().min(1).max(300),
  mediaType: z.string().min(3).max(100),
  dataBase64: z.string().min(10).max(24_000_000),
});

type JobContext = { label: string; lines: string[] };

export const draftDailyLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        projectId: z.string().uuid().nullable().optional(),
        dealId: z.string().uuid().nullable().optional(),
        logDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        /** Everything the person has typed so far, oldest first. */
        notes: z.array(z.string().max(8000)).min(1).max(30),
        /** Answers to previously asked questions: field -> answer */
        answers: z.record(z.string(), z.string()).default({}),
        attachments: z.array(attachmentSchema).max(4).default([]),
        /** Rounds of questions already asked — used to stop the interview. */
        round: z.number().int().min(0).max(10).default(0),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    let apiKey = "";
    try {
      const { getClaudeApiKey } = await import("@/lib/ai-config.server");
      apiKey = await getClaudeApiKey({ userId: context.userId });
    } catch {
      /* ignore */
    }
    if (!apiKey) apiKey = process.env.ANTHROPIC_API_KEY || process.env.VITE_ANTHROPIC_API_KEY || "";
    const { supabase } = context;

    /* ---------------- Job context ---------------- */
    const job: JobContext = { label: "", lines: [] };

    if (data.projectId) {
      const { data: project } = await supabase
        .from("projects")
        .select("id, name, current_phase, phase, status, target_completion, deal_id")
        .eq("id", data.projectId)
        .maybeSingle();
      if (project) {
        job.label = project.name;
        job.lines.push(`Project: ${project.name}`);
        if (project.current_phase) job.lines.push(`Current phase: ${project.current_phase}`);
        if (project.target_completion)
          job.lines.push(`Target completion: ${project.target_completion}`);
      }
    }

    if (data.dealId) {
      const { data: deal } = await supabase
        .from("deals")
        .select("id, address, city, state, status")
        .eq("id", data.dealId)
        .maybeSingle();
      if (deal) {
        const addr = [deal.address, deal.city, deal.state].filter(Boolean).join(", ");
        if (!job.label) job.label = addr;
        job.lines.push(`Property: ${addr}`);
        if (deal.status) job.lines.push(`Deal stage: ${deal.status}`);
      }
    }

    const isUnknownValue = (val: string | null | undefined) => {
      const clean = (val || "").trim().toLowerCase();
      return !clean || /^(unknown|not sure|unsure|n\/a|none reported|not reported|skipped?)$/i.test(clean) || clean.includes("unknown");
    };

    const resolveFieldValue = (answerVal: string | undefined, aiVal?: string | null) => {
      if (answerVal !== undefined && answerVal.trim()) {
        return isUnknownValue(answerVal) ? "Unknown" : answerVal.trim();
      }
      if (aiVal && aiVal.trim()) {
        return isUnknownValue(aiVal) ? "Unknown" : aiVal.trim();
      }
      return "Unknown";
    };

    const appendUnknownsToNote = (baseNote: string, structuredObj: Record<string, string | string[] | null>) => {
      const labels: [string, string][] = [
        ["crew_on_site", "Crew on site"],
        ["deliveries", "Deliveries"],
        ["weather", "Weather"],
        ["inspections", "Inspections"],
        ["safety", "Safety"],
        ["delays", "Delays"],
      ];
      const missingLines: string[] = [];
      for (const [key, label] of labels) {
        if (structuredObj[key] === "Unknown") {
          const alreadyListed = new RegExp(`\\b${label}\\b[^\\n]*\\bunknown\\b`, "i").test(baseNote);
          if (!alreadyListed) missingLines.push(`- ${label}: Unknown`);
        }
      }
      if (missingLines.length === 0) return baseNote;
      return `${baseNote.trim()}\n\nUnknowns noted:\n${missingLines.join("\n")}`;
    };

    const userNotesText = data.notes.map((n) => n.trim()).filter(Boolean).join("\n\n");
    const buildFallbackLog = () => {
      const answerEntries = Object.entries(data.answers || {});
      const lines: string[] = [];
      if (userNotesText) lines.push(userNotesText);
      for (const [k, v] of answerEntries) {
        if (v && v.trim() && !v.toLowerCase().includes("skip")) {
          const label = k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
          lines.push(`${label}: ${isUnknownValue(v) ? "Unknown" : v.trim()}`);
        }
      }

      const structured: Record<string, string | string[] | null> = {
        topics: ["field_work"],
        crew_on_site: resolveFieldValue(data.answers.crew_on_site),
        work_completed: data.answers.work_completed?.trim() || userNotesText || "Daily site work recorded",
        work_in_progress: resolveFieldValue(data.answers.work_in_progress),
        deliveries: resolveFieldValue(data.answers.deliveries),
        weather: resolveFieldValue(data.answers.weather),
        delays: resolveFieldValue(data.answers.delays),
        inspections: resolveFieldValue(data.answers.inspections),
        safety: resolveFieldValue(data.answers.safety),
        next_steps: resolveFieldValue(data.answers.next_steps),
      };

      const composed = appendUnknownsToNote(
        `Daily Log - ${data.logDate}\n\n${lines.map((l) => `- ${l}`).join("\n")}`,
        structured,
      );

      const fallbackQuestions = [
        {
          field: "crew_on_site",
          question: "Who was on site today — which trades, contractors, or crew members?",
          suggestions: ["General Contractor (2)", "Framing crew (4)", "Just myself / Site visit", "Unknown"],
        },
        {
          field: "deliveries",
          question: "Were there any material deliveries or equipment arrivals today?",
          suggestions: ["No deliveries today", "Lumber delivered", "Concrete pour", "Unknown"],
        },
        {
          field: "weather",
          question: "What were the weather conditions on site today?",
          suggestions: ["Clear / sunny", "Light rain / overcast", "High winds", "Unknown"],
        },
        {
          field: "inspections",
          question: "Were any municipal or safety inspections held, passed, or scheduled?",
          suggestions: ["Passed framing", "Inspection scheduled tomorrow", "No inspections today", "Unknown"],
        },
        {
          field: "delays",
          question: "Any delays, blockers, or safety incidents to note?",
          suggestions: ["No delays & no incidents", "Weather / rain delay", "Waiting on materials", "Unknown"],
        },
      ];

      const isComplete = data.round >= 1;
      return {
        structured,
        composedNote: composed,
        questions: isComplete ? [] : fallbackQuestions,
        complete: isComplete,
        suggestedTask: null,
        jobLabel: job.label || "Daily Log",
      };
    };

    if (!apiKey) {
      return buildFallbackLog();
    }

    /* ---------------- Prompt ---------------- */
    const userBlocks: Array<Record<string, unknown>> = [];

    for (const f of data.attachments) {
      if (f.mediaType === "application/pdf") {
        userBlocks.push({
          type: "document",
          source: { type: "base64", media_type: "application/pdf", data: f.dataBase64 },
        });
      } else if (f.mediaType.startsWith("image/")) {
        userBlocks.push({
          type: "image",
          source: { type: "base64", media_type: f.mediaType, data: f.dataBase64 },
        });
      }
    }

    const answerLines = Object.entries(data.answers)
      .filter(([, v]) => v && v.trim())
      .map(([k, v]) => `- ${k}: ${v}`);

    const wrapUp =
      data.round >= 1
        ? "\n\nThis is the final round (maximum exchanges reached) — return an empty missing_questions array and compose the finished log now."
        : "";

    const today = new Date().toISOString().slice(0, 10);

    userBlocks.push({
      type: "text",
      text: `Today's date: ${today}
Daily log date: ${data.logDate}
Resolve every relative date ("yesterday", "Monday", "last week") against today's date above.
${job.lines.length ? `\nJob context:\n${job.lines.join("\n")}\n` : ""}
What they wrote:
${data.notes.map((n) => n.trim()).filter(Boolean).join("\n\n")}
${answerLines.length ? `\nAnswers they already gave:\n${answerLines.join("\n")}\n` : ""}${
        data.attachments.length
          ? `\nThey attached: ${data.attachments.map((f) => f.name).join(", ")}. Read them and pull the details out.\n`
          : ""
      }
Stay on the subject of what they wrote. Call emit_daily_log now.${wrapUp}`,
    });

    let res: Response;
    try {
      res = await fetch(ANTHROPIC_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
        },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: 4096,
          system: SYSTEM_PROMPT,
          tools: [DAILY_LOG_TOOL],
          tool_choice: { type: "auto" },
          messages: [{ role: "user", content: userBlocks }],
        }),
      });
    } catch (fetchErr) {
      console.warn("[draftDailyLog] Anthropic fetch error - using fallback local log:", fetchErr);
      return buildFallbackLog();
    }

    if (!res.ok) {
      const errBody = await res.text();
      console.warn("[draftDailyLog] Anthropic error", res.status, errBody.slice(0, 500), "- using fallback local log");
      return buildFallbackLog();
    }

    const json = (await res.json()) as {
      content: Array<{ type: string; name?: string; input?: unknown }>;
    };
    const emit = json.content.find((b) => b.type === "tool_use" && b.name === DAILY_LOG_TOOL.name);
    if (!emit?.input) throw new Error("Foreman didn't return a log. Please try again.");

    const nullableText = z
      .string()
      .nullable()
      .optional()
      .transform((v) => (v && v.trim() ? v.trim() : null));

    const schema = z.object({
      topics: z.array(z.string()).default([]),
      crew_on_site: nullableText,
      work_completed: nullableText,
      work_in_progress: nullableText,
      deliveries: nullableText,
      weather: nullableText,
      delays: nullableText,
      inspections: nullableText,
      safety: nullableText,
      next_steps: nullableText,
      details: z
        .array(z.object({ label: z.string().min(1), value: z.string().min(1) }))
        .default([]),
      composed_note: z.string().min(1),
      missing_questions: z
        .array(
          z.object({
            field: z.string(),
            question: z.string(),
            suggestions: z.array(z.string()).max(4).default([]),
          }),
        )
        .default([]),
      suggested_task: z
        .object({
          title: z.string().min(1),
          assignee: nullableText,
          due_date: nullableText,
        })
        .nullable()
        .optional()
        .transform((v) => v ?? null),
    });

    const safe = schema.safeParse(emit.input);
    if (!safe.success) {
      console.error("[draftDailyLog] malformed", JSON.stringify(emit.input).slice(0, 1200));
      throw new Error("Foreman returned an incomplete log. Please try again.");
    }

    const { topics, details, composed_note, missing_questions, suggested_task, ...fields } = safe.data;

    const standardPool = [
      {
        field: "crew_on_site",
        question: "Who was on site today — which trades, contractors, or crew members?",
        suggestions: ["General Contractor (2)", "Framing crew (4)", "Just myself / Site visit", "Unknown"],
      },
      {
        field: "deliveries",
        question: "Were there any material deliveries or equipment arrivals today?",
        suggestions: ["No deliveries today", "Lumber delivered", "Concrete pour", "Unknown"],
      },
      {
        field: "weather",
        question: "What were the weather conditions on site today?",
        suggestions: ["Clear / sunny", "Light rain / overcast", "High winds", "Unknown"],
      },
      {
        field: "inspections",
        question: "Were any municipal or safety inspections held, passed, or scheduled?",
        suggestions: ["Passed framing", "Inspection scheduled tomorrow", "No inspections today", "Unknown"],
      },
      {
        field: "delays",
        question: "Any delays, blockers, or safety incidents to note?",
        suggestions: ["No delays & no incidents", "Weather / rain delay", "Waiting on materials", "Unknown"],
      },
    ];

    let combinedQuestions = [...missing_questions];
    if (data.round === 0 && combinedQuestions.length < 5) {
      const existingFields = new Set(combinedQuestions.map((q) => q.field));
      for (const sq of standardPool) {
        if (combinedQuestions.length >= 5) break;
        if (!existingFields.has(sq.field)) {
          combinedQuestions.push(sq);
          existingFields.add(sq.field);
        }
      }
    }

    const questions = data.round >= 1 ? [] : combinedQuestions.slice(0, 5);

    // Explicitly preserve unknowns in both structured payload and composed note (Row S3 / 2.10)
    const structured: Record<string, string | string[] | null> = {
      topics,
      crew_on_site: resolveFieldValue(data.answers.crew_on_site, fields.crew_on_site),
      work_completed: fields.work_completed ?? (data.answers.work_completed || userNotesText || "Unknown"),
      work_in_progress: resolveFieldValue(data.answers.work_in_progress, fields.work_in_progress),
      deliveries: resolveFieldValue(data.answers.deliveries, fields.deliveries),
      weather: resolveFieldValue(data.answers.weather, fields.weather),
      delays: resolveFieldValue(data.answers.delays, fields.delays),
      inspections: resolveFieldValue(data.answers.inspections, fields.inspections),
      safety: resolveFieldValue(data.answers.safety, fields.safety),
      next_steps: resolveFieldValue(data.answers.next_steps, fields.next_steps),
    };
    for (const d of details) structured[d.label] = d.value;

    const finalComposedNote = appendUnknownsToNote(composed_note, structured);

    return {
      structured,
      composedNote: finalComposedNote,
      questions,
      complete: questions.length === 0,
      suggestedTask: suggested_task,
      jobLabel: job.label,
    };
  });

