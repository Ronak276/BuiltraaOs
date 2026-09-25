import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Hammer,
  Loader2,
  Paperclip,
  X,
  CheckCircle2,
  FileText,
  CalendarDays,
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { generateScheduleFromBrief } from "@/lib/schedules.functions";

/* ------------------------------------------------------------------ */
/* Question script                                                     */
/* ------------------------------------------------------------------ */

type Question = {
  key: string;
  prompt: string;
  options?: string[];
  freeText?: boolean;
  placeholder?: string;
  /** Skip this question based on prior answers */
  skipIf?: (a: Record<string, string>) => boolean;
};

const PROJECT_QUESTIONS: Question[] = [
  {
    key: "Property type",
    prompt: "What are we building?",
    options: ["Single-family home", "Townhome", "Duplex", "Multi-family", "Addition / remodel"],
  },
  {
    key: "Number of units",
    prompt: "How many units?",
    options: ["2", "3-4", "5-10", "10+"],
    freeText: true,
    placeholder: "e.g. 6",
    skipIf: (a) =>
      !["Townhome", "Duplex", "Multi-family"].includes(a["Property type"] ?? ""),
  },
  {
    key: "Total square footage",
    prompt: "How big is it, in total square feet?",
    options: ["Under 1,500", "1,500 – 2,500", "2,500 – 4,000", "4,000+"],
    freeText: true,
    placeholder: "e.g. 2,340 sf",
  },
  {
    key: "Stories",
    prompt: "How many stories?",
    options: ["One story", "Two story", "Three+ stories"],
  },
  {
    key: "Interior staircase",
    prompt: "Is there an interior staircase to frame and finish?",
    options: ["Yes", "No"],
    skipIf: (a) => a["Stories"] === "One story",
  },
  {
    key: "Foundation",
    prompt: "What's the foundation?",
    options: ["Slab on grade", "Stem wall", "Elevated / pilings", "Crawl space", "Basement"],
  },
  {
    key: "Exterior structure",
    prompt: "How are the walls built?",
    options: ["Wood frame", "CMU block", "Block first floor / frame second", "ICF / concrete"],
  },
  {
    key: "Roof",
    prompt: "What kind of roof?",
    options: ["Shingle", "Metal", "Tile", "Flat / TPO"],
  },
  {
    key: "Finish level",
    prompt: "What finish level are you building to?",
    options: ["Builder grade", "Mid-range", "High-end", "Luxury"],
  },
  {
    key: "Site notes",
    prompt: "Anything else that affects sequencing — pool, garage, septic, seawall, impact windows?",
    freeText: true,
    placeholder: "Optional — type it or skip",
    options: ["Nothing else"],
  },
];

/* ------------------------------------------------------------------ */

type Bubble = { id: string; role: "foreman" | "user"; text: string };

type Step =
  | "link"
  | "pick-deal"
  | "pick-estimate"
  | "existing-plans"
  | "pick-existing-doc"
  | "plans"
  | "upload"
  | "questions"
  | "start-date"
  | "working"
  | "done";

type PlanFile = { name: string; mediaType: string; dataBase64: string; size: number };

const todayIso = () => new Date().toISOString().slice(0, 10);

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

