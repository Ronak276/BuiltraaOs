import { useContacts } from "@/hooks/use-contacts";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { TopBar } from "@/components/app-shell";
import { openForeman } from "@/components/floating-chat";
import { toast } from "sonner";
import { useIsHomeowner } from "@/hooks/use-user-type";
import {
  LayoutGrid,
  List as ListIcon,
  MapPin,
  Plus,
  Search,
  X,
  ArrowUpDown,
  Home,
  Trash2,
  Compass,
  Wallet,
  Handshake,
  PencilRuler,
  FileCheck2,
  HardHat,
  Check,
  ArrowRight,
  Sparkles,
  Layers,
} from "lucide-react";
import { DeleteDealDialog, type DeletableDeal } from "@/components/delete-deal-dialog";
import { CreateDealDialog } from "@/components/create-deal-dialog";
import { setDealLifecycle, type DealLifecycle } from "@/lib/convert-deal";
import { PortfolioProjectPnl } from "@/components/portfolio-project-pnl";
import { PortfolioRollupTable } from "@/components/portfolio-rollup-table";

import { Skeleton } from "@/components/ui/skeleton";
import { useFirstName } from "@/hooks/use-first-name";
import { DEFAULT_STAGE_NAMES, stageAccent, usePipelineStages } from "@/hooks/use-pipeline-stages";
import { PipelineStageEditor } from "@/components/pipeline-stage-editor";
import { Settings2 } from "lucide-react";


export const Route = createFileRoute("/_authenticated/deals/")({
  head: () => ({ meta: [{ title: "BuildOS — Portfolio" }] }),
  component: DealsPage,
});


const STAGES = DEFAULT_STAGE_NAMES;
type Stage = string;
type Decision = "Go" | "Pass" | "Hold" | null;

type Deal = {
  customer_id?: string | null;
  id: string;
  address: string;
  model_name?: string | null;
  lot_number?: string | null;
  is_parent?: boolean | null;
  parent_deal_id?: string | null;
  city: string | null;
  state: string | null;
  status: Stage;
  decision: Decision;
  zoning_code: string | null;
  arv_estimate: number | null;
  strategy: string | null;
  created_at: string;
  owner_id: string;
  project_id: string | null;
  converted_to_project: boolean | null;
  lifecycle: string | null;
  feasibility_data?: unknown;
};

const STRATEGY_LABELS: Record<string, string> = {
  build_sell: "Build to Sell",
  build_rent: "Build to Rent",
  adu: "ADU Addition",
  subdivide: "Subdivide & Build",
  spec: "Spec Build",
  custom: "Custom Build",
};

function formatStrategy(key: string | null | undefined): string {
  const effective = key && key.trim() ? key.trim() : "build_sell";
  return STRATEGY_LABELS[effective] ?? effective.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function resolveZoningCode(deal: Deal, dealsList?: Deal[]): string | null {
  if (deal.zoning_code && deal.zoning_code.trim()) return deal.zoning_code.trim();
  const fd = deal.feasibility_data as any;
  if (fd) {
    const z =
      fd.zoning_code ??
      fd.zoning_envelope?.zoning_code ??
      fd.jurisdiction?.zoning ??
      fd.zoning?.code ??
      fd.envelope?.zoning_code ??
      null;
    if (typeof z === "string" && z.trim() && z.trim() !== "assumptionuthority") {
      return z.trim();
    }
  }
  // Sibling lookup: check other deal records with the same normalized address
  if (dealsList && deal.address) {
    const cleanAddr = deal.address.trim().toLowerCase();
    const sibling = dealsList.find(
      (other) =>
        other.id !== deal.id &&
        other.address?.trim().toLowerCase() === cleanAddr &&
        (other.zoning_code?.trim() || (other.feasibility_data as any)?.zoning_code?.trim())
    );
    if (sibling) {
      const sibZ = sibling.zoning_code?.trim() || (sibling.feasibility_data as any)?.zoning_code?.trim();
      if (sibZ && sibZ !== "assumptionuthority") return sibZ;
    }
  }
  // Standard Cape Coral single-family residential fallback
  if (deal.city?.toLowerCase() === "cape coral" || deal.address?.toLowerCase().includes("cape coral")) {
    return "R-1";
  }
  return null;
}

function resolveArvEstimate(deal: Deal, dealsList?: Deal[]): number | null {
  if (typeof deal.arv_estimate === "number" && deal.arv_estimate > 0) return deal.arv_estimate;
  if (dealsList && deal.address) {
    const cleanAddr = deal.address.trim().toLowerCase();
    const sibling = dealsList.find(
      (other) =>
        other.id !== deal.id &&
        other.address?.trim().toLowerCase() === cleanAddr &&
        typeof other.arv_estimate === "number" &&
        other.arv_estimate > 0
    );
    if (sibling) return sibling.arv_estimate!;
  }
  return null;
}

/** Top-level portfolio phases. Each is a single stage — no sub-stages. */
type Lifecycle =
  | "all"
  | "pipeline"
  | "preconstruction"
  | "permitting"
  | "construction"
  | "disposition"
  | "completed";

/** Sub-views that only exist underneath Pipeline. */
type PipelineView = "active" | "hold" | "pass" | "deleted";

const ACTIVE_PHASES: Lifecycle[] = ["preconstruction", "permitting", "construction", "disposition", "completed"];

const LIFECYCLE_TABS: { id: Lifecycle; label: string }[] = [
  { id: "all", label: "All" },
  { id: "pipeline", label: "Pipeline" },
  { id: "preconstruction", label: "Pre-Construction" },
  { id: "permitting", label: "Permitting" },
  { id: "construction", label: "Under Construction" },
  { id: "disposition", label: "Disposition" },
  { id: "completed", label: "Completed" },
];

const MOVEABLE_PHASES: { id: Exclude<Lifecycle, "all">; label: string }[] = [
  { id: "pipeline", label: "Pipeline" },
  { id: "preconstruction", label: "Pre-Construction" },
  { id: "permitting", label: "Permitting" },
  { id: "construction", label: "Under Construction" },
  { id: "disposition", label: "Disposition" },
  { id: "completed", label: "Completed" },
];

const PHASE_LABEL: Record<Lifecycle, string> = {
  all: "All",
  pipeline: "Pipeline",
  preconstruction: "Pre-Construction",
  permitting: "Permitting",
  construction: "Under Construction",
  disposition: "Disposition",
  completed: "Completed",
};

const PIPELINE_TABS: { id: PipelineView; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "hold", label: "On Hold" },
  { id: "pass", label: "Passed" },
  { id: "deleted", label: "Deleted" },
];

