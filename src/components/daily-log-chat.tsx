import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Loader2,
  Paperclip,
  Send,
  Target,
  X,
  Sparkles,
  ShieldCheck,
  Truck,
  Clock,
  CheckCircle,
  ChevronRight,
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { draftDailyLog } from "@/lib/daily-logs.functions";
import { parseFreeFormAddress } from "@/lib/address-validation";

const BUCKET = "daily-log-files";
const MAX_FILES = 4;
const MAX_FILE_BYTES = 20 * 1024 * 1024;

export type DailyLogJob = { kind: "project" | "deal"; id: string; label: string };

type Bubble = { id: string; role: "foreman" | "user"; text: string };
type Attachment = { name: string; mediaType: string; dataBase64: string; size: number; file: File };
type Question = { field: string; question: string; suggestions: string[] };
type SuggestedTask = { title: string; assignee: string | null; due_date: string | null };
type Step = "pick-job" | "date" | "note" | "questions" | "review" | "saving" | "done";

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const yesterdayIso = () => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const s = String(r.result ?? "");
      resolve(s.slice(s.indexOf(",") + 1));
    };
    r.onerror = () => reject(new Error("Could not read that file."));
    r.readAsDataURL(file);
  });
}

function prettyDate(iso: string) {
  try {
    const d = new Date(`${iso}T00:00:00`);
    return d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  } catch {
    return iso;
  }
}

