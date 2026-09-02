import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { TopBar } from "@/components/app-shell";
import { openForeman } from "@/components/floating-chat";
import { DocumentUploadModal } from "@/components/document-upload-modal";
import { Skeleton } from "@/components/ui/skeleton";
import { useMemo, useState, useEffect } from "react";
import { toast } from "sonner";
import {
  Briefcase,
  CheckCircle2,
  Hammer,
  FileText,
  DollarSign,
  ShoppingBag,
  Plus,
  ArrowRight,
  CalendarDays,
  MessagesSquare,
  Calculator,
  Upload as UploadIcon,
  Sparkles,
  ClipboardList,
  Building2,
  MapPin,
  Compass,
  Rocket,
  X,
} from "lucide-react";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [{ title: "BuildOS — Dashboard" }] }),
  component: Dashboard,
});


const PIPELINE_STAGES = ["New", "Feasibility", "Strategy", "Underwriting", "Decision"] as const;
type PipelineStage = (typeof PIPELINE_STAGES)[number];

type DealRow = {
  id: string;
  address: string;
  city: string | null;
  status: PipelineStage;
  decision: string | null;
  arv_estimate: number | null;
  updated_at: string;
  created_at: string;
};

type ProjectRow = {
  id: string;
  name: string;
  status: string;
  phase: string;
  progress_pct: number;
  budget_allocated: number;
  created_at: string;
  description: string | null;
};

type EstimateRow = { id: string; name: string; status: string; created_at: string };
type OrderRow = { id: string; status: string };
type TaskRow = { id: string; project_id: string; title: string; status: string; due_date: string | null };
type ChecklistRow = { id: string; deal_id: string; title: string; done: boolean; stage: number };

const money = (n: number | null | undefined) =>
  n == null
    ? "—"
    : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

const moneyCompact = (n: number | null | undefined) => {
  if (n == null) return "—";
  if (Math.abs(n) < 10_000) {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);
};


const daysSince = (iso: string) =>
  Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);