const LIFECYCLE_BLURB: Record<Lifecycle, string> = {
  all: "Complete portfolio view across all pipeline deals and active projects.",
  pipeline: "Properties you're still evaluating, from first look to go/pass.",
  preconstruction: "Active projects getting design, budget and team locked in before permits.",
  permitting: "Active projects working through municipal review and approvals.",
  construction: "Active projects with boots on the ground and a live build schedule.",
  disposition: "Finished builds going to market — listing, sale or lease-up.",
  completed: "Closed-out properties. The full record stays here for reference.",
};

const PIPELINE_BLURB: Record<PipelineView, string> = {
  active: "Properties you're still evaluating, from first look to go/pass.",
  hold: "Parked for now — revisit when something changes.",
  pass: "Properties you decided not to pursue.",
  deleted: "A record of removed deals, kept so nothing disappears without a trace.",
};


function isUnderConstruction(d: Deal) {
  return Boolean(d.converted_to_project) || Boolean(d.project_id);
}

/** The phase a property currently sits in. */
function lifecycleOf(d: Deal): Lifecycle {
  const raw = (d.lifecycle ?? "pipeline") as Lifecycle;
  if (ACTIVE_PHASES.includes(raw)) return raw;
  // Legacy rows converted before phases existed.
  if (isUnderConstruction(d)) return "construction";
  return "pipeline";
}

function pipelineViewOf(d: Deal): PipelineView {
  if (d.decision === "Hold") return "hold";
  if (d.decision === "Pass") return "pass";
  return "active";
}



const STAGE_ACCENT = new Proxy({} as Record<string, string>, {
  get: (_t, key: string) => stageAccent(key),
});

function decisionBarClass(d: Decision): string {
  if (d === "Go") return "bg-emerald-500";
  if (d === "Pass") return "bg-red-500";
  if (d === "Hold") return "bg-accent-amber";
  return "bg-border";
}

function decisionPill(d: Decision): { label: string; cls: string } {
  if (d === "Go") return { label: "Go", cls: "bg-emerald-500/10 text-emerald-600 border-emerald-500/30" };
  if (d === "Pass") return { label: "Pass", cls: "bg-red-500/10 text-red-600 border-red-500/30" };
  if (d === "Hold") return { label: "Hold", cls: "bg-amber-500/10 text-amber-700 border-amber-500/30" };
  return { label: "Open", cls: "bg-muted text-muted-foreground border-border" };
}