export function DailyLogChat({
  open,
  onOpenChange,
  presetJob,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** Pre-selected job when opened from a project or deal page. */
  presetJob?: DailyLogJob | null;
  onSaved?: (logId: string) => void;
}) {
  const qc = useQueryClient();
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [step, setStep] = useState<Step>("pick-job");
  const [job, setJob] = useState<DailyLogJob | null>(null);
  const [logDate, setLogDate] = useState(todayIso());
  const [notes, setNotes] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [round, setRound] = useState(0);
  const [draftNote, setDraftNote] = useState("");
  const [structured, setStructured] = useState<Record<string, string | string[] | null>>({});
  const [suggestedTask, setSuggestedTask] = useState<SuggestedTask | null>(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [makeTask, setMakeTask] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const say = (text: string) =>
    setBubbles((b) => [...b, { id: crypto.randomUUID(), role: "foreman", text }]);
  const echo = (text: string) =>
    setBubbles((b) => [...b, { id: crypto.randomUUID(), role: "user", text }]);

  useEffect(() => {
    if (!open) return;
    setJob(presetJob ?? null);
    setLogDate(todayIso());
    setNotes([]);
    setAnswers({});
    setAttachments([]);
    setQuestions([]);
    setQIndex(0);
    setRound(0);
    setDraftNote("");
    setStructured({});
    setSuggestedTask(null);
    setTaskTitle("");
    setMakeTask(false);
    setInput("");
    setBusy(false);

    if (presetJob) {
      setStep("note");
      setBubbles([
        {
          id: crypto.randomUUID(),
          role: "foreman",
          text: `Daily log for ${presetJob.label}, ${prettyDate(todayIso())}. Tell me how the day went — what got done on site, any inspections, deliveries, or delays?`,
        },
      ]);
    } else {
      setStep("pick-job");
      setBubbles([
        {
          id: crypto.randomUUID(),
          role: "foreman",
          text: "Let's write today's log. Which property or job is this for?",
        },
      ]);
    }
  }, [open, presetJob]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [bubbles, step, questions, qIndex]);

  useEffect(() => {
    if (step === "pick-job" || step === "date" || step === "note" || step === "questions") {
      const t = setTimeout(() => inputRef.current?.focus(), 80);
      return () => clearTimeout(t);
    }
  }, [step, qIndex]);

  /* ------------------------------ jobs ------------------------------ */

  const { data: projects = [] } = useQuery({
    queryKey: ["daily-log-projects"],
    enabled: open && !presetJob,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("projects")
        .select("id, name, current_phase")
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: deals = [] } = useQuery({
    queryKey: ["daily-log-deals"],
    enabled: open && !presetJob,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deals")
        .select("id, address, city, state")
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      return data ?? [];
    },
  });

  const jobOptions = useMemo<DailyLogJob[]>(() => {
    return [
      ...deals.map((d) => ({
        kind: "deal" as const,
        id: d.id,
        label: [d.address, d.city, d.state].filter(Boolean).join(", ") || "Untitled deal",
      })),
      ...projects.map((p) => ({ kind: "project" as const, id: p.id, label: p.name })),
    ];
  }, [projects, deals]);

  /* ---------------------------- attachments ---------------------------- */

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const room = MAX_FILES - attachments.length;
    const picked = Array.from(files).slice(0, Math.max(0, room));
    if (!picked.length) {
      toast.error(`You can attach up to ${MAX_FILES} files per log.`);
      return;
    }
    for (const file of picked) {
      if (file.size > MAX_FILE_BYTES) {
        toast.error(`${file.name} is over 20MB.`);
        continue;
      }
      try {
        const dataBase64 = await fileToBase64(file);
        setAttachments((a) => [
          ...a,
          { name: file.name, mediaType: file.type || "application/octet-stream", dataBase64, size: file.size, file },
        ]);
      } catch {
        toast.error(`Couldn't read ${file.name}.`);
      }
    }
  };

  /* ------------------------------ flow handlers ------------------------------ */

  // Exchange 1: User gives property name/address in free text or taps chip
  const submitProperty = (rawText: string) => {
    const raw = rawText.trim();
    if (!raw) return;
    echo(raw);
    setInput("");

    // Check if matches existing job
    const lower = raw.toLowerCase();
    const matched = jobOptions.find(
      (j) => j.label.toLowerCase().includes(lower) || lower.includes(j.label.toLowerCase())
    );

    let selectedJob: DailyLogJob;
    if (matched) {
      selectedJob = matched;
    } else {
      const parsed = parseFreeFormAddress(raw);
      const label = parsed.formattedAddress || raw;
      selectedJob = { kind: "deal", id: crypto.randomUUID(), label };
    }

    setJob(selectedJob);
    say(`Got it for ${selectedJob.label}. What date is this log for?`);
    setStep("date");
  };

  // Exchange 2: User gives date in text, taps chip ("Today", "Yesterday") or calendar
  const submitDate = (rawText: string) => {
    const text = rawText.trim();
    if (!text) return;
    let resolved = text;
    if (/^today$/i.test(text)) {
      resolved = todayIso();
    } else if (/^yesterday$/i.test(text)) {
      resolved = yesterdayIso();
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      resolved = text;
    } else {
      const parsed = new Date(text);
      if (!isNaN(parsed.getTime())) {
        resolved = parsed.toISOString().slice(0, 10);
      } else {
        resolved = todayIso();
      }
    }

    echo(prettyDate(resolved));
    setInput("");
    setLogDate(resolved);
    say("Tell me how the day went — what work got completed, any deliveries, inspections, or delays?");
    setStep("note");
  };

  // Exchange 3: User submits initial plain-language entry
  const runDraft = async (nextNotes: string[], nextAnswers: Record<string, string>, nextRound: number) => {
    setBusy(true);
    try {
      const res = await draftDailyLog({
        data: {
          projectId: job?.kind === "project" ? job.id : null,
          dealId: job?.kind === "deal" ? job.id : null,
          logDate,
          notes: nextNotes.length ? nextNotes : ["(no written note — see attachments)"],
          answers: nextAnswers,
          attachments: attachments.map((a) => ({
            name: a.name,
            mediaType: a.mediaType,
            dataBase64: a.dataBase64,
          })),
          round: nextRound,
        },
      });

      setDraftNote(res.composedNote);
      setStructured(res.structured as Record<string, string | string[] | null>);
      setSuggestedTask(res.suggestedTask ?? null);
      if (res.suggestedTask) setTaskTitle(res.suggestedTask.title);

      // Transition to questions or review
      if (nextRound > 0 || !res.questions || res.questions.length === 0) {
        setQuestions([]);
        say("That covers it. Here's the log — edit anything before you post it.");
        if (res.suggestedTask && job?.kind === "project") {
          say(`Want a task for this too — "${res.suggestedTask.title}"?`);
        }
        setStep("review");
      } else {
        // Expand to at least 4-5 reasonable questions
        let qList: Question[] = [...res.questions];
        if (qList.length < 5) {
          const standardPool: Question[] = [
            {
              field: "crew_on_site",
              question: "Who was on site today — which trades, contractors, or crew members?",
              suggestions: ["General Contractor (2)", "Framing crew (4)", "Subcontractors", "Just myself / Site visit", "No crew on site"],
            },
            {
              field: "work_completed",
              question: "What specific work was completed or worked on site today?",
              suggestions: ["Framing progress", "Rough-in ongoing", "Site inspection completed", "Demolition in progress", "Cleanup & prep"],
            },
            {
              field: "deliveries",
              question: "Were there any material deliveries or equipment arrivals today?",
              suggestions: ["No deliveries today", "Lumber delivered", "Concrete pour", "Drywall / supplies arrived", "Equipment rental"],
            },
            {
              field: "inspections",
              question: "Were any municipal or safety inspections held or scheduled?",
              suggestions: ["No inspections scheduled", "Passed framing", "Passed rough-in", "Inspection scheduled tomorrow", "Failed - needs rework"],
            },
            {
              field: "delays",
              question: "Any delays, weather issues, or safety incidents to note?",
              suggestions: ["No delays / Good weather", "Rain delay", "Waiting on materials", "Waiting on trade / sub", "No incidents observed"],
            },
          ];

          const existingFields = new Set(qList.map((q) => q.field));
          for (const sq of standardPool) {
            if (qList.length >= 5) break;
            if (!existingFields.has(sq.field)) {
              qList.push(sq);
              existingFields.add(sq.field);
            }
          }
        }

        const capped = qList.slice(0, 5);
        setQuestions(capped);
        setQIndex(0);
        setRound(1);
        const upNext = capped.length - 1;
        say(`[Question 1 of ${capped.length} · ${upNext} up next]\n${capped[0].question}`);
        setStep("questions");
      }
    } catch (err) {
      say(err instanceof Error ? err.message : "Something went wrong. Try sending that again.");
    } finally {
      setBusy(false);
    }
  };

  const submitNote = async () => {
    const text = input.trim();
    if (!text && attachments.length === 0) return;
    if (text) echo(text);
    if (attachments.length) echo(`📎 ${attachments.map((a) => a.name).join(", ")}`);
    setInput("");
    const nextNotes = text ? [...notes, text] : notes;
    setNotes(nextNotes);
    say("Reading that…");
    await runDraft(nextNotes, answers, 0);
  };

  // Follow-up questions flow (up to 5 questions with skip & finish early)
  const submitAnswer = async (value: string) => {
    const text = value.trim();
    if (!text) return;
    const q = questions[qIndex];
    if (!q) return;
    echo(text);
    setInput("");
    const nextAnswers = { ...answers, [q.field]: text };
    setAnswers(nextAnswers);

    if (qIndex + 1 < questions.length) {
      const nextIdx = qIndex + 1;
      setQIndex(nextIdx);
      const remaining = questions.length - nextIdx - 1;
      const upNextStr = remaining === 0 ? "Final question" : `${remaining} up next`;
      say(`[Question ${nextIdx + 1} of ${questions.length} · ${upNextStr}]\n${questions[nextIdx].question}`);
      return;
    }

    say("Got it — putting the log together…");
    await runDraft(notes, nextAnswers, 1);
  };

  const skipQuestion = async () => {
    const q = questions[qIndex];
    if (!q) return;
    echo("⏭️ Skipped this question");
    setInput("");
    const nextAnswers = { ...answers, [q.field]: "None reported" };
    setAnswers(nextAnswers);

    if (qIndex + 1 < questions.length) {
      const nextIdx = qIndex + 1;
      setQIndex(nextIdx);
      const remaining = questions.length - nextIdx - 1;
      const upNextStr = remaining === 0 ? "Final question" : `${remaining} up next`;
      say(`[Question ${nextIdx + 1} of ${questions.length} · ${upNextStr}]\n${questions[nextIdx].question}`);
      return;
    }

    say("Got it — putting the log together…");
    await runDraft(notes, nextAnswers, 1);
  };

  const finishLogNow = async () => {
    echo("Create log now with answers so far");
    setInput("");
    say("Got it — compiling your log now…");
    await runDraft(notes, answers, 1);
  };

  /* ------------------------------- saving ------------------------------- */

  const save = async () => {
    if (!draftNote.trim()) {
      toast.error("The log is empty.");
      return;
    }
    setStep("saving");
    try {
      const { data: auth } = await supabase.auth.getUser();
      const user = auth.user;
      if (!user) throw new Error("You're signed out — sign in again to post this log.");

      const { data: profile } = await supabase
        .from("profiles")
        .select("full_name, display_name")
        .eq("id", user.id)
        .maybeSingle();
      const authorName =
        profile?.full_name?.trim() ||
        profile?.display_name?.trim() ||
        user.email?.split("@")[0] ||
        "Team member";

      // Ensure all unmentioned fields name unknowns explicitly in structured record
      const finalStructured: Record<string, string | string[] | null> = {
        topics: structured.topics || ["field_work"],
        crew_on_site: structured.crew_on_site || "None reported",
        work_completed: structured.work_completed || draftNote.slice(0, 100),
        work_in_progress: structured.work_in_progress || "None reported",
        deliveries: structured.deliveries || "None reported",
        delays: structured.delays || "No delays reported",
        inspections: structured.inspections || "None scheduled",
        safety: structured.safety || "No incidents observed",
        next_steps: structured.next_steps || "None specified",
        ...structured,
      };

      const { data: created, error } = await supabase
        .from("daily_logs")
        .insert({
          owner_id: user.id,
          project_id: job?.kind === "project" ? job.id : null,
          deal_id: job?.kind === "deal" ? job.id : null,
          log_date: logDate,
          author_name: authorName,
          notes: draftNote.trim(),
          structured: finalStructured,
          status: "posted",
        })
        .select("id")
        .single();
      if (error) throw new Error(error.message);

      for (const a of attachments) {
        const safeName = a.name.replace(/[^\w.\-]+/g, "_");
        const path = `${user.id}/${created.id}/${crypto.randomUUID()}-${safeName}`;
        const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, a.file, {
          contentType: a.mediaType,
          upsert: false,
        });
        if (upErr) {
          toast.error(`Couldn't upload ${a.name}: ${upErr.message}`);
          continue;
        }
        await supabase.from("daily_log_files").insert({
          log_id: created.id,
          owner_id: user.id,
          storage_path: path,
          file_name: a.name,
          mime_type: a.mediaType,
          size_bytes: a.size,
        });
      }

      if (makeTask && suggestedTask && job?.kind === "project" && taskTitle.trim()) {
        const { error: taskErr } = await supabase.from("tasks").insert({
          owner_id: user.id,
          project_id: job.id,
          title: taskTitle.trim(),
          status: "open",
          assignee: suggestedTask.assignee,
          due_date: suggestedTask.due_date,
        });
        if (taskErr) toast.error(`Log posted, but the task didn't save: ${taskErr.message}`);
        else await qc.invalidateQueries({ queryKey: ["tasks"] });
      }

      await qc.invalidateQueries({ queryKey: ["daily-logs"] });
      toast.success("Daily log posted");
      setStep("done");
      onSaved?.(created.id);
      setTimeout(() => onOpenChange(false), 700);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't post the log");
      setStep("review");
    }
  };

  /* ------------------------------- render ------------------------------- */

  const currentQuestion = questions[qIndex];

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-w-2xl p-0 gap-0 overflow-hidden max-h-[calc(100dvh-2rem)] flex flex-col my-auto">
        <DialogHeader className="px-5 py-3.5 border-b border-border pr-12 min-w-0 shrink-0">
          <DialogTitle className="flex items-center gap-2 text-base min-w-0">
            <ClipboardList className="size-4 text-primary shrink-0" />
            <span className="shrink-0 font-display">New daily log</span>
            {job && (
              <span className="ml-1 min-w-0 flex-1 truncate text-xs font-normal text-muted-foreground" title={job.label}>
                · {job.label}
              </span>
            )}
            {step === "questions" && questions.length > 0 && (
              <span className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-primary/10 text-primary border border-primary/20 shrink-0">
                <Sparkles className="size-3" /> Question {qIndex + 1}/{questions.length} ({questions.length - qIndex - 1} up next)
              </span>
            )}
          </DialogTitle>
        </DialogHeader>

        <div
          ref={scrollRef}
          className={
            step === "review" || step === "saving"
              ? "max-h-[20vh] overflow-y-auto px-5 py-3 space-y-2 min-w-0 shrink-0 bg-muted/10 border-b border-border/60"
              : "max-h-[50vh] overflow-y-auto px-5 py-4 space-y-3 min-w-0 flex-1"
          }
        >
          {bubbles.map((b) => (
            <div key={b.id} className={b.role === "user" ? "flex justify-end min-w-0" : "flex min-w-0"}>
              <div
                className={
                  b.role === "user"
                    ? "max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3.5 py-2 text-sm text-primary-foreground break-words [overflow-wrap:anywhere]"
                    : "max-w-[90%] text-sm leading-relaxed text-foreground break-words [overflow-wrap:anywhere]"
                }
              >
                {b.text}
              </div>
            </div>
          ))}
          {busy && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> Foreman is thinking…
            </div>
          )}
        </div>

        {/* Unified Conversational Composer across all steps */}
        {(step === "pick-job" || step === "date" || step === "note" || step === "questions") && (
          <div className="border-t border-border p-4 space-y-2.5 bg-muted/10 w-full min-w-0 shrink-0">
            {/* Tap-to-answer chips */}
            {step === "pick-job" && jobOptions.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none min-w-0">
                <span className="text-[10px] font-mono text-muted-foreground shrink-0 flex items-center gap-1">
                  <Building2 className="size-3" /> Quick pick:
                </span>
                {jobOptions.slice(0, 4).map((j) => (
                  <button
                    key={`${j.kind}-${j.id}`}
                    type="button"
                    disabled={busy}
                    onClick={() => submitProperty(j.label)}
                    className="shrink-0 rounded-full border border-border bg-card px-2.5 py-1 text-xs transition hover:border-primary/40 hover:text-primary disabled:opacity-50 flex items-center gap-1"
                  >
                    <span className="max-w-[140px] truncate">{j.label}</span>
                  </button>
                ))}
              </div>
            )}

            {step === "date" && (
              <div className="flex flex-wrap items-center gap-2 pb-1 min-w-0">
                <span className="text-[10px] font-mono text-muted-foreground shrink-0 flex items-center gap-1">
                  <CalendarDays className="size-3" /> Quick pick:
                </span>
                {["Today", "Yesterday", "Monday"].map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={busy}
                    onClick={() => submitDate(s)}
                    className="shrink-0 rounded-full border border-border bg-card px-3 py-1 text-xs transition hover:border-primary/40 hover:text-primary disabled:opacity-50 font-medium"
                  >
                    {s}
                  </button>
                ))}
                <div className="flex items-center gap-1.5 sm:ml-auto">
                  <input
                    type="date"
                    value={logDate}
                    onChange={(e) => {
                      if (e.target.value) submitDate(e.target.value);
                    }}
                    className="h-7 rounded-md border border-border bg-card px-2 text-xs font-mono focus:border-primary/50 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {step === "questions" && (
              <div className="space-y-2 pb-1">
                <div className="flex items-center justify-between text-[11px] font-mono px-0.5">
                  <span className="flex items-center gap-1.5 font-semibold text-foreground">
                    <span className="size-2 rounded-full bg-primary animate-pulse" />
                    Question {qIndex + 1} of {questions.length}
                    <span className="text-muted-foreground font-normal">
                      · {questions.length - qIndex - 1 === 0 ? "Final question" : `${questions.length - qIndex - 1} up next`}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void finishLogNow()}
                    className="text-[11px] font-semibold text-primary hover:underline flex items-center gap-1 disabled:opacity-50"
                    title="Skip remaining questions and generate log now"
                  >
                    <CheckCircle2 className="size-3.5 text-emerald-500" />
                    <span>Create log now ({qIndex} answered)</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {currentQuestion?.suggestions?.map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={busy}
                      onClick={() => void submitAnswer(s)}
                      className="rounded-full border border-border bg-card px-3 py-1 text-xs transition hover:border-primary/40 hover:text-primary disabled:opacity-50 font-medium shadow-2xs"
                    >
                      {s}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void skipQuestion()}
                    className="rounded-full border border-dashed border-border bg-muted/30 px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/60 transition disabled:opacity-50 font-medium flex items-center gap-1 ml-auto sm:ml-0"
                    title="Skip this question"
                  >
                    <ChevronRight className="size-3" />
                    <span>Skip this question</span>
                  </button>
                </div>
              </div>
            )}

            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {attachments.map((a, i) => (
                  <span
                    key={`${a.name}-${i}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-1 text-xs"
                  >
                    <Paperclip className="size-3" />
                    <span className="max-w-[160px] truncate">{a.name}</span>
                    <button
                      onClick={() => setAttachments((prev) => prev.filter((_, idx) => idx !== i))}
                      aria-label={`Remove ${a.name}`}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex items-end gap-2 w-full min-w-0">
              {step === "note" && (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    multiple
                    accept="image/*,application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      void addFiles(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={busy}
                    aria-label="Attach photos or documents"
                    className="mb-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground transition hover:text-foreground disabled:opacity-50"
                  >
                    <Paperclip className="size-4" />
                  </button>
                </>
              )}

              <textarea
                ref={inputRef}
                rows={step === "note" ? 3 : 1}
                value={input}
                disabled={busy}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (step === "pick-job") submitProperty(input);
                    else if (step === "date") submitDate(input);
                    else if (step === "note") void submitNote();
                    else if (step === "questions") void submitAnswer(input);
                  }
                }}
                placeholder={
                  step === "pick-job"
                    ? "Type property address or job name (or tap a chip above)..."
                    : step === "date"
                      ? "Type date (e.g. Today, Yesterday) or pick date above..."
                      : step === "note"
                        ? "Crew poured the slab today, inspection passed, waiting on windows…"
                        : "Type your answer (or tap a chip / skip above)…"
                }
                className="flex-1 min-w-0 resize-none rounded-lg border border-border bg-card px-3 py-2 text-sm focus:border-primary/50 focus:outline-none disabled:opacity-60"
              />

              <button
                type="button"
                onClick={() => {
                  if (step === "pick-job") submitProperty(input);
                  else if (step === "date") submitDate(input);
                  else if (step === "note") void submitNote();
                  else if (step === "questions") void submitAnswer(input);
                }}
                disabled={busy || (!input.trim() && !(step === "note" && attachments.length > 0))}
                aria-label="Send"
                className="mb-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground transition hover:bg-primary/90 disabled:opacity-40"
              >
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4 shrink-0" />}
              </button>
            </div>
          </div>
        )}

        {/* Review & Post Step with Explicit Unknowns */}
        {(step === "review" || step === "saving") && (
          <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 w-full min-w-0">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <label className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5 shrink-0">
                <CheckCircle2 className="size-3.5 text-emerald-500" />
                Structured Log · {prettyDate(logDate)}
              </label>
              <span className="text-[10px] font-mono text-muted-foreground truncate max-w-[200px]" title={job?.label}>{job?.label}</span>
            </div>

            <textarea
              rows={3}
              value={draftNote}
              onChange={(e) => setDraftNote(e.target.value)}
              disabled={step === "saving"}
              className="w-full resize-y rounded-lg border border-border bg-card px-3 py-2 text-sm leading-relaxed focus:border-primary/50 focus:outline-none disabled:opacity-60 min-h-[64px]"
            />

            {/* Explicit Unknowns Structured Record Display */}
            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono bg-muted/20 p-2.5 rounded-lg border border-border">
              <div>
                <span className="text-muted-foreground">Crew on site:</span>{" "}
                <span className="font-semibold text-foreground">
                  {String(structured.crew_on_site || "None reported")}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">Delays:</span>{" "}
                <span className="font-semibold text-foreground">
                  {String(structured.delays || "No delays reported")}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">Inspections:</span>{" "}
                <span className="font-semibold text-foreground">
                  {String(structured.inspections || "None scheduled")}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">Safety:</span>{" "}
                <span className="font-semibold text-foreground">
                  {String(structured.safety || "No incidents observed")}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">Deliveries:</span>{" "}
                <span className="font-semibold text-foreground">
                  {String(structured.deliveries || "None reported")}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">Next steps:</span>{" "}
                <span className="font-semibold text-foreground">
                  {String(structured.next_steps || "None specified")}
                </span>
              </div>
            </div>

            {suggestedTask && job?.kind === "project" && (
              <div className="rounded-lg border border-border bg-muted/30 p-2.5 space-y-2">
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={makeTask}
                    disabled={step === "saving"}
                    onChange={(e) => setMakeTask(e.target.checked)}
                    className="size-3.5 accent-[hsl(var(--primary))]"
                  />
                  Also create a follow-up task
                </label>
                {makeTask && (
                  <div className="space-y-1.5 pl-5">
                    <input
                      value={taskTitle}
                      onChange={(e) => setTaskTitle(e.target.value)}
                      disabled={step === "saving"}
                      className="w-full rounded-lg border border-border bg-card px-3 py-1.5 text-xs focus:border-primary/50 focus:outline-none"
                    />
                    <p className="text-[10px] text-muted-foreground">
                      {suggestedTask.assignee ? `Assigned to ${suggestedTask.assignee}` : "Unassigned"}
                      {suggestedTask.due_date ? ` · due ${suggestedTask.due_date}` : ""}
                    </p>
                  </div>
                )}
              </div>
            )}

            {attachments.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {attachments.length} attachment{attachments.length > 1 ? "s" : ""} will be saved with this log.
              </p>
            )}

            <div className="sticky bottom-0 bg-card/95 backdrop-blur-xs py-2.5 -mx-4 -mb-4 px-4 border-t border-border flex justify-end gap-2 shrink-0 z-10">
              <button
                type="button"
                onClick={() => setStep("note")}
                disabled={step === "saving"}
                className="rounded-lg border border-border px-3.5 py-1.5 text-xs font-display font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                Add more
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={step === "saving"}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-1.5 text-xs font-display font-bold uppercase tracking-wider text-primary-foreground hover:bg-primary/90 disabled:opacity-60 shadow-sm"
              >
                {step === "saving" ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" /> Posting…
                  </>
                ) : (
                  "Post log"
                )}
              </button>
            </div>
          </div>
        )}

        {step === "done" && (
          <div className="flex items-center gap-2 border-t border-border p-5 text-sm text-emerald-600">
            <CheckCircle2 className="size-4" /> Log posted.
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