function Dashboard() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [nudgeDismissed, setNudgeDismissed] = useState(false);

  const { data: profile } = useQuery({
    queryKey: ["profile-dashboard"],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;
      const { data } = await supabase
        .from("profiles")
        .select("user_role, user_type, full_name, company, onboarding_completed")
        .eq("id", user.id)
        .maybeSingle();
      return data;
    },
  });

  // Coarse spine gates the layout; the finer user_type only sub-segments pros.
  // (No distinct homeowner dashboard layout ships in this repo yet, so
  // homeowners currently receive the default developer-ordered dashboard —
  // flagged in the PR for product confirmation.)
  const persona: "builder" | "developer" =
    profile?.user_role === "pro" && profile?.user_type === "builder_gc"
      ? "builder"
      : "developer";

  // Developer-specific money framing (pipeline value / ARV) is gated to pros.
  // Homeowners on the default dashboard never see it until a dedicated
  // homeowner dashboard ships. Additive gate only.
  const isPro = profile?.user_role === "pro";

  const { data: deals = [], isLoading: dealsLoading } = useQuery({
    queryKey: ["deals"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deals")
        .select("id, address, city, status, decision, arv_estimate, updated_at, created_at")
        .order("updated_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as DealRow[];
    },
  });

  useEffect(() => {
    const channel = supabase
      .channel("deals-dashboard-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "deals" },
        () => {
          void qc.invalidateQueries({ queryKey: ["deals"] });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [qc]);

  const { data: projects = [], isLoading: projectsLoading } = useQuery({
    queryKey: ["projects"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("projects")
        .select("id, name, status, phase, progress_pct, budget_allocated, created_at, description")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as ProjectRow[];
    },
  });

  const { data: estimates = [] } = useQuery({
    queryKey: ["estimates"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("estimates")
        .select("id, name, status, created_at")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as EstimateRow[];
    },
  });

  const { data: orders = [] } = useQuery({
    queryKey: ["orders-all"],
    queryFn: async () => {
      const { data, error } = await supabase.from("orders").select("id, status");
      if (error) throw error;
      return (data ?? []) as OrderRow[];
    },
  });

  const { data: tasks = [] } = useQuery({
    queryKey: ["tasks-all"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tasks")
        .select("id, project_id, title, status, due_date")
        .neq("status", "done")
        .order("due_date", { ascending: true, nullsFirst: false });
      if (error) throw error;
      return (data ?? []) as TaskRow[];
    },
  });

  const { data: checklist = [] } = useQuery({
    queryKey: ["dash-checklist"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deal_checklist_items")
        .select("id, deal_id, title, done, stage")
        .eq("done", false)
        .order("created_at", { ascending: true })
        .limit(80);
      if (error) throw error;
      return (data ?? []) as ChecklistRow[];
    },
  });

  // ============= KPIs =============
  const kpis = useMemo(() => {
    const inPipeline = deals.filter((d) => !(d.status === "Decision" && d.decision != null)).length;
    const readyForDecision = deals.filter((d) => d.status === "Decision" && d.decision == null).length;
    const activeProjects = projects.filter((p) => p.status === "active").length;
    const openEstimates = estimates.filter((e) => e.status !== "approved" && e.status !== "archived").length;
    const pipelineValue = deals.reduce((s, d) => s + (Number(d.arv_estimate) || 0), 0);
    const ordersInProgress = orders.filter((o) => o.status === "in_progress" || o.status === "processing" || o.status === "paid").length;
    return { inPipeline, readyForDecision, activeProjects, openEstimates, pipelineValue, ordersInProgress };
  }, [deals, projects, estimates, orders]);

  // ============= Pipeline grouping =============
  const dealsByStage = useMemo(() => {
    const map = new Map<PipelineStage, DealRow[]>();
    for (const s of PIPELINE_STAGES) map.set(s, []);
    for (const d of deals) map.get(d.status)?.push(d);
    return map;
  }, [deals]);

  // ============= Tasks: merge deal-checklist + project tasks =============
  const dealById = useMemo(() => new Map(deals.map((d) => [d.id, d])), [deals]);
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  type UnifiedTask = {
    id: string;
    title: string;
    contextLabel: string;
    contextHref?: { to: string; params: Record<string, string> };
    due: Date | null;
  };

  const allTasks: UnifiedTask[] = useMemo(() => {
    const a: UnifiedTask[] = checklist.map((c) => {
      const d = dealById.get(c.deal_id);
      return {
        id: `c-${c.id}`,
        title: c.title,
        contextLabel: d?.address ?? "Deal",
        contextHref: d ? { to: "/deals/$dealId", params: { dealId: d.id } } : undefined,
        due: null,
      };
    });
    const b: UnifiedTask[] = tasks.map((t) => {
      const p = projectById.get(t.project_id);
      return {
        id: `t-${t.id}`,
        title: t.title,
        contextLabel: p?.name ?? "Project",
        contextHref: p ? { to: "/projects/$projectId", params: { projectId: p.id } } : undefined,
        due: t.due_date ? new Date(t.due_date + "T00:00:00") : null,
      };
    });
    return [...b, ...a].slice(0, 12);
  }, [checklist, tasks, dealById, projectById]);

  const newProject = async () => {
    const name = window.prompt("Project name?");
    if (!name) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { data } = await supabase.from("projects").insert({ name, owner_id: user.id }).select().single();
    if (data) navigate({ to: "/projects/$projectId", params: { projectId: data.id } });
  };

  const newDeal = () => openForeman({ prefill: "Start a new deal — I have a property to feasibility-check." });
  const newEstimate = () => navigate({ to: "/estimates" });
  const newSchedule = () => toast.message("Open a project to create a schedule");
  const generateFeasibility = () => openForeman({ prefill: "Generate a feasibility report for one of my deals." });

  const [uploadModalOpen, setUploadModalOpen] = useState(false);

  const uploadDoc = () => {
    if (deals.length === 0) {
      toast.message("Add your first property first! Documents attach directly to property vaults.", {
        action: {
          label: "+ Add Property",
          onClick: () => newDeal(),
        },
      });
      return;
    }
    setUploadModalOpen(true);
  };
  const createTask = () => newProject();

  // ============ Setup progress ============
  const setupSteps = useMemo(() => {
    const profileDone = !!(profile?.full_name && profile?.user_type);
    const firstDeal = deals.length > 0;
    const firstFeas = deals.some((d) => d.status !== "New");
    return [
      { label: "Complete your profile", done: profileDone, to: "/settings" },
      { label: "Add your first property", done: firstDeal, action: newDeal },
      { label: "Run a feasibility check", done: firstFeas, action: generateFeasibility },
    ];
  }, [profile, deals]);
  const setupDone = setupSteps.every((s) => s.done);
  const setupPct = Math.round((setupSteps.filter((s) => s.done).length / setupSteps.length) * 100);

  const isBooting = dealsLoading || projectsLoading;
  const isFirstTime = !isBooting && deals.length <= 1;

  // ============ Section blocks (rendered in persona order) ============
  const pipelineKpis = (
    <>
      <KpiCard label="Deals in Pipeline" value={kpis.inPipeline} icon={Briefcase} />
      <KpiCard label="Ready for Decision" value={kpis.readyForDecision} icon={CheckCircle2} accent />
      {isPro && (
        <KpiCard label="Pipeline Value" value={moneyCompact(kpis.pipelineValue)} icon={DollarSign} mono accent />
      )}
    </>
  );
  const executionKpis = (
    <>
      <KpiCard label="Active Projects" value={kpis.activeProjects} icon={Hammer} accent />
      <KpiCard label="Open Tasks" value={tasks.length} icon={ClipboardList} />
      <KpiCard label="Orders In Progress" value={kpis.ordersInProgress} icon={ShoppingBag} />
    </>
  );
  const sharedKpis = (
    <KpiCard label="Open Estimates" value={kpis.openEstimates} icon={FileText} />
  );

  const pipelineSection = (
    <section key="pipeline">
      <SectionHeader
        title="Pipeline Snapshot"
        subtitle="Where every deal sits and what's stalling."
        cta={{ label: "View all deals", to: "/deals" }}
      />
      <div className="overflow-x-auto -mx-2 px-2 pb-2">
        <div className="grid grid-flow-col auto-cols-[minmax(220px,1fr)] gap-3 min-w-full">
          {PIPELINE_STAGES.map((stage) => {
            const list = dealsByStage.get(stage) ?? [];
            const total = list.reduce((s, d) => s + (Number(d.arv_estimate) || 0), 0);
            return (
              <div key={stage} className="bg-card border border-border rounded-2xl overflow-hidden flex flex-col shadow-sm">
                <div className="px-4 pt-4 pb-3 border-b border-border/60">
                  <div className="flex items-center justify-between mb-1.5">
                    <h3 className="font-display font-bold text-sm">{stage}</h3>
                    <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground bg-muted/60 px-1.5 py-0.5 rounded">
                      {list.length}
                    </span>
                  </div>
                  {isPro && <div className="text-[10px] font-mono text-muted-foreground">{money(total)} total</div>}
                </div>
                <div className="p-2 space-y-2 flex-1 min-h-[120px]">
                  {list.slice(0, 3).map((d) => {
                    const age = daysSince(d.updated_at);
                    const ageTone =
                      age > 30 ? "bg-red-500/15 text-red-600"
                      : age > 14 ? "bg-accent-amber/15 text-accent-amber"
                      : "bg-muted text-muted-foreground";
                    return (
                      <Link
                        key={d.id}
                        to="/deals/$dealId"
                        params={{ dealId: d.id }}
                        className="block p-3 rounded-xl border border-border/60 bg-background hover:border-primary/40 hover:shadow-sm transition group"
                      >
                        <div className="text-sm font-medium truncate group-hover:text-primary">{d.address}</div>
                        <div className="mt-1 flex items-center justify-between gap-2">
                          {isPro ? (
                            <span className="font-mono text-xs text-muted-foreground">{money(d.arv_estimate)}</span>
                          ) : (
                            <span />
                          )}
                          <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${ageTone}`}>
                            {age}d
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                  {list.length === 0 && (
                    <div className="text-[11px] text-muted-foreground text-center py-6 px-2 leading-relaxed">
                      No deals in this stage yet. As you move deals through your pipeline, they'll land here.
                    </div>
                  )}
                  {list.length > 3 && (
                    <Link
                      to="/deals"
                      className="block text-center text-[10px] font-mono uppercase tracking-wider text-primary hover:underline pt-1"
                    >
                      + {list.length - 3} more
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );

  const projectsSection = (
    <section key="projects">
      <SectionHeader
        title="Active Projects"
        subtitle="Construction work in motion."
        cta={{ label: "View all projects", to: "/projects" }}
      />
      {projects.length === 0 ? (
        <div className="bg-card border border-dashed border-border rounded-2xl p-10 text-center shadow-sm">
          <Hammer className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-sm text-muted-foreground">
            When a deal goes to construction, it'll show up here as a project.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto -mx-2 px-2 pb-2">
          <div className="grid grid-flow-col auto-cols-[minmax(280px,1fr)] gap-4">
            {projects.slice(0, 8).map((p, i) => (
              <ProjectStripCard key={p.id} project={p} accentIdx={i} />
            ))}
          </div>
        </div>
      )}
    </section>
  );

  const tasksSection = (
    <section key="tasks" className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2">
        <TodayTasks tasks={allTasks} onCreate={createTask} />
      </div>
      <div>
        <QuickCreate
          onDeal={newDeal}
          onProject={newProject}
          onEstimate={newEstimate}
          onSchedule={newSchedule}
          onUpload={uploadDoc}
          onTask={createTask}
        />
      </div>
    </section>
  );

  // Persona ordering: developer leads with pipeline; builder leads with projects+tasks
  const orderedSections =
    persona === "builder"
      ? [projectsSection, tasksSection, pipelineSection]
      : [pipelineSection, tasksSection, projectsSection];

  const orderedKpis =
    persona === "builder" ? (
      <>{executionKpis}{pipelineKpis}{sharedKpis}</>
    ) : (
      <>{pipelineKpis}{executionKpis}{sharedKpis}</>
    );

  return (
    <>
      <TopBar title="Dashboard" />
      <div className="w-full p-4 sm:p-6 lg:p-10 max-w-[1600px] mx-auto space-y-6 sm:space-y-8 min-w-0">
        {/* ============ SETUP NUDGE ============ */}
        {!setupDone && !nudgeDismissed && (
          <SetupNudge
            steps={setupSteps}
            pct={setupPct}
            onDismiss={() => setNudgeDismissed(true)}
          />
        )}

        {/* ============ FIRST-TIME EMPTY STATE / KPIs ============ */}
        {isBooting ? (
          <section
            aria-busy="true"
            aria-live="polite"
            className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3"
          >
            {Array.from({ length: 7 }).map((_, i) => <KpiSkeleton key={i} />)}
          </section>
        ) : isFirstTime ? (
          <FirstTimeHero
            name={profile?.full_name?.split(" ")[0] ?? null}
            onAddProperty={newDeal}
          />
        ) : (
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
            {orderedKpis}
          </section>
        )}

        {/* ============ ORDERED SECTIONS ============ */}
        {isBooting ? (
          <DashboardBodySkeleton />
        ) : isFirstTime ? (
          <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2">
              <TodayTasks tasks={allTasks} onCreate={createTask} />
            </div>
            <div>
              <QuickCreate
                onDeal={newDeal}
                onProject={newProject}
                onEstimate={newEstimate}
                onSchedule={newSchedule}
                
                onUpload={uploadDoc}
                onTask={createTask}
              />
            </div>
          </section>
        ) : (
          orderedSections
        )}
      </div>
      <DocumentUploadModal
        open={uploadModalOpen}
        onOpenChange={setUploadModalOpen}
        dealId={deals.length === 1 ? deals[0]?.id : undefined}
        onSuccess={() => {
          qc.invalidateQueries({ queryKey: ["deals"] });
          qc.invalidateQueries({ queryKey: ["deals-dashboard"] });
        }}
      />
    </>
  );
}

/* ============ SETUP NUDGE ============ */
function SetupNudge({
  steps,
  pct,
  onDismiss,
}: {
  steps: { label: string; done: boolean; to?: string; action?: () => void }[];
  pct: number;
  onDismiss: () => void;
}) {
  return (
    <div className="bg-card border border-border rounded-2xl p-5 shadow-sm relative">
      <button
        onClick={onDismiss}
        aria-label="Dismiss"
        className="absolute top-3 right-3 text-muted-foreground hover:text-foreground"
      >
        <X className="size-4" />
      </button>
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="size-10 grid place-items-center rounded-xl bg-accent-amber/15 text-accent-amber">
            <Rocket className="size-5" />
          </div>
          <div>
            <h3 className="font-display font-bold text-sm">Get started with BuildOS</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              {pct}% complete — finish setup to unlock the full dashboard.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {steps.map((s) => {
            const Inner = (
              <span
                className={`inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider px-2.5 py-1.5 rounded-lg border ${
                  s.done
                    ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/20"
                    : "bg-background text-foreground border-border hover:border-primary/40"
                }`}
              >
                <CheckCircle2 className={`size-3 ${s.done ? "text-emerald-600" : "text-muted-foreground"}`} />
                {s.label}
              </span>
            );
            if (s.done) return <span key={s.label}>{Inner}</span>;
            if (s.to) return <Link key={s.label} to={s.to}>{Inner}</Link>;
            return <button key={s.label} onClick={s.action}>{Inner}</button>;
          })}
        </div>
      </div>
      <div className="mt-4 h-1.5 bg-muted rounded-full overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-primary to-accent-amber transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

/* ============ FIRST-TIME HERO ============ */
function FirstTimeHero({ name, onAddProperty }: { name: string | null; onAddProperty: () => void }) {
  const hints = [
    { icon: MapPin, title: "Add a property", body: "Drop an address — Foreman pulls parcel, zoning, and comps." },
    { icon: Compass, title: "Get feasibility", body: "We tell you what's buildable, what's not, and why." },
    { icon: Building2, title: "See what you can build", body: "Highest & best use, pro-forma, and a path to permitting." },
  ];
  return (
    <section className="bg-card border border-border rounded-3xl p-8 lg:p-10 shadow-sm overflow-hidden relative">
      <div className="absolute inset-0 bg-gradient-to-br from-primary/5 via-transparent to-accent-amber/5 pointer-events-none" />
      <div className="relative">
        <div className="flex items-start justify-between gap-6 flex-wrap">
          <div className="max-w-xl">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest text-accent-amber bg-accent-amber/10 px-2.5 py-1 rounded-full">
              <Sparkles className="size-3" /> Welcome{name ? `, ${name}` : ""}
            </span>
            <h1 className="font-display font-bold text-3xl lg:text-4xl mt-3 text-foreground leading-tight">
              Let's start your first deal.
            </h1>
            <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
              You don't need permits, plans, or a developer mindset.
              Just a property — BuildOS handles the rest.
            </p>
            <div className="mt-6 flex items-center gap-3">
              <button
                onClick={onAddProperty}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-display font-bold uppercase tracking-wider shadow-sm"
              >
                <Plus className="size-4" /> Add a property
              </button>
              <Link
                to="/marketplace"
                className="text-xs font-mono uppercase tracking-widest text-muted-foreground hover:text-primary"
              >
                Browse marketplace →
              </Link>
            </div>
          </div>
          <div className="grid sm:grid-cols-3 gap-3 flex-1 min-w-[280px] max-w-xl">
            {hints.map((h, i) => (
              <div
                key={h.title}
                className="bg-background/60 backdrop-blur border border-border/60 rounded-2xl p-4"
              >
                <div className="flex items-center gap-2 mb-2">
                  <div className="size-7 grid place-items-center rounded-lg bg-primary/10 text-primary">
                    <h.icon className="size-3.5" />
                  </div>
                  <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                    Step {i + 1}
                  </span>
                </div>
                <div className="font-display font-bold text-sm">{h.title}</div>
                <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">{h.body}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ============ KPI CARD ============ */
function KpiCard({
  label,
  value,
  icon: Icon,
  accent,
  mono,
}: {
  label: string;
  value: string | number;
  icon: React.ComponentType<{ className?: string }>;
  accent?: boolean;
  mono?: boolean;
}) {
  const isZero =
    (typeof value === "number" && value === 0) ||
    (typeof value === "string" && (value === "—" || value === "$0"));

  const iconTone = isZero
    ? "bg-muted text-muted-foreground/70"
    : accent
    ? "bg-accent-amber/15 text-accent-amber"
    : "bg-primary/10 text-primary";

  const valueTone = isZero
    ? "text-muted-foreground/60"
    : accent
    ? "text-accent-amber"
    : "text-foreground";

  const valueSize = mono ? "text-lg sm:text-xl xl:text-2xl" : "text-2xl sm:text-3xl";

  return (
    <div
      className={`bg-card border rounded-2xl p-3.5 sm:p-4 transition min-w-0 h-full flex flex-col justify-between shadow-sm hover:border-primary/30 ${
        isZero ? "border-border/60 bg-card/60" : "border-border"
      }`}
    >
      <div className="flex items-start justify-between gap-2 mb-3">
        <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground leading-tight break-words min-w-0">
          {label}
        </span>
        <div className={`size-8 grid place-items-center rounded-lg shrink-0 ${iconTone}`}>
          <Icon className="size-4" />
        </div>
      </div>
      <div
        className={`font-display font-bold truncate leading-none tracking-tight ${valueSize} ${valueTone}`}
      >
        {typeof value === "number"
          ? isZero
            ? "—"
            : String(value).padStart(2, "0")
          : value}
      </div>
      <div className={`text-[10px] font-mono uppercase tracking-wider mt-1.5 ${isZero ? "text-muted-foreground/60" : "text-transparent"} select-none`}>
        {isZero ? "None yet" : "\u00A0"}
      </div>
    </div>
  );
}

/* ============ SECTION HEADER ============ */
function SectionHeader({
  title,
  subtitle,
  cta,
}: {
  title: string;
  subtitle?: string;
  cta?: { label: string; to: string };
}) {
  return (
    <div className="flex items-end justify-between mb-4 gap-4 flex-wrap">
      <div>
        <h2 className="font-display font-bold text-xl text-foreground">{title}</h2>
        {subtitle && <p className="text-sm text-muted-foreground mt-0.5">{subtitle}</p>}
      </div>
      {cta && (
        <Link
          to={cta.to}
          className="text-xs font-mono uppercase tracking-widest text-primary hover:text-accent-amber inline-flex items-center gap-1"
        >
          {cta.label} <ArrowRight className="size-3" />
        </Link>
      )}
    </div>
  );
}

/* ============ TODAY / TASKS ============ */
function TodayTasks({
  tasks,
  onCreate,
}: {
  tasks: { id: string; title: string; contextLabel: string; contextHref?: { to: string; params: Record<string, string> }; due: Date | null }[];
  onCreate: () => void;
}) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [activeDay, setActiveDay] = useState(0);

  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today);
    d.setDate(d.getDate() + i);
    return d;
  });

  return (
    <div className="bg-card border border-border rounded-2xl overflow-hidden h-full flex flex-col">
      <div className="p-5 border-b border-border/60 flex items-center justify-between">
        <div>
          <h2 className="font-display font-bold text-lg flex items-center gap-2">
            <ClipboardList className="size-4 text-primary" /> Today's To-Do
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">Roadmap tasks, DD tests, and project work — all in one queue.</p>
        </div>
        <button
          onClick={onCreate}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider"
        >
          <Plus className="size-3.5" /> Create Task
        </button>
      </div>

      {/* Week date-strip */}
      <div className="px-5 py-3 border-b border-border/60 bg-muted/30">
        <div className="grid grid-cols-7 gap-1.5">
          {days.map((d, i) => {
            const isToday = i === 0;
            const isActive = i === activeDay;
            return (
              <button
                key={i}
                onClick={() => setActiveDay(i)}
                className={`flex flex-col items-center py-2 rounded-lg text-center transition border ${
                  isActive
                    ? "bg-primary text-primary-foreground border-primary shadow-sm"
                    : "bg-card text-foreground border-border/60 hover:border-primary/40"
                }`}
              >
                <span className="text-[9px] font-mono uppercase tracking-widest opacity-80">
                  {d.toLocaleDateString(undefined, { weekday: "short" })}
                </span>
                <span className="text-base font-display font-bold leading-none mt-1">{d.getDate()}</span>
                {isToday && <span className={`mt-1 size-1 rounded-full ${isActive ? "bg-accent-amber" : "bg-primary"}`} />}
              </button>
            );
          })}
        </div>
      </div>

      {/* List */}
      <ul className="flex-1 divide-y divide-border/60 max-h-[420px] overflow-y-auto">
        {tasks.length === 0 ? (
          <li className="p-10 text-center text-sm text-muted-foreground">
            <Sparkles className="size-6 mx-auto mb-2 text-accent-amber/60" />
            <div className="font-medium text-foreground mb-1">Nothing due right now.</div>
            <div className="text-xs leading-relaxed max-w-xs mx-auto">
              Tasks you create on deals and projects will show up here, sorted by day.
            </div>
          </li>
        ) : (
          tasks.map((t) => {
            const daysOut = t.due ? Math.ceil((t.due.getTime() - today.getTime()) / 86_400_000) : null;
            const tone =
              daysOut == null ? "bg-muted text-muted-foreground"
              : daysOut < 0 ? "bg-red-500/15 text-red-600"
              : daysOut <= 2 ? "bg-accent-amber/15 text-accent-amber"
              : "bg-emerald-500/10 text-emerald-600";
            const dueLabel =
              daysOut == null ? "No due date"
              : daysOut < 0 ? `${Math.abs(daysOut)}d overdue`
              : daysOut === 0 ? "Due today"
              : `Due in ${daysOut}d`;
            const Body = (
              <div className="flex items-center gap-3 px-5 py-3 hover:bg-muted/30 transition">
                <div className="size-4 rounded-full border-2 border-muted-foreground/30 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-foreground truncate">{t.title}</div>
                  <div className="text-[11px] font-mono text-muted-foreground truncate">
                    {t.contextLabel}
                  </div>
                </div>
                <span className={`shrink-0 text-[10px] font-mono uppercase tracking-wider px-2 py-1 rounded ${tone}`}>
                  {dueLabel}
                </span>
              </div>
            );
            return (
              <li key={t.id}>
                {t.contextHref ? (
                  <Link to={t.contextHref.to} params={t.contextHref.params} className="block">
                    {Body}
                  </Link>
                ) : (
                  Body
                )}
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}

/* ============ QUICK CREATE ============ */
function QuickCreate({
  onDeal,
  onProject,
  onEstimate,
  onSchedule,
  onUpload,
  onTask,
}: {
  onDeal: () => void;
  onProject: () => void;
  onEstimate: () => void;
  onSchedule: () => void;
  
  onUpload: () => void;
  onTask: () => void;
}) {
  const tiles: { label: string; icon: React.ComponentType<{ className?: string }>; onClick: () => void; accent?: boolean }[] = [
    { label: "New Deal", icon: MessagesSquare, onClick: onDeal, accent: true },
    { label: "New Estimate", icon: Calculator, onClick: onEstimate },
    { label: "New Schedule", icon: CalendarDays, onClick: onSchedule },
    
    { label: "Upload Document", icon: UploadIcon, onClick: onUpload },
    { label: "Create Task", icon: Plus, onClick: onTask },
  ];

  return (
    <div className="bg-card border border-border rounded-2xl p-5 h-full">
      <h2 className="font-display font-bold text-lg flex items-center gap-2">
        <Sparkles className="size-4 text-accent-amber" /> Quick Create
      </h2>
      <p className="text-xs text-muted-foreground mt-0.5 mb-4">Jump straight into the things you start most.</p>
      <div className="grid grid-cols-2 gap-2.5">
        {tiles.map((t) => (
          <button
            key={t.label}
            onClick={t.onClick}
            className={`group flex flex-col items-start gap-3 p-4 rounded-xl border text-left transition ${
              t.accent
                ? "border-accent-amber/30 bg-accent-amber/5 hover:bg-accent-amber/10"
                : "border-border bg-background hover:border-primary/40 hover:bg-muted/40"
            }`}
          >
            <div className={`size-9 grid place-items-center rounded-lg ${t.accent ? "bg-accent-amber/15 text-accent-amber" : "bg-primary/10 text-primary"} group-hover:scale-110 transition-transform`}>
              <t.icon className="size-4" />
            </div>
            <span className="text-sm font-display font-bold text-foreground">{t.label}</span>
          </button>
        ))}
      </div>
      <button
        onClick={onProject}
        className="mt-3 w-full text-[10px] font-mono uppercase tracking-widest text-muted-foreground hover:text-primary py-2"
      >
        + New Project
      </button>
    </div>
  );
}

/* ============ PROJECT STRIP CARD ============ */
function ProjectStripCard({ project, accentIdx }: { project: ProjectRow; accentIdx: number }) {
  const accents = ["bg-primary", "bg-accent-amber", "bg-emerald-500", "bg-sky-500", "bg-violet-500"];
  const accent = accents[accentIdx % accents.length];
  const statusTone =
    project.status === "active" ? "bg-emerald-500/15 text-emerald-600"
    : project.status === "on_hold" ? "bg-accent-amber/15 text-accent-amber"
    : "bg-muted text-muted-foreground";

  return (
    <Link
      to="/projects/$projectId"
      params={{ projectId: project.id }}
      className="block bg-card border border-border rounded-2xl overflow-hidden hover:shadow-md hover:border-primary/40 transition group"
    >
      <div className={`h-1.5 ${accent}`} />
      <div className="p-5">
        <div className="flex items-start gap-3">
          <div className="size-10 rounded-xl bg-muted grid place-items-center shrink-0">
            <Building2 className="size-4 text-muted-foreground" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-display font-bold text-sm truncate group-hover:text-primary">{project.name}</div>
            <div className="text-[11px] text-muted-foreground truncate mt-0.5">{project.description ?? "—"}</div>
          </div>
        </div>
        <div className="mt-4 flex items-center gap-2 flex-wrap">
          <span className="text-[10px] font-mono uppercase tracking-wider bg-muted/60 text-foreground/80 px-2 py-0.5 rounded">
            {project.phase}
          </span>
          <span className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded ${statusTone}`}>
            {project.status.replace(/_/g, " ")}
          </span>
        </div>
        <div className="mt-4">
          <div className="flex items-center justify-between text-[10px] font-mono text-muted-foreground mb-1.5">
            <span>Progress</span>
            <span className="font-bold text-foreground">{project.progress_pct}%</span>
          </div>
          <div className="h-1.5 bg-muted rounded-full overflow-hidden">
            <div className={`h-full ${accent} transition-all`} style={{ width: `${project.progress_pct}%` }} />
          </div>
        </div>
      </div>
    </Link>
  );
}

/* ============ SKELETONS ============ */

function KpiSkeleton() {
  return (
    <div className="bg-card border border-border/60 rounded-2xl p-3.5 sm:p-4 h-full flex flex-col justify-between shadow-sm min-w-0">
      <div className="flex items-start justify-between gap-2 mb-3">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="size-8 rounded-lg shrink-0" />
      </div>
      <Skeleton className="h-8 w-16" />
      <Skeleton className="mt-1.5 h-3 w-12" />
    </div>
  );
}

function PipelineColumnSkeleton() {
  return (
    <div className="bg-card border border-border rounded-2xl overflow-hidden flex flex-col shadow-sm">
      <div className="px-4 pt-4 pb-3 border-b border-border/60 space-y-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-3 w-16" />
      </div>
      <div className="p-2 space-y-2 flex-1 min-h-[120px]">
        {Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className="p-3 rounded-xl border border-border/60 bg-background space-y-2">
            <Skeleton className="h-3.5 w-3/4" />
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-3 w-14" />
              <Skeleton className="h-3 w-8" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ProjectStripSkeleton() {
  return (
    <div className="bg-card border border-border rounded-2xl overflow-hidden">
      <Skeleton className="h-1.5 w-full rounded-none" />
      <div className="p-5 space-y-4">
        <div className="flex items-start gap-3">
          <Skeleton className="size-10 rounded-xl shrink-0" />
          <div className="flex-1 min-w-0 space-y-2">
            <Skeleton className="h-3.5 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-4 w-16 rounded" />
          <Skeleton className="h-4 w-16 rounded" />
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-3 w-8" />
          </div>
          <Skeleton className="h-1.5 w-full rounded-full" />
        </div>
      </div>
    </div>
  );
}

function TasksSkeleton() {
  return (
    <div className="bg-card border border-border rounded-2xl overflow-hidden h-full flex flex-col">
      <div className="p-5 border-b border-border/60 flex items-center justify-between">
        <div className="space-y-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3 w-56" />
        </div>
        <Skeleton className="h-8 w-24 rounded-lg" />
      </div>
      <div className="px-5 py-3 border-b border-border/60 bg-muted/30">
        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: 7 }).map((_, i) => (
            <Skeleton key={i} className="h-12 rounded-lg" />
          ))}
        </div>
      </div>
      <ul className="flex-1 divide-y divide-border/60">
        {Array.from({ length: 4 }).map((_, i) => (
          <li key={i} className="flex items-center gap-3 px-5 py-3">
            <Skeleton className="size-4 rounded-full shrink-0" />
            <div className="flex-1 min-w-0 space-y-2">
              <Skeleton className="h-3.5 w-3/4" />
              <Skeleton className="h-3 w-1/3" />
            </div>
            <Skeleton className="h-4 w-16 rounded" />
          </li>
        ))}
      </ul>
    </div>
  );
}

function QuickCreateSkeleton() {
  return (
    <div className="bg-card border border-border rounded-2xl p-5 h-full">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="mt-2 h-3 w-56" />
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
    </div>
  );
}

function DashboardBodySkeleton() {
  return (
    <div className="space-y-6 sm:space-y-8" aria-busy="true" aria-live="polite">
      <section>
        <div className="mb-4 space-y-2">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-3 w-72" />
        </div>
        <div className="overflow-x-auto -mx-2 px-2 pb-2">
          <div className="grid grid-flow-col auto-cols-[minmax(220px,1fr)] gap-3 min-w-full">
            {Array.from({ length: 5 }).map((_, i) => <PipelineColumnSkeleton key={i} />)}
          </div>
        </div>
      </section>
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2"><TasksSkeleton /></div>
        <div><QuickCreateSkeleton /></div>
      </section>
      <section>
        <div className="mb-4 space-y-2">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-3 w-56" />
        </div>
        <div className="overflow-x-auto -mx-2 px-2 pb-2">
          <div className="grid grid-flow-col auto-cols-[minmax(280px,1fr)] gap-4">
            {Array.from({ length: 3 }).map((_, i) => <ProjectStripSkeleton key={i} />)}
          </div>
        </div>
      </section>
    </div>
  );
}