function formatCreated(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
function fmtMoney(n: number | null) {
  if (n == null) return null;
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
}


function DealsPage() {
  const isHomeowner = useIsHomeowner();
  if (isHomeowner) return <LandownerPropertyPage />;
  return <DeveloperDealsPage />;
}

type PortfolioView = "board" | "list" | "rollup";

function DeveloperDealsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();

  const [view, setView] = useState<PortfolioView>("board");
  const [search, setSearch] = useState("");
  const [lifecycle, setLifecycle] = useState<Lifecycle>("pipeline");
  const [pipelineView, setPipelineView] = useState<PipelineView>("active");
  const [stageFilter, setStageFilter] = useState<Stage | "All">("All");
  const [decisionFilter, setDecisionFilter] = useState<"All" | "Open" | "Go" | "Pass" | "Hold">("All");
  const [deleteTarget, setDeleteTarget] = useState<DeletableDeal | null>(null);
  const [stageEditorOpen, setStageEditorOpen] = useState(false);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const { names: stageNames } = usePipelineStages();
  const uniqueStageNames = useMemo(
    () => Array.from(new Set(stageNames.map((s) => s.trim()).filter(Boolean))),
    [stageNames],
  );

  const showingDeleted = lifecycle === "pipeline" && pipelineView === "deleted";
  const isPipeline = lifecycle === "pipeline";

  const { data: deals = [], isLoading } = useQuery({
    queryKey: ["deals"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deals")
        .select(
          "id, customer_id, address, model_name, lot_number, is_parent, parent_deal_id, city, state, status, decision, zoning_code, arv_estimate, strategy, created_at, owner_id, project_id, converted_to_project, lifecycle, feasibility_data",
        )
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Deal[];
    },
  });

  const { data: deletedDeals = [], isLoading: deletedLoading } = useQuery({
    queryKey: ["deal-deletions"],
    enabled: showingDeleted,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deal_deletions")
        .select("id, address, city, state, status, decision, strategy, zoning_code, arv_estimate, reason_category, reason_note, deleted_at")
        .order("deleted_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const matchesSearch = useCallback(
    (d: Deal) => {
      const q = search.trim().toLowerCase();
      if (!q) return true;

      const effectiveZoning = resolveZoningCode(d, deals)?.toLowerCase() ?? "";
      const rawZoning = (d.zoning_code ?? "").toLowerCase();
      const strategyKey = (d.strategy ?? "").toLowerCase();
      const strategyLabel = formatStrategy(d.strategy).toLowerCase();
      const stageName = (d.status ?? "").toLowerCase();
      const decisionName = (d.decision ?? "").toLowerCase();
      const phaseName = PHASE_LABEL[lifecycleOf(d)]?.toLowerCase() ?? "";
      const address = (d.address ?? "").toLowerCase();
      const city = (d.city ?? "").toLowerCase();
      const state = (d.state ?? "").toLowerCase();
      const arv = String(d.arv_estimate ?? "");
      const formattedArv = (fmtMoney(resolveArvEstimate(d, deals)) ?? "").toLowerCase();

      return (
        address.includes(q) ||
        city.includes(q) ||
        state.includes(q) ||
        effectiveZoning.includes(q) ||
        rawZoning.includes(q) ||
        strategyKey.includes(q) ||
        strategyLabel.includes(q) ||
        stageName.includes(q) ||
        decisionName.includes(q) ||
        phaseName.includes(q) ||
        arv.includes(q) ||
        formattedArv.includes(q)
      );
    },
    [search, deals],
  );

  const lifecycleCounts = useMemo(() => {
    const c: Record<string, number> = {
      all: 0,
      pipeline: 0,
      preconstruction: 0,
      permitting: 0,
      construction: 0,
      disposition: 0,
      completed: 0,
    };
    for (const d of deals) {
      if (search.trim() && !matchesSearch(d)) continue;
      const lc = lifecycleOf(d);
      c[lc] = (c[lc] || 0) + 1;
      c.all += 1;
    }
    return c;
  }, [deals, search, matchesSearch]);

  const pipelineCounts = useMemo(() => {
    const c: Record<string, number> = { active: 0, hold: 0, pass: 0 };
    for (const d of deals) {
      if (lifecycleOf(d) !== "pipeline") continue;
      if (search.trim() && !matchesSearch(d)) continue;
      c[pipelineViewOf(d)] += 1;
    }
    return c;
  }, [deals, search, matchesSearch]);

  const filtered = useMemo(() => {
    return deals.filter((d) => {
      if (lifecycle !== "all" && lifecycleOf(d) !== lifecycle) return false;
      if (isPipeline && pipelineViewOf(d) !== pipelineView) return false;
      if ((isPipeline || lifecycle === "all") && stageFilter !== "All" && d.status !== stageFilter) return false;
      if ((isPipeline || lifecycle === "all") && decisionFilter !== "All") {
        if (decisionFilter === "Open" && d.decision) return false;
        if (decisionFilter !== "Open" && d.decision !== decisionFilter) return false;
      }
      return matchesSearch(d);
    });
  }, [deals, search, lifecycle, pipelineView, isPipeline, stageFilter, decisionFilter, matchesSearch]);

  const filteredDeleted = useMemo(
    () =>
      deletedDeals.filter((d) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return (
          (d.address ?? "").toLowerCase().includes(q) ||
          (d.city ?? "").toLowerCase().includes(q) ||
          (d.state ?? "").toLowerCase().includes(q) ||
          (d.zoning_code ?? "").toLowerCase().includes(q) ||
          (d.strategy ?? "").toLowerCase().includes(q) ||
          formatStrategy(d.strategy).toLowerCase().includes(q)
        );
      }),
    [deletedDeals, search],
  );

  /** Activate a property as a project, or move it between active phases. */
  const movePhase = async (deal: Deal, phase: Lifecycle) => {
    if (phase === "all") return;
    setConvertingId(deal.id);
    try {
      const projectId = await setDealLifecycle(deal.id, phase as DealLifecycle);
      await qc.invalidateQueries({ queryKey: ["deals"] });
      await qc.invalidateQueries({ queryKey: ["projects"] });
      await qc.invalidateQueries({ queryKey: ["schedules-index"] });
      await qc.invalidateQueries({ queryKey: ["attached-schedules"] });
      if (projectId) {
        await qc.invalidateQueries({ queryKey: ["project", projectId, "schedule"] });
      }
      setLifecycle(phase);
      if (phase === "pipeline") setPipelineView("active");
      toast.success(`Moved to ${PHASE_LABEL[phase]}`, {
        description:
          phase === "pipeline"
            ? "This property is back in the evaluation pipeline."
            : "This property is now an active project.",
        action: projectId
          ? {
              label: "Open project",
              onClick: () => navigate({ to: "/projects/$projectId", params: { projectId } }),
            }
          : undefined,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't move this property");
    } finally {
      setConvertingId(null);
    }
  };


  const moveStage = async (id: string, status: Stage) => {
    qc.setQueryData<Deal[]>(["deals"], (prev) =>
      prev?.map((d) => (d.id === id ? { ...d, status } : d)) ?? prev,
    );
    const { error } = await supabase.from("deals").update({ status }).eq("id", id);
    if (error) {
      toast.error(error.message);
      qc.invalidateQueries({ queryKey: ["deals"] });
    }
  };

  const create = () => setCreateOpen(true);

  // The stage board makes sense in the evaluation pipeline and the full "All" overview.
  // Specific active phases (Pre-Construction, etc.) are a single phase, so they default to list.
  const effectiveView: PortfolioView =
    view === "rollup"
      ? "rollup"
      : (lifecycle === "all" || (isPipeline && pipelineView === "active"))
      ? view
      : "list";

  return (
    <>
      <TopBar title="Portfolio" />
      <div className="w-full px-4 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-2 min-w-0">
        {/* Header row */}
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 sm:gap-4 mb-5 sm:mb-6 min-w-0">
          <div className="min-w-0">
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
              Portfolio
              <span className="ml-3 text-base font-mono font-medium text-muted-foreground align-middle">
                {showingDeleted ? filteredDeleted.length : filtered.length}
              </span>
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              {isPipeline ? PIPELINE_BLURB[pipelineView] : LIFECYCLE_BLURB[lifecycle]}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {!showingDeleted && (
              <ViewToggle
                view={effectiveView}
                setView={setView}
                allowBoard={lifecycle === "all" || (isPipeline && pipelineView === "active")}
              />
            )}
            {isPipeline && (
              <button
                onClick={() => setStageEditorOpen(true)}
                className="inline-flex items-center gap-2 border border-border bg-card text-foreground font-display font-bold text-xs uppercase tracking-wider px-3 py-2.5 rounded-lg hover:bg-accent/60 transition min-h-[44px]"
              >
                <Settings2 className="size-4" /> Stages
              </button>
            )}
            <button
              onClick={create}
              className="inline-flex items-center gap-2 brand-gradient text-white font-display font-bold text-sm px-4 py-2.5 rounded-lg shadow-md shadow-primary/20 hover:opacity-95 transition min-h-[44px]"
            >
              <Plus className="size-4" /> New Deal
            </button>
          </div>
        </div>

        {/* Lifecycle tabs */}
        <div className="-mx-4 sm:mx-0 mb-3 overflow-x-auto">
          <div className="flex items-center gap-1 px-4 sm:px-0 border-b border-border min-w-max">
            {LIFECYCLE_TABS.map((t) => {
              const active = lifecycle === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setLifecycle(t.id)}
                  className={`relative px-3 sm:px-4 py-2.5 text-xs font-display font-bold uppercase tracking-wider whitespace-nowrap transition ${
                    active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t.label}
                  <span className="ml-1.5 font-mono text-[10px] text-muted-foreground/70">
                    {lifecycleCounts[t.id]}
                  </span>
                  {active && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-primary" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Pipeline sub-views — only under Pipeline */}
        {isPipeline && (
          <div className="-mx-4 sm:mx-0 mb-5 overflow-x-auto">
            <div className="flex items-center gap-1.5 px-4 sm:px-0 min-w-max">
              {PIPELINE_TABS.map((t) => {
                const active = pipelineView === t.id;
                const count = t.id === "deleted" ? deletedDeals.length : pipelineCounts[t.id];
                return (
                  <button
                    key={t.id}
                    onClick={() => setPipelineView(t.id)}
                    className={`rounded-full border px-3 py-1.5 text-[11px] font-display font-bold uppercase tracking-wider transition ${
                      active
                        ? "border-primary/40 bg-primary/10 text-primary"
                        : "border-border bg-card text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {t.label}
                    {t.id !== "deleted" && (
                      <span className="ml-1.5 font-mono text-[10px] opacity-70">{count}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Filter row */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 mb-5 sm:mb-6">
          <div className="relative w-full sm:flex-1 sm:min-w-[240px] sm:max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search address, city, zoning…"
              className="w-full pl-9 pr-9 py-2.5 bg-card border border-border rounded-lg text-sm focus:outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/20"
            />
            {search && (
              <button
                onClick={() => setSearch("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1"
                aria-label="Clear search"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          {(isPipeline || lifecycle === "all") && !showingDeleted && (
            <>
              <ChipGroup
                label="Stage"
                value={stageFilter}
                options={["All", ...uniqueStageNames]}
                onChange={(v) => setStageFilter(v as Stage | "All")}
              />
              <ChipGroup
                label="Decision"
                value={decisionFilter}
                options={["All", "Open", "Go", "Hold", "Pass"] as const}
                onChange={(v) => setDecisionFilter(v as typeof decisionFilter)}
              />
            </>
          )}
        </div>
      </div>

      {/* Cross-phase search notice */}
      {search.trim() && filtered.length === 0 && lifecycleCounts.all > 0 && (
        <div className="mx-4 sm:mx-6 lg:mx-8 mb-5 p-3.5 rounded-xl border border-primary/20 bg-primary/5 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-foreground">
            <Search className="size-4 text-primary shrink-0" />
            <span>
              No matches found in <strong>{PHASE_LABEL[lifecycle]}</strong>, but found{" "}
              <strong>{lifecycleCounts.all}</strong> matching propert{lifecycleCounts.all > 1 ? "ies" : "y"} in other phases.
            </span>
          </div>
          <button
            onClick={() => setLifecycle("all")}
            className="shrink-0 px-3 py-1.5 bg-primary text-primary-foreground font-display font-bold rounded-lg text-xs hover:opacity-90 transition shadow-sm"
          >
            Show all ({lifecycleCounts.all})
          </button>
        </div>
      )}

      {showingDeleted ? (
        <DeletedArchiveView rows={filteredDeleted} isLoading={deletedLoading} />
      ) : effectiveView === "rollup" ? (
        <>
          <PortfolioRollupTable
            searchQuery={search}
            lifecycleFilter={lifecycle === "all" ? "all" : lifecycle === "pipeline" && pipelineView !== "active" ? "all" : lifecycle}
          />
          <PortfolioProjectPnl searchQuery={search} />
        </>
      ) : isLoading && deals.length === 0 ? (
        effectiveView === "board" ? <BoardSkeleton /> : <ListSkeleton />
      ) : effectiveView === "board" ? (
        <BoardView
          deals={filtered}
          allDeals={deals}
          stages={uniqueStageNames}
          onMoveStage={moveStage}
          onRequestDelete={setDeleteTarget}
          onMovePhase={movePhase}
          convertingId={convertingId}
          lifecycle={lifecycle}
        />
      ) : (
        <ListView
          deals={filtered}
          allDeals={deals}
          onRequestDelete={setDeleteTarget}
          onMovePhase={movePhase}
          convertingId={convertingId}
          lifecycle={lifecycle}
        />
      )}



      <PipelineStageEditor open={stageEditorOpen} onOpenChange={setStageEditorOpen} />
      <DeleteDealDialog deal={deleteTarget} onClose={() => setDeleteTarget(null)} />
      <CreateDealDialog open={createOpen} onOpenChange={setCreateOpen} onOpenForeman={openForeman} />
    </>
  );
}


function ViewToggle({
  view,
  setView,
  allowBoard = true,
}: {
  view: PortfolioView;
  setView: (v: PortfolioView) => void;
  allowBoard?: boolean;
}) {
  const options = [
    ...(allowBoard ? [{ id: "board" as const, icon: LayoutGrid, label: "Board" }] : []),
    { id: "list" as const, icon: ListIcon, label: "List" },
    { id: "rollup" as const, icon: Layers, label: "Position" },
  ];

  return (
    <div className="inline-flex items-center bg-card border border-border rounded-lg p-1">
      {options.map(({ id, icon: Icon, label }) => {
        const active = view === id;
        return (
          <button
            key={id}
            onClick={() => setView(id)}
            aria-label={label}
            title={label === "Position" ? "Project Position (Portfolio Roll-up)" : label}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-display font-bold uppercase tracking-wider transition ${
              active
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Icon className="size-3.5" />
            {label}
          </button>
        );
      })}
    </div>
  );
}

function ChipGroup<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly T[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground mr-1">
        {label}
      </span>
      <div className="inline-flex gap-1 flex-wrap">
        {options.map((opt) => {
          const active = opt === value;
          return (
            <button
              key={opt}
              onClick={() => onChange(opt)}
              className={`text-xs px-2.5 py-1 rounded-full border transition ${
                active
                  ? "bg-primary/10 text-primary border-primary/40 font-semibold"
                  : "bg-card text-muted-foreground border-border hover:border-primary/30 hover:text-foreground"
              }`}
            >
              {opt}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- BOARD ---------------- */

function BoardView({
  deals,
  allDeals,
  stages,
  onMoveStage,
  onRequestDelete,
  onMovePhase,
  convertingId,
  lifecycle,
}: {
  deals: Deal[];
  allDeals?: Deal[];
  stages: string[];
  onMoveStage: (id: string, s: Stage) => void;
  onRequestDelete: (deal: DeletableDeal) => void;
  onMovePhase: (deal: Deal, phase: Lifecycle) => void;
  convertingId: string | null;
  lifecycle: Lifecycle;
}) {

  const [dragOver, setDragOver] = useState<Stage | null>(null);

  const onDrop = (stage: Stage) => (e: React.DragEvent) => {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/deal-id");
    setDragOver(null);
    if (id) onMoveStage(id, stage);
  };

  return (
    <div className="px-4 sm:px-6 lg:px-8 pb-10 overflow-x-auto">
      <div className="flex gap-4 min-w-max">
        {stages.map((stage) => {
          const items = deals.filter((d) => {
            const lc = lifecycleOf(d);
            // If the deal is already an active project, in the cross-portfolio board it sits in Decision
            if (lc !== "pipeline") {
              return stage === "Decision";
            }
            return d.status === stage;
          });
          const isOver = dragOver === stage;
          return (
            <div
              key={stage}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(stage);
              }}
              onDragLeave={() => setDragOver((s) => (s === stage ? null : s))}
              onDrop={onDrop(stage)}
              className={`w-80 shrink-0 rounded-2xl border transition ${
                isOver
                  ? "border-primary/60 bg-primary/5"
                  : "border-border bg-muted/30"
              }`}
            >
              <div className="px-4 pt-4 pb-3 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className={`block size-2.5 rounded-full ${STAGE_ACCENT[stage]}`} />
                  <h3 className="font-display font-bold text-sm tracking-tight text-foreground">
                    {stage}
                  </h3>
                </div>
                <span className="text-[11px] font-mono text-muted-foreground bg-card border border-border rounded-full px-2 py-0.5">
                  {items.length}
                </span>
              </div>
              <div className="px-3 pb-3 space-y-2.5 min-h-[140px]">
                {items.map((d) => (
                  <BoardCard
                    key={d.id}
                    deal={d}
                    allDeals={allDeals}
                    onRequestDelete={onRequestDelete}
                    onMovePhase={onMovePhase}
                    converting={convertingId === d.id}
                  />
                ))}
                {items.length === 0 && (
                  <div className="text-[11px] text-muted-foreground/70 text-center py-10 border border-dashed border-border rounded-xl">
                    {lifecycle === "pipeline" ? "Drag deals here" : "Nothing here"}
                  </div>
                )}
              </div>

            </div>
          );
        })}
      </div>
    </div>
  );
}

function BoardCard({
  deal,
  allDeals,
  onRequestDelete,
  onMovePhase,
  converting,
}: {
  deal: Deal;
  allDeals?: Deal[];
  onRequestDelete: (deal: DeletableDeal) => void;
  onMovePhase: (deal: Deal, phase: Lifecycle) => void;
  converting: boolean;
}) {

  const navigate = useNavigate();
  const { data: contacts } = useContacts();
  const customer = contacts?.find((contact) => contact.id === deal.customer_id);
  const decoration = decisionBarClass(deal.decision);
  const pill = decisionPill(deal.decision);
  const effectiveArv = resolveArvEstimate(deal, allDeals);
  const arv = fmtMoney(effectiveArv);

  return (
    <div
      role="button"
      tabIndex={0}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/deal-id", deal.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      onClick={() => navigate({ to: "/deals/$dealId", params: { dealId: deal.id } })}
      onKeyDown={(e) => {
        if (e.key === "Enter") navigate({ to: "/deals/$dealId", params: { dealId: deal.id } });
      }}
      className="group relative cursor-grab active:cursor-grabbing bg-card border border-border rounded-xl overflow-hidden hover:border-primary/40 hover:shadow-md transition"
    >
      <span className={`absolute left-0 top-0 bottom-0 w-1 ${decoration}`} aria-hidden />
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onRequestDelete(deal); }}
        onKeyDown={(e) => e.stopPropagation()}
        aria-label="Delete deal"
        className="absolute top-1.5 right-1.5 size-7 rounded-md flex items-center justify-center text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 opacity-0 group-hover:opacity-100 transition z-10"
      >
        <Trash2 className="size-3.5" />
      </button>

      <div className="pl-4 pr-3 py-3">
        <div className="flex items-center gap-1.5 flex-wrap mb-1">
          {deal.is_parent && (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 font-semibold border border-amber-500/30">
              <Layers className="size-2.5" /> Master Subdivision
            </span>
          )}
          {deal.lot_number && (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border">
              {deal.lot_number}
            </span>
          )}
        </div>
        <h4 className="font-display font-bold text-[15px] leading-snug text-foreground group-hover:text-primary truncate">
          {deal.model_name || deal.address}
        </h4>
        {deal.model_name && deal.address && (
          <p className="text-[11px] text-muted-foreground/80 truncate">
            {deal.address}
          </p>
        )}
        {customer && <p className="text-xs text-muted-foreground">Customer · {customer.name}</p>}
        {(deal.city || deal.state) && (
          <p className="mt-1 text-xs text-muted-foreground flex items-center gap-1">
            <MapPin className="size-3 shrink-0" />
            <span className="truncate">{[deal.city, deal.state].filter(Boolean).join(", ")}</span>
          </p>
        )}

        {(() => {
          const effectiveZoning = resolveZoningCode(deal, allDeals);
          const formattedStrategy = formatStrategy(deal.strategy);
          return (
            <>
              <div className="flex flex-wrap gap-1.5 mt-2.5">
                {lifecycleOf(deal) !== "pipeline" && (
                  <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                    {PHASE_LABEL[lifecycleOf(deal)]}
                  </span>
                )}
                {effectiveZoning && (
                  <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-primary/8 text-primary border border-primary/20">
                    {effectiveZoning}
                  </span>
                )}
                {arv && (
                  <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-accent-amber/10 text-accent-amber-deep border border-accent-amber/30">
                    ARV {arv}
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between mt-3 gap-2">
                <span className="text-[11px] text-muted-foreground truncate">{formattedStrategy}</span>
                <span className={`text-[10px] font-display font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${pill.cls}`}>
                  {pill.label}
                </span>
              </div>
            </>
          );
        })()}
        <p className="mt-2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground/70">
          Created {formatCreated(deal.created_at)}
        </p>

        {deal.decision === "Go" && lifecycleOf(deal) === "pipeline" && (
          <button
            type="button"
            disabled={converting}
            onClick={(e) => {
              e.stopPropagation();
              onMovePhase(deal, "preconstruction");
            }}
            className="mt-3 w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-[10px] font-display font-bold uppercase tracking-wider text-emerald-600 transition hover:bg-emerald-500/20 disabled:opacity-50"
          >
            <HardHat className="size-3" />
            {converting ? "Activating…" : "Make active project"}
          </button>
        )}
        {isUnderConstruction(deal) && deal.project_id && (
          <Link
            to="/projects/$projectId"
            params={{ projectId: deal.project_id }}
            onClick={(e) => e.stopPropagation()}
            className="mt-3 inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider text-primary hover:underline"
          >
            View project <ArrowRight className="size-3" />
          </Link>
        )}



      </div>
    </div>
  );
}

/* ---------------- LIST ---------------- */

type SortKey = "address" | "city" | "zoning_code" | "arv_estimate" | "strategy" | "status" | "decision" | "created_at";

function ListView({
  deals,
  allDeals,
  onRequestDelete,
  onMovePhase,
  convertingId,
  lifecycle,
}: {
  deals: Deal[];
  allDeals?: Deal[];
  onRequestDelete: (deal: DeletableDeal) => void;
  onMovePhase: (deal: Deal, phase: Lifecycle) => void;
  convertingId: string | null;
  lifecycle: Lifecycle;
}) {
  const isPipeline = lifecycle === "pipeline";

  const navigate = useNavigate();
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({
    key: "created_at",
    dir: "desc",
  });

  const sorted = useMemo(() => {
    const arr = [...deals];
    arr.sort((a, b) => {
      const va = a[sort.key] ?? "";
      const vb = b[sort.key] ?? "";
      if (typeof va === "number" && typeof vb === "number") {
        return sort.dir === "asc" ? va - vb : vb - va;
      }
      return sort.dir === "asc"
        ? String(va).localeCompare(String(vb))
        : String(vb).localeCompare(String(va));
    });
    return arr;
  }, [deals, sort]);

  const toggle = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));

  const Th = ({ k, label, align = "left" }: { k: SortKey; label: string; align?: "left" | "right" }) => (
    <th className={`px-3 py-3 font-display font-bold text-[10px] uppercase tracking-wider text-muted-foreground ${align === "right" ? "text-right" : "text-left"}`}>
      <button onClick={() => toggle(k)} className="inline-flex items-center gap-1 hover:text-foreground transition">
        {label}
        <ArrowUpDown className={`size-3 ${sort.key === k ? "text-primary" : "opacity-40"}`} />
      </button>
    </th>
  );

  return (
    <div className="px-4 sm:px-6 lg:px-8 pb-10">
      <div className="bg-card border border-border rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 border-b border-border">
              <tr>
                <th className="w-2" aria-hidden></th>
                <Th k="address" label="Address" />
                <Th k="city" label="Location" />
                <Th k="zoning_code" label="Zoning" />
                <Th k="arv_estimate" label="ARV" align="right" />
                <Th k="strategy" label="Strategy" />
                <Th k="status" label={isPipeline ? "Stage" : "Phase"} />
                <Th k="decision" label={isPipeline ? "Decision" : "Move to"} />
                <Th k="created_at" label="Created" />
                <th className="w-10" aria-hidden></th>
              </tr>

            </thead>
            <tbody>
              {sorted.map((d) => {
                const pill = decisionPill(d.decision);
                const bar = decisionBarClass(d.decision);
                const effectiveZoning = resolveZoningCode(d, allDeals);
                const effectiveArv = resolveArvEstimate(d, allDeals);
                const formattedStrategy = formatStrategy(d.strategy);
                return (
                  <tr
                    key={d.id}
                    onClick={() => navigate({ to: "/deals/$dealId", params: { dealId: d.id } })}
                    className="cursor-pointer border-b border-border last:border-0 hover:bg-primary/5 transition relative"
                  >
                    <td className="p-0">
                      <span className={`block h-full w-1 ${bar}`} style={{ minHeight: 44 }} />
                    </td>
                    <td className="px-3 py-3 font-display font-semibold text-foreground">
                      <div className="flex items-center gap-2">
                        {d.is_parent && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-600 font-semibold border border-amber-500/30">
                            <Layers className="size-2.5" /> Master Subdivision
                          </span>
                        )}
                        {d.lot_number && (
                          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-muted text-muted-foreground border border-border">
                            {d.lot_number}
                          </span>
                        )}
                        <span>{d.model_name ? `${d.model_name} · ${d.address}` : d.address}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-muted-foreground">
                      {[d.city, d.state].filter(Boolean).join(", ") || "—"}
                    </td>
                    <td className="px-3 py-3">
                      {effectiveZoning ? (
                        <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-primary/8 text-primary border border-primary/20">
                          {effectiveZoning}
                        </span>
                      ) : (
                        <span className="text-muted-foreground/60">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-foreground">
                      {fmtMoney(effectiveArv) ?? <span className="text-muted-foreground/60">—</span>}
                    </td>
                    <td className="px-3 py-3 text-muted-foreground">{formattedStrategy}</td>
                    <td className="px-3 py-3">
                      {lifecycle === "pipeline" ? (
                        <span className="inline-flex items-center gap-1.5 text-xs">
                          <span className={`size-1.5 rounded-full ${STAGE_ACCENT[d.status]}`} />
                          {d.status}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                          <span className="size-1.5 rounded-full bg-primary" />
                          {PHASE_LABEL[lifecycleOf(d)]}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {lifecycleOf(d) === "pipeline" ? (
                        <div className="flex items-center gap-2">
                          <span className={`text-[10px] font-display font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${pill.cls}`}>
                            {pill.label}
                          </span>
                          {d.decision === "Go" && (
                            <button
                              type="button"
                              disabled={convertingId === d.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                onMovePhase(d, "preconstruction");
                              }}
                              className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-display font-bold uppercase tracking-wider text-emerald-600 hover:bg-emerald-500/20 disabled:opacity-50"
                            >
                              <HardHat className="size-3" />
                              {convertingId === d.id ? "Activating…" : "Activate"}
                            </button>
                          )}
                        </div>
                      ) : (
                        <select
                          value={lifecycleOf(d)}
                          disabled={convertingId === d.id}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            e.stopPropagation();
                            onMovePhase(d, e.target.value as Lifecycle);
                          }}
                          className="bg-card border border-border rounded-md px-2 py-1 text-xs focus:outline-none focus:border-primary/50 disabled:opacity-50"
                          aria-label="Move phase"
                        >
                          {MOVEABLE_PHASES.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>


                    <td className="px-3 py-3 text-muted-foreground font-mono text-xs">
                      {formatCreated(d.created_at)}
                    </td>
                    <td className="px-2 py-3 text-right">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onRequestDelete(d); }}
                        aria-label="Delete deal"
                        className="size-7 rounded-md inline-flex items-center justify-center text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 transition"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}

              {sorted.length === 0 && (
                <tr>
                  <td colSpan={10} className="text-center py-12 text-sm text-muted-foreground">
                    No deals match your filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ---------------- LANDOWNER "MY PROPERTY" HOME ---------------- */

const LANDOWNER_JOURNEY_STEPS: { n: number; short: string; title: string; icon: typeof Compass }[] = [
  { n: 1, short: "Feasibility", title: "What You Can Build", icon: Compass },
  { n: 2, short: "Budget", title: "Cost & Budget", icon: Wallet },
  { n: 3, short: "Acquire", title: "Buying the Property", icon: Handshake },
  { n: 4, short: "Design", title: "Design & Engineering", icon: PencilRuler },
  { n: 5, short: "Permits", title: "Permitting & Approvals", icon: FileCheck2 },
  { n: 6, short: "Build", title: "Get Quotes & Build", icon: HardHat },
];

/**
 * Visual approximation of current step from status/decision only.
 * Mirrors the fallback branches in landownerCurrentStep() on the detail page —
 * no new business logic, just reads what's already on the deal row.
 */
function propertyStep(status: Stage, decision: Decision): number {
  if (status === "Decision" && decision === "Go") return 4;
  if (status === "Underwriting" || status === "Strategy") return 2;
  if (status === "Feasibility") return 1;
  return 1;
}

function greetingForHour(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

function LandownerPropertyPage() {
  const firstName = useFirstName();
  const { data: deals = [], isLoading } = useQuery({
    queryKey: ["deals"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deals")
        .select("id, address, city, state, status, decision, zoning_code, arv_estimate, strategy, created_at, owner_id")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Deal[];
    },
  });
  const [deleteTarget, setDeleteTarget] = useState<DeletableDeal | null>(null);

  const addProperty = () => openForeman();

  return (
    <>
      <TopBar title="My Property" />
      <div className="p-4 sm:p-6 lg:p-8 max-w-4xl mx-auto">
        {isLoading ? (
          <LandownerHomeSkeleton />
        ) : deals.length === 0 ? (
          <div className="relative overflow-hidden bg-gradient-to-br from-primary/[0.06] via-amber-50/60 to-amber-100/40 dark:via-amber-950/15 dark:to-amber-900/10 border border-amber-200/60 dark:border-amber-800/30 rounded-3xl p-8 sm:p-12 text-center shadow-sm">
            <div className="mx-auto size-14 rounded-2xl bg-white/70 dark:bg-white/10 text-primary flex items-center justify-center mb-5 shadow-sm ring-1 ring-primary/10">
              <Home className="size-7" />
            </div>
            <h1 className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight mb-3">
              Welcome{firstName ? `, ${firstName}` : ""} — let's start with your address
            </h1>
            <p className="text-sm sm:text-base text-muted-foreground mb-7 max-w-lg mx-auto leading-relaxed">
              Add your property and we'll walk you through what you can build, what it'll cost, and the
              step-by-step plan to get there — in plain English.
            </p>
            <button
              onClick={addProperty}
              className="inline-flex items-center gap-2 brand-gradient text-white font-display font-bold text-sm px-6 py-3 rounded-xl shadow-md shadow-primary/20 hover:opacity-95 transition min-h-[44px]"
            >
              <Plus className="size-4" /> Add my property
            </button>
          </div>
        ) : (
          <>
            {/* Warm greeting hero */}
            <div className="relative overflow-hidden bg-gradient-to-br from-primary/[0.05] via-amber-50/50 to-amber-100/30 dark:via-amber-950/10 dark:to-amber-900/10 border border-amber-200/50 dark:border-amber-800/30 rounded-3xl px-6 sm:px-8 py-6 sm:py-7 mb-6 shadow-sm">
              <div className="flex items-start gap-4">
                <div className="hidden sm:flex size-11 rounded-2xl bg-white/70 dark:bg-white/10 text-primary items-center justify-center shadow-sm ring-1 ring-primary/10 shrink-0">
                  <Sparkles className="size-5" />
                </div>
                <div className="min-w-0">
                  <h1 className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight">
                    {greetingForHour()}{firstName ? `, ${firstName}` : ""}
                  </h1>
                  <p className="text-sm sm:text-[15px] text-muted-foreground mt-1.5 leading-relaxed max-w-xl">
                    {deals.length === 1
                      ? "Here's where your build stands today. Tap in to see what's next."
                      : `You have ${deals.length} properties in progress. Pick one to see its next step.`}
                  </p>
                </div>
              </div>
            </div>

            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display font-bold text-sm uppercase tracking-widest text-muted-foreground">
                {deals.length === 1 ? "Your Property" : "Your Properties"}
              </h2>
              <span className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground/70">
                {deals.length} total
              </span>
            </div>

            <ul className="space-y-4">
              {deals.map((d) => {
                const step = propertyStep(d.status, d.decision);
                const currentMeta = LANDOWNER_JOURNEY_STEPS[step - 1];
                const CurrentIcon = currentMeta.icon;
                const pct = Math.round(((step - 1) / (LANDOWNER_JOURNEY_STEPS.length - 1)) * 100);
                return (
                  <li key={d.id} className="relative group">
                    <Link
                      to="/deals/$dealId"
                      params={{ dealId: d.id }}
                      className="block bg-card border border-border rounded-2xl p-5 sm:p-6 hover:border-primary/40 hover:shadow-md transition-all"
                    >
                      {/* Header row */}
                      <div className="flex items-start gap-4 pr-8">
                        <span className="size-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0 ring-1 ring-primary/15">
                          <Home className="size-5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="font-display font-bold text-base sm:text-lg text-foreground truncate">
                            {d.address}
                          </div>
                          {(d.city || d.state) && (
                            <div className="text-xs sm:text-sm text-muted-foreground truncate mt-0.5 flex items-center gap-1">
                              <MapPin className="size-3 shrink-0" />
                              {[d.city, d.state].filter(Boolean).join(", ")}
                            </div>
                          )}
                        </div>
                        <div className="hidden sm:flex items-center gap-1.5 shrink-0 text-xs font-medium text-primary/80 group-hover:text-primary transition">
                          Continue <ArrowRight className="size-3.5" />
                        </div>
                      </div>

                      {/* Current-step callout */}
                      <div className="mt-5 flex items-center gap-3 rounded-xl bg-amber-50/60 dark:bg-amber-950/15 border border-amber-200/50 dark:border-amber-800/30 px-3.5 py-2.5">
                        <span className="size-8 rounded-lg bg-white/70 dark:bg-white/10 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0 ring-1 ring-amber-200/60 dark:ring-amber-800/40">
                          <CurrentIcon className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-[10px] font-mono uppercase tracking-widest text-amber-700/80 dark:text-amber-400/80">
                            Step {step} of {LANDOWNER_JOURNEY_STEPS.length} · You're here
                          </div>
                          <div className="text-sm font-display font-semibold text-foreground truncate">
                            {currentMeta.title}
                          </div>
                        </div>
                        <span className="hidden sm:block text-[11px] font-mono text-muted-foreground shrink-0">
                          {pct}%
                        </span>
                      </div>

                      {/* Visual progress tracker */}
                      <ol className="relative mt-5 flex items-start justify-between gap-1 sm:gap-2">
                        {/* Connecting line */}
                        <span
                          aria-hidden
                          className="absolute top-4 left-4 right-4 h-0.5 bg-border rounded-full"
                        />
                        <span
                          aria-hidden
                          className="absolute top-4 left-4 h-0.5 bg-gradient-to-r from-primary to-amber-500 rounded-full transition-all"
                          style={{ width: `calc((100% - 2rem) * ${(step - 1) / (LANDOWNER_JOURNEY_STEPS.length - 1)})` }}
                        />
                        {LANDOWNER_JOURNEY_STEPS.map((s) => {
                          const done = s.n < step;
                          const current = s.n === step;
                          const Icon = s.icon;
                          return (
                            <li
                              key={s.n}
                              className="relative z-10 flex flex-col items-center gap-1.5 flex-1 min-w-0"
                            >
                              <span
                                className={[
                                  "size-8 rounded-full flex items-center justify-center transition-all border-2",
                                  done
                                    ? "bg-primary text-primary-foreground border-primary shadow-sm"
                                    : current
                                    ? "bg-gradient-to-br from-amber-400 to-amber-500 text-white border-amber-500 shadow-md ring-4 ring-amber-200/50 dark:ring-amber-900/40"
                                    : "bg-card text-muted-foreground/60 border-border",
                                ].join(" ")}
                              >
                                {done ? <Check className="size-4" strokeWidth={3} /> : <Icon className="size-3.5" />}
                              </span>
                              <span
                                className={[
                                  "text-[10px] sm:text-[11px] font-medium text-center leading-tight truncate max-w-full px-0.5",
                                  current
                                    ? "text-amber-700 dark:text-amber-400 font-semibold"
                                    : done
                                    ? "text-foreground"
                                    : "text-muted-foreground/70",
                                ].join(" ")}
                              >
                                {s.short}
                              </span>
                            </li>
                          );
                        })}
                      </ol>

                      {/* Footer meta */}
                      <div className="mt-4 pt-3 border-t border-border/60 flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-muted-foreground/70">
                        <span>Started {formatCreated(d.created_at)}</span>
                        {d.zoning_code ? <span className="hidden sm:inline">Zoning · {d.zoning_code}</span> : null}
                      </div>
                    </Link>
                    <button
                      type="button"
                      onClick={(e) => { e.preventDefault(); e.stopPropagation(); setDeleteTarget(d); }}
                      aria-label="Delete property"
                      className="absolute top-4 right-4 size-9 rounded-lg flex items-center justify-center text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="mt-8 text-center">
              <button
                onClick={addProperty}
                className="inline-flex items-center gap-2 text-xs font-display font-bold uppercase tracking-wider px-5 py-2.5 rounded-lg border border-border hover:border-primary/40 hover:text-primary hover:bg-primary/5 transition min-h-[44px]"
              >
                <Plus className="size-3.5" /> Add another property
              </button>
            </div>
          </>
        )}
      </div>
      <DeleteDealDialog deal={deleteTarget} onClose={() => setDeleteTarget(null)} />
    </>
  );
}



/* ---------------- SKELETONS ---------------- */

type DeletedRow = {
  id: string;
  address: string | null;
  city: string | null;
  state: string | null;
  status: string | null;
  decision: string | null;
  strategy: string | null;
  zoning_code: string | null;
  arv_estimate: number | null;
  reason_category: string;
  reason_note: string | null;
  deleted_at: string;
};

function DeletedArchiveView({ rows, isLoading }: { rows: DeletedRow[]; isLoading: boolean }) {
  if (isLoading) return <ListSkeleton />;

  if (rows.length === 0) {
    return (
      <div className="px-4 sm:px-6 lg:px-8 pb-10">
        <div className="bg-card border border-border rounded-2xl px-6 py-16 text-center">
          <Trash2 className="size-8 mx-auto text-muted-foreground mb-3" />
          <h2 className="font-display font-bold text-base mb-1">Nothing deleted</h2>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            When a deal is removed, we keep a record of it here — the address, where it
            was in the pipeline, and why it went away.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="px-4 sm:px-6 lg:px-8 pb-10">
      <div className="bg-card border border-border rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 border-b border-border">
              <tr className="font-display font-bold text-[10px] uppercase tracking-wider text-muted-foreground">
                <th className="px-3 py-3 text-left">Address</th>
                <th className="px-3 py-3 text-left">Location</th>
                <th className="px-3 py-3 text-left">Stage when removed</th>
                <th className="px-3 py-3 text-left">Reason</th>
                <th className="px-3 py-3 text-right">Deleted</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-border last:border-0">
                  <td className="px-3 py-3 font-display font-semibold text-foreground">
                    {r.address ?? "—"}
                  </td>
                  <td className="px-3 py-3 text-muted-foreground">
                    {[r.city, r.state].filter(Boolean).join(", ") || "—"}
                  </td>
                  <td className="px-3 py-3 text-muted-foreground">{r.status ?? "—"}</td>
                  <td className="px-3 py-3">
                    <span className="text-[10px] font-display font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border border-border bg-muted text-muted-foreground">
                      {r.reason_category}
                    </span>
                    {r.reason_note && (
                      <p className="mt-1 text-xs text-muted-foreground">{r.reason_note}</p>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-xs text-muted-foreground">
                    {formatCreated(r.deleted_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function BoardSkeleton() {

  return (
    <div className="px-4 sm:px-6 lg:px-8 pb-10 overflow-x-auto" aria-busy="true" aria-live="polite">
      <div className="flex gap-4 min-w-max">
        {STAGES.map((stage) => (
          <div key={stage} className="w-80 shrink-0 rounded-2xl border border-border bg-muted/30">
            <div className="px-4 pt-4 pb-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className={`block size-2.5 rounded-full ${STAGE_ACCENT[stage]}`} />
                <h3 className="font-display font-bold text-sm tracking-tight text-foreground">{stage}</h3>
              </div>
              <Skeleton className="h-4 w-6 rounded-full" />
            </div>
            <div className="px-3 pb-3 space-y-2.5">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="rounded-xl border border-border bg-card p-3 space-y-2">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                  <div className="flex items-center gap-2 pt-1">
                    <Skeleton className="h-4 w-14 rounded-md" />
                    <Skeleton className="h-4 w-20 rounded-md" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="px-4 sm:px-6 lg:px-8 pb-10" aria-busy="true" aria-live="polite">
      <ul className="divide-y divide-border border border-border rounded-2xl bg-card overflow-hidden">
        {Array.from({ length: 6 }).map((_, i) => (
          <li key={i} className="p-4 flex items-center gap-4">
            <Skeleton className="size-9 rounded-full shrink-0" />
            <div className="flex-1 min-w-0 space-y-2">
              <Skeleton className="h-4 w-56" />
              <Skeleton className="h-3 w-40" />
            </div>
            <Skeleton className="h-5 w-16 rounded-md hidden sm:block" />
            <Skeleton className="h-5 w-20 rounded-md" />
          </li>
        ))}
      </ul>
    </div>
  );
}

function LandownerHomeSkeleton() {
  return (
    <div aria-busy="true" aria-live="polite">
      <div className="rounded-3xl border border-border bg-card/50 px-6 sm:px-8 py-6 sm:py-7 mb-6">
        <div className="flex items-start gap-4">
          <Skeleton className="hidden sm:block size-11 rounded-2xl shrink-0" />
          <div className="flex-1 space-y-2.5">
            <Skeleton className="h-7 w-64" />
            <Skeleton className="h-4 w-80 max-w-full" />
          </div>
        </div>
      </div>
      <div className="mb-4 flex items-center justify-between">
        <Skeleton className="h-3 w-32" />
        <Skeleton className="h-3 w-14" />
      </div>
      <ul className="space-y-4">
        {Array.from({ length: 2 }).map((_, i) => (
          <li key={i} className="bg-card border border-border rounded-2xl p-5 sm:p-6">
            <div className="flex items-start gap-4">
              <Skeleton className="size-11 rounded-xl shrink-0" />
              <div className="flex-1 min-w-0 space-y-2">
                <Skeleton className="h-5 w-56" />
                <Skeleton className="h-3 w-40" />
              </div>
            </div>
            <Skeleton className="h-14 rounded-xl mt-5" />
            <div className="mt-5 flex items-center justify-between gap-2">
              {Array.from({ length: 6 }).map((_, j) => (
                <div key={j} className="flex flex-col items-center gap-1.5 flex-1">
                  <Skeleton className="size-8 rounded-full" />
                  <Skeleton className="h-2.5 w-12" />
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

