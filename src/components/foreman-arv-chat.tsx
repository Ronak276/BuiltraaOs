import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { HardHat, Loader2, CheckCircle2, FolderOpen, Download, ChevronDown, ChevronUp, FileText, ExternalLink } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { runArvAndDeliver, FOREMAN_FOLDER_NAME } from "@/lib/arv-run";
import { buildArvReportPdf, type ArvResult } from "@/lib/arv-report";

/* ------------------------------------------------------------------ */
/* Build-detail question script                                        */
/* ------------------------------------------------------------------ */

type Question = {
  key: string;
  prompt: string;
  options?: string[];
  freeText?: boolean;
  placeholder?: string;
  optional?: boolean;
};

const QUESTIONS: Question[] = [
  {
    key: "product_type",
    prompt: "What are you planning to build here?",
    options: ["Single-family", "Townhome", "Duplex", "Multi-family", "ADU"],
  },
  {
    key: "finished_living_sf",
    prompt: "How much finished living square footage?",
    freeText: true,
    placeholder: "e.g. 2,340",
    options: ["1,500", "2,000", "2,500", "3,000"],
  },
  {
    key: "bedrooms",
    prompt: "How many bedrooms?",
    options: ["2", "3", "4", "5"],
    freeText: true,
    placeholder: "e.g. 4",
  },
  {
    key: "bathrooms",
    prompt: "And bathrooms?",
    options: ["2", "2.5", "3", "3.5", "4"],
    freeText: true,
    placeholder: "e.g. 2.5",
  },
  {
    key: "stories",
    prompt: "One story or two?",
    options: ["1", "2", "3"],
    optional: true,
  },
  {
    key: "has_pool",
    prompt: "Is there a pool in the program?",
    options: ["Yes", "No"],
  },
  {
    key: "finish_level",
    prompt: "What finish level are you building to?",
    options: ["Basic", "Standard", "Premium", "Luxury"],
  },
  {
    key: "gross_construction_sf",
    prompt: "Last one — gross construction SF, if you know it (garage, lanai, porches included).",
    freeText: true,
    placeholder: "e.g. 3,100",
    options: ["Skip"],
    optional: true,
  },
];

const PRODUCT_MAP: Record<string, string> = {
  "Single-family": "single_family",
  Townhome: "townhome",
  Duplex: "duplex",
  "Multi-family": "multi_family",
  ADU: "adu",
};

const FINISH_MAP: Record<string, string> = {
  Basic: "basic",
  Standard: "standard",
  Premium: "premium",
  Luxury: "luxury",
};

type Bubble = { id: string; role: "foreman" | "user"; text: string };
type Step = "confirm-existing" | "questions" | "working" | "done" | "error";