export function ScheduleBuilderChat({
  open,
  onOpenChange,
  preselectedEstimateId,
  preselectedDealId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  preselectedEstimateId?: string | null;
  preselectedDealId?: string | null;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [step, setStep] = useState<Step>("link");
  const [qIndex, setQIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [dealId, setDealId] = useState<string | null>(preselectedDealId ?? null);
  const [estimateId, setEstimateId] = useState<string | null>(preselectedEstimateId ?? null);
  const [address, setAddress] = useState<string | null>(null);
  const [planFiles, setPlanFiles] = useState<PlanFile[]>([]);
  const [existingDocIds, setExistingDocIds] = useState<string[]>([]);
  const [startDate, setStartDate] = useState(todayIso());
  const [freeText, setFreeText] = useState("");
  const [newScheduleId, setNewScheduleId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const say = (text: string) =>
    setBubbles((b) => [...b, { id: crypto.randomUUID(), role: "foreman", text }]);
  const echo = (text: string) =>
    setBubbles((b) => [...b, { id: crypto.randomUUID(), role: "user", text }]);

  // Query details if preselectedEstimateId is provided
  const { data: preselectedEst } = useQuery({
    queryKey: ["sched-builder-preselected-est", preselectedEstimateId],
    enabled: open && !!preselectedEstimateId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("estimates")
        .select("id, name, deal_id, project_id, params")
        .eq("id", preselectedEstimateId!)
        .single();
      if (error) throw error;
      return data;
    },
  });

  const effectiveDealId = preselectedDealId || preselectedEst?.deal_id || dealId;

  // Query existing plans / documents for the deal
  const { data: existingDealDocs = [] } = useQuery({
    queryKey: ["sched-builder-existing-docs", effectiveDealId],
    enabled: open && !!effectiveDealId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deal_documents")
        .select("id, name, mime_type, storage_path, size_bytes, created_at, kind")
        .eq("deal_id", effectiveDealId!)
        .eq("kind", "file")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  // Reset + greet whenever the builder opens
  useEffect(() => {
    if (!open) return;
    setQIndex(0);
    setFreeText("");
    setStartDate(todayIso());
    setNewScheduleId(null);
    setPlanFiles([]);
    setExistingDocIds([]);

    if (preselectedEstimateId && preselectedEst) {
      setEstimateId(preselectedEstimateId);
      const estDealId = preselectedDealId || preselectedEst.deal_id;
      setDealId(estDealId ?? null);

      const params = (preselectedEst.params ?? {}) as Record<string, unknown>;
      const initialAnswers: Record<string, string> = {
        "Property type": "Single-family home",
      };
      if (params.total_sf || params.totalSf) {
        initialAnswers["Total square footage"] = `${String(params.total_sf || params.totalSf)} sf`;
      }
      if (params.stories) {
        initialAnswers["Stories"] = Number(params.stories) > 1 ? "Two story" : "One story";
      }
      if (params.foundation) {
        initialAnswers["Foundation"] = String(params.foundation);
      }
      if (params.roof_type || params.roof) {
        initialAnswers["Roof"] = String(params.roof_type || params.roof);
      }
      if (params.finish_level) {
        initialAnswers["Finish level"] = String(params.finish_level);
      }
      setAnswers(initialAnswers);

      // Check if existing plans/drawings are attached to this deal
      const planCandidateDocs = existingDealDocs.filter((d) => {
        const name = (d.name || "").toLowerCase();
        const mime = (d.mime_type || "").toLowerCase();
        return (
          mime.includes("pdf") ||
          mime.startsWith("image/") ||
          name.endsWith(".pdf") ||
          name.includes("plan") ||
          name.includes("drawing") ||
          name.includes("blueprint") ||
          name.includes("arch")
        );
      });

      if (planCandidateDocs.length > 0) {
        setStep("existing-plans");
        setBubbles([
          {
            id: crypto.randomUUID(),
            role: "foreman",
            text: `Let's build your schedule for "${preselectedEst.name}". I've pulled the specs from your estimate.\n\nI found ${planCandidateDocs.length} uploaded plan document(s) for this project:\n${planCandidateDocs.slice(0, 3).map((d) => `• ${d.name}`).join("\n")}\n\nWould you like to use these existing plans, pick other documents, or build from the estimate scope?`,
          },
        ]);
      } else {
        setStep("plans");
        setBubbles([
          {
            id: crypto.randomUUID(),
            role: "foreman",
            text: `Let's build your schedule for "${preselectedEst.name}". I've pulled the specifications from your estimate. Do you have architectural plans to upload, or should we build directly from the estimate scope?`,
          },
        ]);
      }
    } else {
      setBubbles([
        {
          id: crypto.randomUUID(),
          role: "foreman",
          text: "Let's build your schedule. First — is this tied to a deal or an estimate you already have in BuildOS?",
        },
      ]);
      setStep("link");
      setAnswers({});
      setDealId(null);
      setEstimateId(null);
      setAddress(null);
    }
  }, [open, preselectedEstimateId, preselectedEst, existingDealDocs.length]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [bubbles, step]);

  const { data: deals = [] } = useQuery({
    queryKey: ["sched-builder-deals"],
    enabled: open,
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

  const { data: estimates = [] } = useQuery({
    queryKey: ["sched-builder-estimates"],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("estimates")
        .select("id, name, created_at")
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      return data ?? [];
    },
  });

  const visibleQuestions = useMemo(
    () => PROJECT_QUESTIONS.filter((q) => !q.skipIf?.(answers) && !answers[q.key]),
    [answers],
  );
  const currentQuestion = visibleQuestions[qIndex];

  const askPlans = () => {
    setStep("plans");
    say("Got it. Do you have the plans for this build?");
  };

  const askQuestions = (fresh: Record<string, string>) => {
    const remaining = PROJECT_QUESTIONS.filter((q) => !q.skipIf?.(fresh) && !fresh[q.key]);
    if (remaining.length === 0) {
      setStep("start-date");
      say("All property specifications are ready from the estimate scope! When does construction start?");
      return;
    }
    setStep("questions");
    setQIndex(0);
    say(`Let me confirm a couple quick details to fine-tune the timeline. ${remaining[0].prompt}`);
  };

  const answerQuestion = (value: string) => {
    if (!currentQuestion) return;
    echo(value);
    const next = { ...answers, [currentQuestion.key]: value };
    setAnswers(next);
    setFreeText("");
    const remaining = PROJECT_QUESTIONS.filter((q) => !q.skipIf?.(next) && !next[q.key]);
    if (remaining.length === 0) {
      setStep("start-date");
      say("That's everything I need. When does construction start?");
      return;
    }
    setQIndex(0);
    say(remaining[0].prompt);
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const accepted: PlanFile[] = [];
    for (const f of Array.from(files).slice(0, 3)) {
      if (f.size > 100 * 1024 * 1024) {
        toast.error(`${f.name} is too large — keep each plan file under 100 MB.`);
        continue;
      }
      const isPdf = f.type === "application/pdf";
      const isImg = f.type.startsWith("image/");
      if (!isPdf && !isImg) {
        toast.error(`${f.name} isn't a PDF or image.`);
        continue;
      }
      try {
        accepted.push({
          name: f.name,
          mediaType: f.type,
          dataBase64: await fileToBase64(f),
          size: f.size,
        });
      } catch {
        toast.error(`Couldn't read ${f.name}.`);
      }
    }
    if (accepted.length) setPlanFiles((p) => [...p, ...accepted].slice(0, 3));
  };

  const build = async () => {
    setStep("working");
    const usingPlans = planFiles.length > 0 || existingDocIds.length > 0;
    say(
      usingPlans
        ? "Reading project plans and building your schedule from raw land to CO — this takes about a minute."
        : "Building your schedule from raw land to CO — this takes about a minute.",
    );
    try {
      const res = await generateScheduleFromBrief({
        data: {
          startDate,
          dealId,
          estimateId,
          address,
          answers,
          planFiles: planFiles.map(({ name, mediaType, dataBase64 }) => ({
            name,
            mediaType,
            dataBase64,
          })),
          existingDocumentIds: existingDocIds,
          title: address ? `${address} — Construction Schedule` : undefined,
        },
      });
      setNewScheduleId(res.scheduleId);
      setStep("done");
      qc.invalidateQueries({ queryKey: ["schedule_by_estimate"] });
      qc.invalidateQueries({ queryKey: ["schedules-index"] });
      qc.invalidateQueries({ queryKey: ["attached-schedules"] });
      toast.success("Schedule generated successfully!");
      say(
        `${res.propertySummary ? res.propertySummary + "\n\n" : ""}Done — ${res.taskCount} tasks scheduled from raw land to Certificate of Occupancy (CO), with material orders, draw requests, and milestone inspections in place.`,
      );
    } catch (e) {
      setStep("start-date");
      const msg = e instanceof Error ? e.message : "Something went wrong.";
      say(`${msg} Want to try again?`);
      toast.error(msg);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl md:max-w-2xl w-full p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-5 py-4 border-b border-border/60 bg-muted/30">
          <DialogTitle className="flex items-center gap-2 text-base">
            <span className="size-7 rounded-lg bg-primary/15 text-primary grid place-items-center">
              <Hammer className="size-4" />
            </span>
            New Schedule — with Foreman
          </DialogTitle>
        </DialogHeader>

        <div ref={scrollRef} className="px-5 py-4 space-y-3 max-h-[46vh] overflow-y-auto overflow-x-hidden min-w-0">
          {bubbles.map((b) => (
            <div key={b.id} className={b.role === "user" ? "flex justify-end min-w-0" : "flex min-w-0"}>
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-line break-words ${
                  b.role === "user"
                    ? "bg-primary text-primary-foreground rounded-br-md"
                    : "bg-muted text-foreground rounded-bl-md"
                }`}
              >
                {b.text}
              </div>
            </div>
          ))}
          {step === "working" && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> Working…
            </div>
          )}
        </div>

        {/* -------- answer rail -------- */}
        <div className="border-t border-border/60 bg-muted/20 px-5 py-4 space-y-3 min-w-0 overflow-hidden">
          {step === "link" && (
            <div className="flex flex-wrap gap-2">
              <Chip
                onClick={() => {
                  echo("It's tied to a deal");
                  setStep("pick-deal");
                  say("Which deal is it? Pick the address.");
                }}
              >
                Tied to a deal
              </Chip>
              <Chip
                onClick={() => {
                  echo("It's tied to an estimate");
                  setStep("pick-estimate");
                  say("Which estimate should I build it from?");
                }}
              >
                Tied to an estimate
              </Chip>
              <Chip
                onClick={() => {
                  echo("Neither — start fresh");
                  askPlans();
                }}
              >
                Neither
              </Chip>
            </div>
          )}

          {step === "pick-deal" && (
            <PickList
              empty="No deals yet."
              items={deals.map((d) => ({
                id: d.id,
                label: [d.address, d.city, d.state].filter(Boolean).join(", "),
                sub: "Deal",
              }))}
              onPick={(item) => {
                setDealId(item.id);
                setAddress(item.label);
                echo(item.label);
                askPlans();
              }}
            />
          )}

          {step === "pick-estimate" && (
            <PickList
              empty="No estimates yet."
              items={estimates.map((e) => ({
                id: e.id,
                label: e.name,
                sub: new Date(e.created_at).toLocaleDateString(),
              }))}
              onPick={(item) => {
                setEstimateId(item.id);
                echo(item.label);
                askPlans();
              }}
            />
          )}

          {step === "existing-plans" && (
            <div className="flex flex-wrap gap-2">
              <PrimaryBtn
                onClick={() => {
                  const planCandidateDocs = existingDealDocs.filter((d) => {
                    const name = (d.name || "").toLowerCase();
                    const mime = (d.mime_type || "").toLowerCase();
                    return (
                      mime.includes("pdf") ||
                      mime.startsWith("image/") ||
                      name.endsWith(".pdf") ||
                      name.includes("plan") ||
                      name.includes("drawing") ||
                      name.includes("blueprint") ||
                      name.includes("arch")
                    );
                  });
                  const docIds = planCandidateDocs.map((d) => d.id);
                  setExistingDocIds(docIds);
                  echo(`Use existing plans (${planCandidateDocs.map((d) => d.name).join(", ")})`);
                  say("Excellent. I will pull data from your existing plans and estimate. Let's confirm the timeline.");
                  askQuestions(answers);
                }}
              >
                Use existing plans
              </PrimaryBtn>
              <Chip
                onClick={() => {
                  echo("Pick from project documents");
                  setStep("pick-existing-doc");
                  say("Select which project document you want me to analyze.");
                }}
              >
                Pick from documents
              </Chip>
              <Chip
                onClick={() => {
                  echo("Upload new plan");
                  setStep("upload");
                  say("Upload the plan set (PDF or images) and I'll read it.");
                }}
              >
                Upload new plan
              </Chip>
              <Chip
                onClick={() => {
                  echo("Build from estimate scope only");
                  say("No problem — I'll use the full estimate scope and line items.");
                  askQuestions(answers);
                }}
              >
                Estimate scope only
              </Chip>
            </div>
          )}

          {step === "pick-existing-doc" && (
            <div className="space-y-3">
              <PickList
                empty="No documents found on this project."
                items={existingDealDocs.map((d) => ({
                  id: d.id,
                  label: d.name,
                  sub: `${(d.mime_type || "file").replace("application/", "")} · ${new Date(d.created_at).toLocaleDateString()}`,
                }))}
                onPick={(item) => {
                  setExistingDocIds([item.id]);
                  echo(`Selected ${item.label}`);
                  say(`Got it! I will extract project details from "${item.label}".`);
                  askQuestions(answers);
                }}
              />
              <Chip
                onClick={() => {
                  echo("Back to options");
                  setStep("existing-plans");
                }}
              >
                ← Back
              </Chip>
            </div>
          )}

          {step === "plans" && (
            <div className="flex flex-wrap gap-2">
              <Chip
                onClick={() => {
                  echo("Yes, I have plans");
                  setStep("upload");
                  say("Upload the plan set (PDF or images) and I'll read it.");
                }}
              >
                Yes — I have plans
              </Chip>
              <Chip
                onClick={() => {
                  echo("No plans — build from estimate scope");
                  askQuestions(answers);
                }}
              >
                Build from estimate scope
              </Chip>
            </div>
          )}

          {step === "upload" && (
            <div className="space-y-3">
              <input
                ref={fileRef}
                type="file"
                accept="application/pdf,image/*"
                multiple
                className="hidden"
                onChange={(e) => void handleFiles(e.target.files)}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 rounded-xl border border-dashed border-border py-5 px-3 text-xs sm:text-sm text-muted-foreground hover:border-primary/50 hover:text-foreground hover:bg-muted/30 transition cursor-pointer min-w-0 text-center"
              >
                <Paperclip className="size-4 shrink-0" />
                <span className="truncate">Choose plan files (PDF or images, up to 100 MB each)</span>
              </button>
              {planFiles.map((f) => (
                <div
                  key={f.name}
                  className="flex items-center gap-2.5 rounded-lg border border-border bg-background px-3 py-2 text-xs min-w-0 shadow-2xs"
                >
                  <FileText className="size-4 text-primary shrink-0" />
                  <span className="truncate flex-1 min-w-0 font-medium text-foreground" title={f.name}>
                    {f.name}
                  </span>
                  <span className="tabular-nums text-muted-foreground shrink-0 text-[11px] font-mono">
                    {(f.size / 1024 / 1024).toFixed(1)} MB
                  </span>
                  <button
                    type="button"
                    onClick={() => setPlanFiles((p) => p.filter((x) => x.name !== f.name))}
                    className="text-muted-foreground hover:text-destructive shrink-0 p-1 rounded hover:bg-muted transition cursor-pointer"
                    aria-label="Remove file"
                    title="Remove file"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              ))}
              <div className="flex gap-2">
                <PrimaryBtn
                  disabled={planFiles.length === 0}
                  onClick={() => {
                    echo(`Uploaded ${planFiles.length} file${planFiles.length === 1 ? "" : "s"}`);
                    setStep("start-date");
                    say("Perfect. When does construction start?");
                  }}
                >
                  Use these plans
                </PrimaryBtn>
                <Chip
                  onClick={() => {
                    echo("I'll answer questions instead");
                    askQuestions(answers);
                  }}
                >
                  Answer questions instead
                </Chip>
              </div>
            </div>
          )}

          {step === "questions" && currentQuestion && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                {(currentQuestion.options ?? []).map((o) => (
                  <Chip key={o} onClick={() => answerQuestion(o)}>
                    {o}
                  </Chip>
                ))}
              </div>
              {currentQuestion.freeText && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!freeText.trim()) return;
                    answerQuestion(freeText.trim());
                  }}
                  className="flex gap-2"
                >
                  <input
                    value={freeText}
                    onChange={(e) => setFreeText(e.target.value)}
                    placeholder={currentQuestion.placeholder ?? "Type your answer"}
                    className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:border-primary"
                  />
                  <PrimaryBtn disabled={!freeText.trim()}>Send</PrimaryBtn>
                </form>
              )}
              <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                Question {qIndex + 1} of {visibleQuestions.length}
              </div>
            </div>
          )}

          {step === "start-date" && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2">
                <CalendarDays className="size-3.5 text-muted-foreground" />
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="bg-transparent text-sm focus:outline-none tabular-nums"
                />
              </div>
              <PrimaryBtn
                onClick={() => {
                  echo(`Starting ${new Date(startDate + "T00:00:00").toLocaleDateString()}`);
                  void build();
                }}
              >
                Build my schedule
              </PrimaryBtn>
            </div>
          )}

          {step === "done" && newScheduleId && (
            <div className="flex flex-wrap gap-2">
              <PrimaryBtn
                onClick={() => {
                  onOpenChange(false);
                  navigate({
                    to: "/schedules/$scheduleId",
                    params: { scheduleId: newScheduleId },
                  });
                }}
              >
                <CheckCircle2 className="size-3.5" /> Open the schedule
              </PrimaryBtn>
              <Chip onClick={() => onOpenChange(false)}>Close</Chip>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Chip({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-full border border-border bg-background px-3.5 py-2 text-xs font-medium hover:border-primary hover:text-primary transition"
    >
      {children}
    </button>
  );
}

function PrimaryBtn({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type={onClick ? "button" : "submit"}
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-display font-bold uppercase tracking-wider text-primary-foreground hover:bg-primary/90 disabled:opacity-40 transition"
    >
      {children}
    </button>
  );
}

function PickList({
  items,
  onPick,
  empty,
}: {
  items: { id: string; label: string; sub?: string }[];
  onPick: (item: { id: string; label: string }) => void;
  empty: string;
}) {
  if (items.length === 0) {
    return <div className="text-xs text-muted-foreground px-1 py-3">{empty}</div>;
  }
  return (
    <div className="max-h-[180px] overflow-y-auto divide-y divide-border border border-border rounded-xl bg-background">
      {items.map((i) => (
        <button
          key={i.id}
          onClick={() => onPick(i)}
          className="w-full text-left px-3.5 py-2.5 hover:bg-muted/50 transition"
        >
          <div className="text-sm truncate">{i.label}</div>
          {i.sub && (
            <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
              {i.sub}
            </div>
          )}
        </button>
      ))}
    </div>
  );
}
