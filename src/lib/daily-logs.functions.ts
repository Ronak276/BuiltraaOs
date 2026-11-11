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
      deliveries: { type: ["string", "null"], description: "Deliveries that arrived or were missed." },
      delays: { type: ["string", "null"], description: "Delays, weather impact, or issues." },
      inspections: { type: ["string", "null"], description: "Inspections passed, failed, or scheduled." },
      safety: { type: ["string", "null"], description: "Safety incidents or observations." },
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
          "The finished log in clean plain English: a short opening line, then short '- ' bullet lines for the concrete details. Never invent facts. Never mention missing information.",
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
5. Fill the construction fields only when the note genuinely covers them; otherwise null. Put everything else in details, with resolved dates.
6. composed_note: the finished log in the person's own voice — plain, factual, no filler. Opening line, then "- " bullets. Only facts present in the input. NEVER write "not provided", "N/A", "unknown", or any placeholder, and never mention what is missing.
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

    const userNotesText = data.notes.map((n) => n.trim()).filter(Boolean).join("\n\n");
    const buildFallbackLog = () => {
      const answerEntries = Object.entries(data.answers || {});
      const lines: string[] = [];
      if (userNotesText) lines.push(userNotesText);
      for (const [k, v] of answerEntries) {
        if (v && v.trim() && !v.toLowerCase().includes("skip")) {
          const label = k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
          lines.push(`${label}: ${v}`);
        }
      }

      const composed = `Daily Log - ${data.logDate}\n\n${lines.map((l) => `- ${l}`).join("\n")}`;
      const allFallbackText = [
        userNotesText,
        ...Object.values(data.answers || {}),
      ].join(" ");

      const isFallbackUnknown = (fieldNames: string[]) => {
        const norm = allFallbackText.toLowerCase();
        for (const f of fieldNames) {
          if (new RegExp(`${f}\\b[^.\\n]*?\\b(unknown|unspecified|not known|unclear|none)`, "i").test(norm)) return true;
          if (new RegExp(`\\b(unknown|unspecified|not known|unclear)[^.\\n]*?\\b${f}`, "i").test(norm)) return true;
        }
        return false;
      };

      const delaysVal = data.answers.delays || (isFallbackUnknown(["delay", "delays"]) ? "Unknown" : "No delays reported");
      const inspectionsVal = data.answers.inspections || (isFallbackUnknown(["inspection", "inspections"]) ? "Unknown" : "None scheduled");
      const safetyVal = data.answers.safety || (isFallbackUnknown(["safety", "incident", "hazard"]) ? "Unknown" : "No incidents observed");
      const deliveriesVal = data.answers.deliveries || (isFallbackUnknown(["delivery", "deliveries", "material arrival"]) ? "Unknown" : "None reported");
      const weatherVal = isFallbackUnknown(["weather", "rain", "temperature", "conditions"]) ? "Unknown" : null;

      const structured: Record<string, string | string[] | null> = {
        topics: ["field_work"],
        crew_on_site: data.answers.crew_on_site || (isFallbackUnknown(["crew", "trade", "subcontractor"]) ? "Unknown" : "None reported"),
        work_completed: data.answers.work_completed || userNotesText || "Daily site work recorded",
        work_in_progress: data.answers.work_in_progress || "None reported",
        deliveries: deliveriesVal,
        delays: delaysVal,
        inspections: inspectionsVal,
        safety: safetyVal,
        next_steps: data.answers.next_steps || "None specified",
      };
      if (weatherVal) structured.weather = weatherVal;

      const fallbackQuestions = [
        {
          field: "crew_on_site",
          question: "Who was on site today — which trades, contractors, or crew members?",
          suggestions: ["General Contractor (2)", "Framing crew (4)", "Subcontractors", "Just myself / Site visit", "No crew on site"],
        },
        {
          field: "work_completed",
          question: "What specific work was completed or worked on today?",
          suggestions: ["Framing progress", "Rough-in ongoing", "Site inspection completed", "Demolition in progress", "Cleanup & prep"],
        },
        {
          field: "deliveries",
          question: "Were there any material deliveries or equipment arrivals today?",
          suggestions: ["No deliveries today", "Lumber delivered", "Concrete pour", "Drywall / supplies arrived", "Equipment rental"],
        },
        {
          field: "inspections",
          question: "Were any municipal or safety inspections held, passed, or scheduled?",
          suggestions: ["No inspections scheduled", "Passed framing", "Passed rough-in", "Inspection scheduled tomorrow", "Failed - needs rework"],
        },
        {
          field: "delays",
          question: "Any delays, weather issues, or safety incidents to note?",
          suggestions: ["No delays / Good weather", "Rain delay", "Waiting on materials", "Waiting on trade / sub", "No incidents observed"],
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
${answerLines.length ? `\nAnswers they already gave:\n${answerLines.join("\n")}\n` : ""}${data.attachments.length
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
        suggestions: ["General Contractor (2)", "Framing crew (4)", "Subcontractors", "Just myself / Site visit", "No crew on site"],
      },
      {
        field: "work_completed",
        question: "What specific work was completed or worked on today?",
        suggestions: ["Framing progress", "Rough-in ongoing", "Site inspection completed", "Demolition in progress", "Cleanup & prep"],
      },
      {
        field: "deliveries",
        question: "Were there any material deliveries or equipment arrivals today?",
        suggestions: ["No deliveries today", "Lumber delivered", "Concrete pour", "Drywall / supplies arrived", "Equipment rental"],
      },
      {
        field: "inspections",
        question: "Were any municipal or safety inspections held, passed, or scheduled?",
        suggestions: ["No inspections scheduled", "Passed framing", "Passed rough-in", "Inspection scheduled tomorrow", "Failed - needs rework"],
      },
      {
        field: "delays",
        question: "Any delays, weather issues, or safety incidents to note?",
        suggestions: ["No delays / Good weather", "Rain delay", "Waiting on materials", "Waiting on trade / sub", "No incidents observed"],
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

    // Helper to check if user explicitly stated a field was unknown / unspecified
    const allContextText = [
      ...data.notes,
      ...Object.values(data.answers || {}),
    ].join(" ");

    const isUnknown = (fieldNames: string[]) => {
      const norm = allContextText.toLowerCase();
      for (const f of fieldNames) {
        if (new RegExp(`${f}\\b[^.\\n]*?\\b(unknown|unspecified|not known|unclear|none)`, "i").test(norm)) return true;
        if (new RegExp(`\\b(unknown|unspecified|not known|unclear)[^.\\n]*?\\b${f}`, "i").test(norm)) return true;
      }
      return false;
    };

    // Record fields in the structured payload, explicitly honoring unknowns without stating facts not given
    const delaysVal = fields.delays ?? (isUnknown(["delay", "delays"]) ? "Unknown" : "No delays reported");
    const inspectionsVal = fields.inspections ?? (isUnknown(["inspection", "inspections"]) ? "Unknown" : "None scheduled");
    const safetyVal = fields.safety ?? (isUnknown(["safety", "incident", "hazard"]) ? "Unknown" : "No incidents observed");
    const deliveriesVal = fields.deliveries ?? (isUnknown(["delivery", "deliveries", "material arrival"]) ? "Unknown" : "None reported");
    const weatherVal = isUnknown(["weather", "rain", "temperature", "conditions"]) ? "Unknown" : null;

    const structured: Record<string, string | string[] | null> = {
      topics,
      crew_on_site: fields.crew_on_site ?? (isUnknown(["crew", "trade", "subcontractor"]) ? "Unknown" : "None reported"),
      work_completed: fields.work_completed ?? "None reported",
      work_in_progress: fields.work_in_progress ?? "None reported",
      deliveries: deliveriesVal,
      delays: delaysVal,
      inspections: inspectionsVal,
      safety: safetyVal,
      next_steps: fields.next_steps ?? "None specified",
    };
    if (weatherVal) structured.weather = weatherVal;
    for (const d of details) structured[d.label] = d.value;

    return {
      structured,
      composedNote: composed_note,
      questions,
      complete: questions.length === 0,
      suggestedTask: suggested_task,
      jobLabel: job.label,
    };
  });

