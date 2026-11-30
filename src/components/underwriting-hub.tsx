import { Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { BrandLogo } from "@/components/brand-logo";
import {
  generateDevelopmentMemo,
  generatePitchDeckOutline,
} from "@/lib/underwriting.functions";
import {
  FileText,
  FileSignature,
  Presentation,
  Lock,
  CheckCircle2,
  CircleSlash,
  CircleDashed,
  Loader2,
  Download,
  Sparkles,
  ExternalLink,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import { useNavigate } from "@tanstack/react-router";
import { ConstructionEstimateDialog, type ConstructionPrefill } from "@/components/construction-estimate-dialog";
import { exportMemoPdf, exportDeckPdf } from "@/lib/memo-export";

type Decision = string | null | undefined;

type DealMini = {
  id: string;
  decision: Decision;
  proforma_confirmed: boolean;
  dev_memo: unknown;
  pitch_deck: unknown;
  address: string | null;
  city: string | null;
  state: string | null;
  max_buildable_sf?: number | null;
  subject_program?: unknown;
  feasibility_data?: unknown;
};

type SourceUse = { label: string; amount: number; note?: string };
type Memo = {
  headline: string;
  deal_summary: string;
  strategy: string;
  sources_and_uses: { sources: SourceUse[]; uses: SourceUse[] };
  returns: { metrics: { label: string; value: string }[]; narrative: string };
  risks: { title: string; description: string; mitigation: string; severity?: "low" | "medium" | "high" }[];
  recommendation: { call: "GO" | "NO-GO" | "HOLD"; rationale: string };
  generated_at?: string;
};

type Deck = {
  slides: { title: string; bullets: string[] }[];
  generated_at?: string;
};

const money = (n: number | null | undefined) =>
  n == null || Number.isNaN(Number(n)) ? "—" : `$${Math.round(Number(n)).toLocaleString()}`;

export function UnderwritingHub({ deal }: { deal: DealMini }) {
  const qc = useQueryClient();

  // Linked estimate (one per deal — most recent if multiple)
  const { data: estimate } = useQuery({
    queryKey: ["deal-estimate", deal.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("estimates")
        .select("id, name, status, estimate_type, created_at")
        .eq("deal_id", deal.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data as { id: string; name: string; status: string | null; estimate_type: string | null } | null;
    },
  });

  const setDecision = async (next: "Go" | "Pass" | null) => {
    const { error } = await supabase.from("deals").update({ decision: next }).eq("id", deal.id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["deal", deal.id] });
    qc.invalidateQueries({ queryKey: ["deals"] });
    toast.success(next ? `Marked ${next === "Go" ? "GO" : "NO-GO"}` : "Decision cleared");
  };

  const toggleConfirmed = async () => {
    const { error } = await supabase
      .from("deals")
      .update({ proforma_confirmed: !deal.proforma_confirmed })
      .eq("id", deal.id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["deal", deal.id] });
    toast.success(!deal.proforma_confirmed ? "Pro-forma marked confirmed" : "Pro-forma unconfirmed");
  };

  // Memo generation
  const genMemoFn = useServerFn(generateDevelopmentMemo);
  const memoMut = useMutation({
    mutationFn: () => genMemoFn({ data: { dealId: deal.id } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["deal", deal.id] });
      toast.success("Development Memo generated");
      setMemoOpen(true);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Deck generation
  const genDeckFn = useServerFn(generatePitchDeckOutline);
  const deckMut = useMutation({
    mutationFn: () => genDeckFn({ data: { dealId: deal.id } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["deal", deal.id] });
      toast.success("Pitch deck outline generated");
      setDeckOpen(true);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [estimateOpen, setEstimateOpen] = useState(false);
  const navigate = useNavigate();

  const { prefill, prefilledKeys } = buildEstimatePrefill(deal);

  const [memoOpen, setMemoOpen] = useState(false);
  const [deckOpen, setDeckOpen] = useState(false);

  const memo = deal.dev_memo as Memo | null;
  const deck = deal.pitch_deck as Deck | null;
  const deckLocked = !deal.proforma_confirmed;

  const decision = deal.decision ?? null;

  return (
    <div className="rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/[0.03] via-transparent to-accent-amber/[0.04] p-5 space-y-5">
      <div className="flex items-center gap-2">
        <Sparkles className="size-4 text-primary" />
        <div className="font-display font-bold text-sm tracking-wide uppercase text-primary">Decision Hub</div>
      </div>

      {/* 1. Pro-forma row */}
      <div className="rounded-xl border border-border bg-card/60 p-4">
        <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
          Developer Estimate (Pro-Forma)
        </div>
        <div className="flex flex-wrap items-center gap-3 justify-between">
          <div className="min-w-0 flex-1">
            {estimate ? (
              <div className="space-y-1">
                <div className="font-medium text-sm truncate">{estimate.name}</div>
                <div className="text-[11px] font-mono text-muted-foreground capitalize">
                  {estimate.estimate_type ?? "general"} · {estimate.status ?? "draft"}
                </div>
              </div>
            ) : (
              <div className="text-sm text-muted-foreground">
                No developer estimate linked to this deal yet.
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {estimate ? (
              <>
                <Link
                  to="/estimates/$estimateId"
                  params={{ estimateId: estimate.id }}
                  className="inline-flex items-center gap-1.5 text-xs font-display font-bold uppercase tracking-wider px-3 py-1.5 rounded-md border border-primary/30 text-primary hover:bg-primary/5"
                >
                  <ExternalLink className="size-3.5" />
                  View Pro-forma
                </Link>
                <button
                  onClick={toggleConfirmed}
                  className={`inline-flex items-center gap-1.5 text-[11px] font-display font-bold uppercase tracking-wider px-3 py-1.5 rounded-md transition ${
                    deal.proforma_confirmed
                      ? "bg-emerald-500/15 text-emerald-700 border border-emerald-500/30 hover:bg-emerald-500/20"
                      : "bg-muted text-muted-foreground border border-border hover:bg-muted/70"
                  }`}
                >
                  {deal.proforma_confirmed ? <CheckCircle2 className="size-3.5" /> : <CircleDashed className="size-3.5" />}
                  {deal.proforma_confirmed ? "Confirmed" : "Mark confirmed"}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setEstimateOpen(true)}
                className="inline-flex items-center gap-1.5 text-xs font-display font-bold uppercase tracking-wider px-3 py-1.5 rounded-md bg-primary text-primary-foreground hover:opacity-90"
              >
                <Plus className="size-3.5" />
                Generate Developer Estimate
              </button>
            )}
          </div>
        </div>
      </div>

      <ConstructionEstimateDialog
        open={estimateOpen}
        onClose={() => setEstimateOpen(false)}
        dealId={deal.id}
        prefill={prefill}
        prefilledKeys={prefilledKeys}
        onCreated={(id) => {
          setEstimateOpen(false);
          qc.invalidateQueries({ queryKey: ["deal-estimate", deal.id] });
          qc.invalidateQueries({ queryKey: ["estimates"] });
          qc.invalidateQueries({ queryKey: ["deal-links", deal.id] });
          toast.success("Estimate generated");
          navigate({ to: "/estimates/$estimateId", params: { estimateId: id } });
        }}
      />

      {/* 2. GO / NO-GO */}
      <div className="rounded-xl border border-border bg-card/60 p-4">
        <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
          Underwriting Decision
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <DecisionDot decision={decision} />
          <div className="flex items-center gap-1.5">
            <DecisionBtn
              label="GO"
              active={decision === "Go"}
              activeClass="bg-emerald-600 text-white border-emerald-600"
              onClick={() => setDecision("Go")}
            />
            <DecisionBtn
              label="NO-GO"
              active={decision === "Pass"}
              activeClass="bg-red-600 text-white border-red-600"
              onClick={() => setDecision("Pass")}
            />
            {decision && (
              <button
                onClick={() => setDecision(null)}
                className="text-[10px] font-display font-bold uppercase tracking-wider px-2 py-1 text-muted-foreground hover:text-foreground"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 3. Memo + Deck actions */}
      <div className="grid sm:grid-cols-2 gap-3">
        <ActionCard
          icon={<FileSignature className="size-4" />}
          title="Development Memo"
          description="AI-drafted investment memo from the deal + pro-forma data."
          actionLabel={memo ? "Open Memo" : memoMut.isPending ? "Generating…" : "Generate Memo"}
          secondaryLabel={memo ? (memoMut.isPending ? "Regenerating…" : "Regenerate") : undefined}
          loading={memoMut.isPending}
          disabled={false}
          onPrimary={() => (memo ? setMemoOpen(true) : memoMut.mutate())}
          onSecondary={memo ? () => memoMut.mutate() : undefined}
          status={memo ? `Saved ${formatWhen(memo.generated_at)}` : "Not generated"}
        />
        <ActionCard
          icon={<Presentation className="size-4" />}
          title="Capital Partner Pitch Deck"
          description="Slide-by-slide deck outline (content, not designed slides)."
          actionLabel={deck ? "Open Deck" : deckMut.isPending ? "Generating…" : "Generate Outline"}
          secondaryLabel={deck && !deckLocked ? (deckMut.isPending ? "Regenerating…" : "Regenerate") : undefined}
          loading={deckMut.isPending}
          disabled={deckLocked && !deck}
          disabledHint={deckLocked ? "Mark the pro-forma confirmed to unlock." : undefined}
          onPrimary={() => (deck ? setDeckOpen(true) : deckMut.mutate())}
          onSecondary={deck && !deckLocked ? () => deckMut.mutate() : undefined}
          status={
            deck
              ? `Saved ${formatWhen(deck.generated_at)}`
              : deckLocked
              ? "Locked"
              : "Not generated"
          }
          lockedIcon={deckLocked}
        />
      </div>

      <MemoDialog open={memoOpen} onOpenChange={setMemoOpen} memo={memo} deal={deal} />
      <DeckDialog open={deckOpen} onOpenChange={setDeckOpen} deck={deck} deal={deal} />
    </div>
  );
}

/* ----- Sub-components ----- */

function DecisionDot({ decision }: { decision: Decision }) {
  if (decision === "Go") {
    return (
      <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-700">
        <span className="size-2.5 rounded-full bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,0.18)]" />
        <span className="text-xs font-display font-bold uppercase tracking-wider">GO</span>
      </span>
    );
  }
  if (decision === "Pass") {
    return (
      <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-red-500/10 border border-red-500/30 text-red-700">
        <span className="size-2.5 rounded-full bg-red-500 shadow-[0_0_0_3px_rgba(239,68,68,0.18)]" />
        <span className="text-xs font-display font-bold uppercase tracking-wider">NO-GO</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-muted border border-border text-muted-foreground">
      <span className="size-2.5 rounded-full bg-muted-foreground/40" />
      <span className="text-xs font-display font-bold uppercase tracking-wider">No decision yet</span>
    </span>
  );
}

function DecisionBtn({
  label,
  active,
  activeClass,
  onClick,
}: {
  label: string;
  active: boolean;
  activeClass: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`text-[11px] font-display font-bold uppercase tracking-wider px-3 py-1.5 rounded-md border transition ${
        active ? activeClass : "bg-card border-border text-foreground hover:border-primary/40"
      }`}
    >
      {label}
    </button>
  );
}

function ActionCard({
  icon,
  title,
  description,
  actionLabel,
  secondaryLabel,
  loading,
  disabled,
  disabledHint,
  onPrimary,
  onSecondary,
  status,
  lockedIcon,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel: string;
  secondaryLabel?: string;
  loading?: boolean;
  disabled?: boolean;
  disabledHint?: string;
  onPrimary: () => void;
  onSecondary?: () => void;
  status: string;
  lockedIcon?: boolean;
}) {
  return (
    <div className={`rounded-xl border p-4 flex flex-col gap-3 ${disabled ? "border-dashed border-border bg-muted/30" : "border-border bg-card"}`}>
      <div className="flex items-center gap-2">
        <span className={`inline-flex items-center justify-center size-7 rounded-md ${disabled ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary"}`}>
          {lockedIcon && disabled ? <Lock className="size-3.5" /> : icon}
        </span>
        <div className="font-display font-semibold text-sm">{title}</div>
      </div>
      <p className="text-xs text-muted-foreground leading-relaxed">{description}</p>
      <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">{status}</div>
      {disabled && disabledHint && (
        <div className="text-[11px] text-muted-foreground italic flex items-center gap-1">
          <Lock className="size-3" /> {disabledHint}
        </div>
      )}
      {loading && (
        <div
          className="rounded-lg border border-dashed border-border/70 bg-muted/20 p-3 space-y-2"
          aria-busy="true"
          aria-live="polite"
        >
          <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            <Loader2 className="size-3 animate-spin" /> Drafting document…
          </div>
          <Skeleton className="h-3 w-11/12" />
          <Skeleton className="h-3 w-4/5" />
          <Skeleton className="h-3 w-2/3" />
        </div>
      )}
      <div className="flex items-center gap-2 mt-auto">
        <button
          onClick={onPrimary}
          disabled={!!disabled || !!loading}
          className="inline-flex items-center gap-1.5 text-[11px] font-display font-bold uppercase tracking-wider px-3 py-1.5 rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading && <Loader2 className="size-3.5 animate-spin" />}
          {actionLabel}
        </button>
        {secondaryLabel && onSecondary && (
          <button
            onClick={onSecondary}
            disabled={!!loading}
            className="text-[11px] font-display font-bold uppercase tracking-wider px-3 py-1.5 rounded-md border border-border text-muted-foreground hover:text-foreground hover:border-primary/30 disabled:opacity-50"
          >
            {secondaryLabel}
          </button>
        )}
      </div>
    </div>
  );
}

function formatWhen(iso?: string) {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  } catch {
    return "";
  }
}

/* ----- Memo Dialog ----- */

function MemoDialog({
  open,
  onOpenChange,
  memo,
  deal,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  memo: Memo | null;
  deal: DealMini;
}) {
  const [exporting, setExporting] = useState(false);
  if (!memo) return null;

  const sumSources = memo.sources_and_uses.sources.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const sumUses = memo.sources_and_uses.uses.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const propertyLine = [deal.address, [deal.city, deal.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center justify-between gap-3">
            <DialogTitle className="flex items-center gap-2">
              <FileText className="size-4 text-primary" />
              Development Memo
            </DialogTitle>
            <Button
              variant="outline"
              size="sm"
              disabled={exporting}
              onClick={async () => {
                setExporting(true);
                try {
                  await exportMemoPdf(memo, propertyLine);
                  toast.success("Development Memo downloaded");
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "Could not create the PDF");
                } finally {
                  setExporting(false);
                }
              }}
              className="print:hidden"
            >
              {exporting ? <Loader2 className="size-3.5 mr-1.5 animate-spin" /> : <Download className="size-3.5 mr-1.5" />}
              Download PDF
            </Button>

          </div>
        </DialogHeader>

        <article className="memo-doc space-y-6 pt-2">
          <div className="flex items-center justify-between pb-3 border-b border-border">
            <BrandLogo height={24} />
            <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Development Memo
            </span>
          </div>
          <header className="space-y-1 pb-3 border-b border-border">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">{propertyLine}</div>
            <h1 className="font-display font-bold text-2xl leading-tight">{memo.headline}</h1>
            <RecommendationBadge call={memo.recommendation.call} />
          </header>

          <Section title="Deal Summary">
            <p className="text-sm leading-relaxed">{memo.deal_summary}</p>
          </Section>

          <Section title="Strategy">
            <p className="text-sm leading-relaxed">{memo.strategy}</p>
          </Section>

          <Section title="Sources & Uses">
            <div className="grid sm:grid-cols-2 gap-4">
              <SUTable label="Sources" rows={memo.sources_and_uses.sources} total={sumSources} />
              <SUTable label="Uses" rows={memo.sources_and_uses.uses} total={sumUses} />
            </div>
          </Section>

          <Section title="Returns">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
              {memo.returns.metrics.map((m, i) => (
                <div key={i} className="rounded-lg border border-border bg-card p-3">
                  <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">{m.label}</div>
                  <div className="font-display font-bold text-lg text-primary">{m.value}</div>
                </div>
              ))}
            </div>
            <p className="text-sm leading-relaxed">{memo.returns.narrative}</p>
          </Section>

          <Section title="Risks & Mitigants">
            <ul className="space-y-3">
              {memo.risks.map((r, i) => (
                <li key={i} className="rounded-lg border border-border bg-card p-3">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-display font-semibold text-sm">{r.title}</span>
                    {r.severity && (
                      <span
                        className={`text-[9px] font-display font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                          r.severity === "high"
                            ? "bg-red-500/10 text-red-700 border border-red-500/30"
                            : r.severity === "medium"
                            ? "bg-accent-amber/15 text-accent-amber-deep border border-accent-amber/30"
                            : "bg-emerald-500/10 text-emerald-700 border border-emerald-500/30"
                        }`}
                      >
                        {r.severity}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-foreground/80 leading-relaxed mb-1">{r.description}</p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    <span className="font-display font-bold uppercase tracking-wider text-[10px] mr-1">Mitigation:</span>
                    {r.mitigation}
                  </p>
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Recommendation">
            <div className="rounded-lg border border-primary/30 bg-primary/[0.04] p-4">
              <RecommendationBadge call={memo.recommendation.call} />
              <p className="text-sm leading-relaxed mt-2">{memo.recommendation.rationale}</p>
            </div>
          </Section>

          <footer className="pt-3 border-t border-border flex items-center justify-between gap-3 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            <span>Generated {formatWhen(memo.generated_at)}</span>
            <span>Underwritten on Builtraa.</span>
          </footer>
        </article>

        <DialogFooter className="print:hidden">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="font-display font-bold text-sm uppercase tracking-wider text-primary">{title}</h2>
      {children}
    </section>
  );
}

function SUTable({ label, rows, total }: { label: string; rows: SourceUse[]; total: number }) {
  return (
    <div className="rounded-lg border border-border bg-card">
      <div className="px-3 py-2 border-b border-border text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
        {label}
      </div>
      <ul className="divide-y divide-border">
        {rows.map((r, i) => (
          <li key={i} className="px-3 py-2 flex items-start justify-between gap-3 text-sm">
            <div>
              <div>{r.label}</div>
              {r.note && <div className="text-[11px] text-muted-foreground">{r.note}</div>}
            </div>
            <div className="font-mono">{money(r.amount)}</div>
          </li>
        ))}
      </ul>
      <div className="px-3 py-2 border-t border-border flex items-center justify-between text-sm">
        <span className="font-display font-bold uppercase tracking-wider text-xs">Total</span>
        <span className="font-mono font-bold">{money(total)}</span>
      </div>
    </div>
  );
}

function RecommendationBadge({ call }: { call: "GO" | "NO-GO" | "HOLD" }) {
  const cls =
    call === "GO"
      ? "bg-emerald-500/15 text-emerald-700 border-emerald-500/40"
      : call === "NO-GO"
      ? "bg-red-500/10 text-red-700 border-red-500/40"
      : "bg-accent-amber/15 text-accent-amber-deep border-accent-amber/40";
  const icon = call === "GO" ? <CheckCircle2 className="size-3.5" /> : call === "NO-GO" ? <CircleSlash className="size-3.5" /> : <CircleDashed className="size-3.5" />;
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-display font-bold uppercase tracking-wider ${cls}`}>
      {icon} {call}
    </span>
  );
}

/* ----- Deck Dialog ----- */

function DeckDialog({
  open,
  onOpenChange,
  deck,
  deal,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  deck: Deck | null;
  deal: DealMini;
}) {
  const [exporting, setExporting] = useState(false);
  if (!deck) return null;
  const propertyLine = [deal.address, [deal.city, deal.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center justify-between gap-3">
            <DialogTitle className="flex items-center gap-2">
              <Presentation className="size-4 text-primary" />
              Capital Partner Pitch Deck — Outline
            </DialogTitle>
            <Button
              variant="outline"
              size="sm"
              disabled={exporting}
              onClick={async () => {
                setExporting(true);
                try {
                  await exportDeckPdf(deck, propertyLine);
                  toast.success("Pitch deck outline downloaded");
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "Could not create the PDF");
                } finally {
                  setExporting(false);
                }
              }}
              className="print:hidden"
            >
              {exporting ? <Loader2 className="size-3.5 mr-1.5 animate-spin" /> : <Download className="size-3.5 mr-1.5" />}
              Download PDF
            </Button>

          </div>
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            {propertyLine} · Deck content, not designed slides
          </div>
        </DialogHeader>

        <div className="deck-doc space-y-4 pt-2">
          {deck.slides.map((s, i) => (
            <div key={i} className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
              <div className="px-4 py-2.5 border-b border-border bg-muted/40 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center justify-center size-6 rounded-md bg-primary text-primary-foreground text-xs font-display font-bold">
                    {i + 1}
                  </span>
                  <span className="font-display font-bold text-sm">{s.title}</span>
                </div>
                <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                  Slide {i + 1} / {deck.slides.length}
                </span>
              </div>
              <ul className="p-4 space-y-1.5">
                {s.bullets.map((b, j) => (
                  <li key={j} className="flex items-start gap-2 text-sm">
                    <span className="mt-1.5 size-1.5 rounded-full bg-primary shrink-0" />
                    <span className="leading-relaxed">{b}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div className="pt-3 border-t border-border flex items-center justify-between gap-3 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            <span>Generated {formatWhen(deck.generated_at)}</span>
            <span>Underwritten on Builtraa.</span>
          </div>
        </div>

        <DialogFooter className="print:hidden">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* Pre-fills the construction questionnaire from whatever the deal already knows. */
function buildEstimatePrefill(deal: DealMini): { prefill: ConstructionPrefill; prefilledKeys: string[] } {
  const sp = (deal.subject_program ?? {}) as Record<string, { value?: unknown } | undefined>;
  const fd = (deal.feasibility_data ?? {}) as Record<string, unknown>;
  const envelope = (fd?.["max_buildable_envelope"] ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  const prefill: ConstructionPrefill = {};
  const keys: string[] = [];

  const label = [deal.address, deal.city].filter(Boolean).join(", ");
  if (label) {
    prefill.name = `${label} — Construction Estimate`;
    keys.push("name");
  }

  const region = [deal.city, deal.state].filter(Boolean).join(", ");
  if (region) {
    prefill.region = region;
    keys.push("region");
  }

  const livingSf =
    num(sp?.["finished_living_sf"]?.value) ?? num(deal.max_buildable_sf) ?? num(envelope["max_buildable_sf"]);
  if (livingSf) {
    prefill.total_sf = String(Math.round(livingSf));
    keys.push("total_sf");
  }

  const beds = num(sp?.["bedrooms"]?.value);
  if (beds) {
    prefill.bedrooms = String(beds);
    keys.push("bedrooms");
  }

  const baths = num(sp?.["bathrooms"]?.value);
  if (baths) {
    prefill.bathrooms = String(baths);
    keys.push("bathrooms");
  }

  return { prefill, prefilledKeys: keys };
}