const toNum = (s: string): number | null => {
  const n = Number(String(s).replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
};

const money = (n: number | null | undefined) =>
  n == null || !Number.isFinite(Number(n))
    ? "—"
    : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(Number(n));

function programIsComplete(sp: unknown): boolean {
  const p = (sp ?? {}) as Record<string, { value?: unknown } | undefined>;
  const v = (k: string) => {
    const raw = p[k];
    return raw && typeof raw === "object" ? raw.value : raw;
  };
  return v("product_type") != null && v("finished_living_sf") != null;
}

function summarizeProgram(sp: unknown): string {
  const p = (sp ?? {}) as Record<string, { value?: unknown } | undefined>;
  const v = (k: string) => {
    const raw = p[k];
    const val = raw && typeof raw === "object" ? raw.value : raw;
    return val == null || val === "" ? null : val;
  };
  return [
    v("product_type") ? String(v("product_type")).replace(/_/g, " ") : null,
    v("finished_living_sf") ? `${Number(v("finished_living_sf")).toLocaleString()} SF` : null,
    v("bedrooms") != null ? `${v("bedrooms")} bd` : null,
    v("bathrooms") != null ? `${v("bathrooms")} ba` : null,
    v("finish_level") ? `${String(v("finish_level"))} finish` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/* ------------------------------------------------------------------ */

export function ForemanArvChat({
  open,
  onOpenChange,
  dealId,
  deal,
  onOpenDocuments,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  dealId: string;
  deal: Record<string, unknown>;
  onOpenDocuments?: () => void;
}) {
  const qc = useQueryClient();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [step, setStep] = useState<Step>("questions");
  const [qIndex, setQIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [freeText, setFreeText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<ArvResult | null>(null);
  const [showCompsDetails, setShowCompsDetails] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const existing = deal.subject_program;
  const hasProgram = useMemo(() => programIsComplete(existing), [existing]);

  const say = (text: string) =>
    setBubbles((b) => [...b, { id: crypto.randomUUID(), role: "foreman", text }]);
  const echo = (text: string) =>
    setBubbles((b) => [...b, { id: crypto.randomUUID(), role: "user", text }]);

  // Boot the conversation each time the dialog opens.
  useEffect(() => {
    if (!open) return;
    setBubbles([]);
    setAnswers({});
    setQIndex(0);
    setFreeText("");
    setFileName(null);
    setLastResult(null);
    setShowCompsDetails(false);
    if (hasProgram) {
      setStep("confirm-existing");
      setBubbles([
        {
          id: crypto.randomUUID(),
          role: "foreman",
          text: `I've got build details on file for this one: ${summarizeProgram(existing)}.\n\nWant me to run the value off that, or change it first?`,
        },
      ]);
    } else {
      setStep("questions");
      setBubbles([
        {
          id: crypto.randomUUID(),
          role: "foreman",
          text: "Before I can value this property, I need to know what you're building on it. Eight quick questions.",
        },
        { id: crypto.randomUUID(), role: "foreman", text: QUESTIONS[0].prompt },
      ]);
    }
  }, [open, hasProgram, existing]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [bubbles, step, lastResult, showCompsDetails]);

  const currentQuestion = QUESTIONS[qIndex];

  const answerQuestion = (value: string) => {
    const q = QUESTIONS[qIndex];
    echo(value);
    setFreeText("");
    const next = { ...answers, [q.key]: value === "Skip" ? "" : value };
    setAnswers(next);
    const ni = qIndex + 1;
    if (ni < QUESTIONS.length) {
      setQIndex(ni);
      say(QUESTIONS[ni].prompt);
    } else {
      void saveAndRun(next);
    }
  };

  const buildProgram = (a: Record<string, string>) => {
    const uf = <T,>(value: T | null) => ({ value, source: "user_provided" as const });
    return {
      product_type: uf(PRODUCT_MAP[a.product_type ?? ""] ?? null),
      finished_living_sf: uf(toNum(a.finished_living_sf ?? "")),
      gross_construction_sf: uf(toNum(a.gross_construction_sf ?? "")),
      bedrooms: uf(toNum(a.bedrooms ?? "")),
      bathrooms: uf(toNum(a.bathrooms ?? "")),
      stories: uf(toNum(a.stories ?? "")),
      has_pool: uf(a.has_pool === "Yes"),
      finish_level: uf(FINISH_MAP[a.finish_level ?? ""] ?? null),
      lot_size_sf: uf<number>(null),
      other_amenities: uf<string>(null),
    };
  };

  const run = async () => {
    setStep("working");
    say("On it. I'm pulling recent closed sales near this address and matching them to your program — this takes a minute or two.");
    try {
      const { result, fileName: fn, deliveryError } = await runArvAndDeliver(dealId);
      setFileName(fn);
      setLastResult(result);
      setStep("done");
      say(
        `Here's where I landed: **${money(result.arv_estimate)}**${
          result.price_per_sf ? ` — about ${money(result.price_per_sf)} per finished square foot` : ""
        }.\n\n${result.basis}`.replace(/\*\*/g, ""),
      );
      if (fn) {
        say(
          `I wrote it all up — the comps I used, how I adjusted them, and the sources — and filed it in your Documents under "${FOREMAN_FOLDER_NAME}" as "${fn}". The ARV on the deal card is updated, and you can download the report below anytime.`,
        );
      } else {
        say(
          `The ARV on the deal card is updated. I couldn't file the written report to cloud storage${
            deliveryError ? ` (${deliveryError})` : ""
          } — but the valuation and comps are generated and you can still download the PDF report below.`,
        );
      }
      qc.invalidateQueries({ queryKey: ["deal", dealId] });
      qc.invalidateQueries({ queryKey: ["deal-documents", dealId] });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Something went sideways on that run.";
      setStep("error");
      say(`${msg}\n\nWant me to take another swing at it?`);
      toast.error(msg);
    }
  };

  const handleDownloadPdf = async () => {
    if (!lastResult) return;
    setDownloading(true);
    try {
      const address = [deal?.address, deal?.city, deal?.state].filter(Boolean).join(", ");
      const blob = await buildArvReportPdf({
        address: address || "Subject Property",
        program: (deal?.subject_program ?? {}) as Record<string, unknown>,
        result: lastResult,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName || `ARV-Report-${String(deal?.address || "deal").replace(/[^a-zA-Z0-9]/g, "-")}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success("ARV report downloaded");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to download PDF report");
    } finally {
      setDownloading(false);
    }
  };

  const saveAndRun = async (a: Record<string, string>) => {
    setStep("working");
    try {
      const { error } = await supabase
        .from("deals")
        .update({ subject_program: buildProgram(a), arv_status: "ready" } as never)
        .eq("id", dealId);
      if (error) throw error;
      qc.invalidateQueries({ queryKey: ["deal", dealId] });
      await run();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not save those build details.";
      setStep("error");
      say(`${msg}\n\nWant to try again?`);
      toast.error(msg);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-5 py-4 border-b border-border/60 bg-muted/30">
          <DialogTitle className="flex items-center gap-2 text-base">
            <span className="size-7 rounded-lg bg-primary/15 text-primary grid place-items-center">
              <HardHat className="size-4" />
            </span>
            Property value — with Foreman
          </DialogTitle>
        </DialogHeader>

        <div ref={scrollRef} className="px-5 py-4 space-y-3.5 max-h-[52vh] overflow-y-auto">
          {bubbles.map((b) => (
            <div key={b.id} className={b.role === "user" ? "flex justify-end" : "flex"}>
              <div
                className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-line leading-relaxed ${
                  b.role === "user"
                    ? "bg-primary text-primary-foreground rounded-br-md"
                    : "bg-muted text-foreground rounded-bl-md"
                }`}
              >
                {b.text}
              </div>
            </div>
          ))}

          {/* Comps Transparency Card rendered when analysis is complete */}
          {step === "done" && lastResult && (
            <div className="rounded-2xl border border-border bg-card p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between border-b border-border/60 pb-2.5">
                <div className="flex items-center gap-2">
                  <FileText className="size-4 text-primary" />
                  <span className="text-xs font-display font-bold uppercase tracking-wider text-foreground">
                    Valuation Transparency
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-primary/10 text-primary capitalize">
                    {lastResult.confidence} confidence
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 bg-muted/30 p-2.5 rounded-xl text-xs">
                <div>
                  <span className="text-muted-foreground block text-[10px] uppercase font-mono">ARV Estimate</span>
                  <span className="font-bold text-sm text-foreground">{money(lastResult.arv_estimate)}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px] uppercase font-mono">Price / SF</span>
                  <span className="font-semibold text-foreground">{lastResult.price_per_sf ? `${money(lastResult.price_per_sf)} / SF` : "—"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px] uppercase font-mono">Range</span>
                  <span className="font-semibold text-foreground">
                    {lastResult.arv_low && lastResult.arv_high
                      ? `${money(lastResult.arv_low)} - ${money(lastResult.arv_high)}`
                      : "—"}
                  </span>
                </div>
              </div>

              {lastResult.comps && lastResult.comps.length > 0 && (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowCompsDetails((prev) => !prev)}
                    className="w-full flex items-center justify-between text-xs font-semibold text-primary hover:underline pt-1"
                  >
                    <span>{lastResult.comps.length} Comparable Sales Analyzed</span>
                    <span className="flex items-center gap-1 text-[11px] font-normal text-muted-foreground">
                      {showCompsDetails ? "Hide Comps" : "View Comps"}
                      {showCompsDetails ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                    </span>
                  </button>

                  {showCompsDetails && (
                    <div className="space-y-2 pt-1">
                      {lastResult.comps.map((c, idx) => (
                        <div key={idx} className="p-2.5 rounded-xl border border-border/70 bg-background text-xs space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-foreground">{c.address}</span>
                            <span className="font-bold text-primary shrink-0">{money(c.sale_price)}</span>
                          </div>
                          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                            {c.living_sf && <span>{c.living_sf.toLocaleString()} SF</span>}
                            {c.price_per_sf && <span>${Math.round(c.price_per_sf)}/SF</span>}
                            {c.beds && c.baths && <span>{c.beds}bd / {c.baths}ba</span>}
                            {c.distance_note && <span>{c.distance_note}</span>}
                            {c.sale_date && <span>Sold: {c.sale_date}</span>}
                          </div>
                          {c.adjustment_note && (
                            <p className="text-[11px] text-muted-foreground/90 italic pt-0.5 border-t border-border/40">
                              {c.adjustment_note}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {step === "working" && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground p-2">
              <Loader2 className="size-3.5 animate-spin text-primary" /> Researching comparable sales & generating report…
            </div>
          )}
        </div>

        <div className="border-t border-border/60 bg-muted/20 px-5 py-4 space-y-3">
          {step === "confirm-existing" && (
            <div className="flex flex-wrap gap-2">
              <PrimaryBtn
                onClick={() => {
                  echo("Run it off these details");
                  void run();
                }}
              >
                Run the value
              </PrimaryBtn>
              <Chip
                onClick={() => {
                  echo("Let me update the details");
                  setStep("questions");
                  setQIndex(0);
                  say(QUESTIONS[0].prompt);
                }}
              >
                Change the build details
              </Chip>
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
                {currentQuestion.optional && !(currentQuestion.options ?? []).includes("Skip") && (
                  <Chip onClick={() => answerQuestion("Skip")}>Skip</Chip>
                )}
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
                Question {qIndex + 1} of {QUESTIONS.length}
              </div>
            </div>
          )}

          {step === "error" && (
            <div className="flex flex-wrap gap-2">
              <PrimaryBtn
                onClick={() => {
                  echo("Try again");
                  void run();
                }}
              >
                Run it again
              </PrimaryBtn>
              <Chip onClick={() => onOpenChange(false)}>Close</Chip>
            </div>
          )}

          {step === "done" && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                {lastResult && (
                  <PrimaryBtn onClick={handleDownloadPdf} disabled={downloading}>
                    {downloading ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
                    Download Report (PDF)
                  </PrimaryBtn>
                )}
                {onOpenDocuments && (
                  <Chip
                    onClick={() => {
                      onOpenChange(false);
                      onOpenDocuments();
                    }}
                  >
                    <span className="inline-flex items-center gap-1.5 font-semibold text-primary">
                      <FolderOpen className="size-3.5" /> View in Documents
                    </span>
                  </Chip>
                )}
              </div>
              <Chip onClick={() => onOpenChange(false)}>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5" /> Done
                </span>
              </Chip>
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
      className="rounded-full border border-border bg-background px-3.5 py-2 text-xs font-medium hover:border-primary hover:text-primary transition shadow-sm"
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
      className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-display font-bold uppercase tracking-wider text-primary-foreground hover:bg-primary/90 disabled:opacity-40 transition shadow-sm"
    >
      {children}
    </button>
  );
}

