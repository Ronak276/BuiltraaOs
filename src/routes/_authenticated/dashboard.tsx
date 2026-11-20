import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { TopBar } from "@/components/app-shell";
import { DocumentUploadModal } from "@/components/document-upload-modal";
import { openForeman } from "@/components/floating-chat";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMemo, useState, useCallback } from "react";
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
import { usePipelineStages } from "@/hooks/use-pipeline-stages";
import { useLiveData } from "@/hooks/use-live-data";
import { ForemanBriefingSection } from "@/components/foreman-briefing";
import { CreateTaskDialog } from "@/components/create-task-dialog";
import { CreateProjectDialog } from "@/components/create-project-dialog";
import { LAUNCH_FLAGS } from "@/lib/feature-flags";
import { isScheduleTaskComplete } from "@/lib/schedule-types";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [{ title: "BuildOS — Dashboard" }] }),
  component: Dashboard,
});


type PipelineStage = string;

type DealRow = {
  id: string;
  address: string;
  city: string | null;
  status: PipelineStage;
  decision: string | null;
  arv_estimate: number | null;
  converted_to_project: boolean | null;
  project_id?: string | null;
  lifecycle?: string | null;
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
type EstimateFinancialRow = {
  id: string;
  status: string;
  project_id: string | null;
  deal_id: string | null;
  tax_pct: number | null;
  margin_pct: number | null;
  estimate_type: string | null;
  params?: unknown;
};
type EstimateItemRow = {
  estimate_id: string;
  quantity: number | null;
  unit_cost: number | null;
  markup_pct: number | null;
};
type ScheduleHealthRow = { schedule_id: string; status: string; end_date: string | null; percent_complete?: number | null };
type OrderRow = { id: string; status: string };
type TaskRow = { id: string; project_id: string; title: string; status: string; due_date: string | null; assignee: string | null; created_at: string };
type ChecklistRow = { id: string; deal_id: string; title: string; done: boolean; stage: number; assignee: string | null; due_date: string | null; created_at: string };
type ScheduleMetaRow = { id: string; title: string; project_id: string | null; estimate_id: string | null; deal_id: string | null };
type ScheduleTaskRow = { id: string; schedule_id: string; name: string; status: string; end_date: string | null; assignee: string | null; created_at: string };

const isUnderConstruction = (project: ProjectRow) => {
  const phase = (project.phase || "").trim().toLowerCase();
  return phase === "construction" || (phase.includes("construction") && !phase.includes("pre"));
};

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


type TaskCategory = "Deal" | "Project" | "Estimate";

type UnifiedTask = {
  id: string;
  source: "task" | "checklist" | "schedule";
  rowId: string;
  title: string;
  contextLabel: string;
  contextKind: TaskCategory;
  contextHref?: { to: string; params: Record<string, string> };
  assignee: string | null;
  created: Date;
  due: Date | null;
};

const daysSince = (iso: string) =>
  Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);

function Dashboard() {
  const navigate = useNavigate();
  const { names: PIPELINE_STAGES } = usePipelineStages();
  const [nudgeDismissed, setNudgeDismissed] = useState(false);
  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [uploadDocModalOpen, setUploadDocModalOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);

  // Everything on the dashboard stays live as data changes elsewhere in the
  // platform. The Foreman daily briefing is excluded — it is generated once a
  // day (or manually) and must not refetch on every row change.
  useLiveData({ exclude: ["foreman-briefing", "foreman-briefings"] });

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
  const isPro = profile?.user_role !== "homeowner";

  const { data: deals = [], isLoading: dealsLoading } = useQuery({
    queryKey: ["deals"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deals")
        .select("id, address, city, status, decision, arv_estimate, converted_to_project, project_id, lifecycle, updated_at, created_at")
        .order("updated_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as DealRow[];
    },
  });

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

  const { data: scheduledProjectIds = [] } = useQuery({
    queryKey: ["schedules-project-ids"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("schedules")
        .select("project_id")
        .not("project_id", "is", null);
      if (error) throw error;
      return [...new Set((data ?? []).map((s) => s.project_id as string))];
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
        .select("id, project_id, title, status, due_date, assignee, created_at")
        .order("due_date", { ascending: true, nullsFirst: false });
      if (error) throw error;
      return (data ?? []).filter((t) => !["done", "complete", "completed"].includes((t.status ?? "").toLowerCase())) as TaskRow[];
    },
  });

  const { data: checklist = [] } = useQuery({
    queryKey: ["dash-checklist"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deal_checklist_items")
        .select("id, deal_id, title, done, stage, assignee, due_date, created_at")
        .eq("done", false)
        .order("created_at", { ascending: true })
        .limit(500);
      if (error) throw error;
      return (data ?? []) as ChecklistRow[];
    },
  });

  // Schedules (used to attribute schedule tasks to a project / estimate / deal)
  const { data: scheduleMeta = [] } = useQuery({
    queryKey: ["dash-schedule-meta"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("schedules")
        .select("id, title, project_id, estimate_id, deal_id");
      if (error) throw error;
      return (data ?? []) as ScheduleMetaRow[];
    },
  });

  // ===== Reporting layer data =====
  const { data: estimateFinancials = [] } = useQuery({
    queryKey: ["dash-estimate-financials"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("estimates")
        .select("id, status, project_id, deal_id, tax_pct, margin_pct, estimate_type, params");
      if (error) throw error;
      return (data ?? []) as EstimateFinancialRow[];
    },
  });

  const { data: estimateItems = [] } = useQuery({
    queryKey: ["dash-estimate-items"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("estimate_items")
        .select("estimate_id, quantity, unit_cost, markup_pct")
        .limit(5000);
      if (error) throw error;
      return (data ?? []) as EstimateItemRow[];
    },
  });

  const { data: allScheduleTasks = [] } = useQuery({
    queryKey: ["dash-schedule-health"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("schedule_tasks")
        .select("schedule_id, status, end_date, percent_complete")
        .limit(10000);
      if (error) throw error;
      return (data ?? []) as ScheduleHealthRow[];
    },
  });


  // Team members available to assign work to (company owner + active/pending members)
  const { data: teamMembers = [] } = useQuery({
    queryKey: ["assignable-team"],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return [] as string[];
      const { data: memberships } = await supabase
        .from("company_members")
        .select("company_id");
      const companyIds = [...new Set((memberships ?? []).map((m) => m.company_id))];
      const names = new Set<string>();
      if (companyIds.length) {
        const { data: peers } = await supabase
          .from("company_members")
          .select("email")
          .in("company_id", companyIds);
        for (const p of peers ?? []) if (p.email) names.add(p.email);
      }
      if (user.email) names.add(user.email);
      return [...names].sort();
    },
  });

  // Consistent lifecycle resolver exactly matching Portfolio (deals.index.tsx)
  const lifecycleOfDeal = useCallback((d: DealRow): string => {
    const raw = (d.lifecycle ?? "pipeline") as string;
    if (["preconstruction", "permitting", "construction", "disposition", "completed"].includes(raw)) {
      return raw;
    }
    // Check converted_to_project / project_id first, exactly matching deals.index.tsx
    if (Boolean(d.converted_to_project) || Boolean(d.project_id)) {
      // Find linked project's actual phase if available
      const linked = projects.find((p) => p.id === d.project_id || (p as any).deal_id === d.id);
      if (linked?.phase?.toLowerCase().includes("construction") && !linked?.phase?.toLowerCase().includes("pre")) {
        return "construction";
      }
      return "preconstruction";
    }
    // Respect explicit pipeline lifecycle if set
    if (d.lifecycle === "pipeline") {
      return "pipeline";
    }
    return "pipeline";
  }, [projects]);

  // Only projects whose lifecycle phase has reached construction belong in
  // this section. A schedule may be created during pre-construction, so it
  // cannot be used as the construction signal by itself.
  const constructionProjects = useMemo(() => {
    const ids = new Set(scheduledProjectIds);
    return projects.filter((p) => ids.has(p.id) && isUnderConstruction(p));
  }, [projects, scheduledProjectIds]);

  // Sibling ARV resolver matching deals.index.tsx
  const resolveDealArv = useCallback(
    (d: DealRow): number => {
      const direct = Number(d.arv_estimate);
      if (direct > 0) return direct;
      if (d.address) {
        const cleanAddr = d.address.trim().toLowerCase();
        const sibling = deals.find(
          (other) =>
            other.id !== d.id &&
            other.address?.trim().toLowerCase() === cleanAddr &&
            Number(other.arv_estimate) > 0,
        );
        if (sibling && Number(sibling.arv_estimate) > 0) {
          return Number(sibling.arv_estimate);
        }
      }
      return 0;
    },
    [deals],
  );

  // ============= KPIs =============
  const kpis = useMemo(() => {
    // Pipeline deals: lifecycle is 'pipeline' and decision is not Pass or Hold
    // Pipeline deals: exactly matching Portfolio Pipeline tab count
    const pipelineDeals = deals.filter((d) => lifecycleOfDeal(d) === "pipeline");
    const activePipelineDeals = pipelineDeals.filter((d) => d.decision !== "Hold" && d.decision !== "Pass");
    const inPipeline = pipelineDeals.length;

    // Ready for Decision: pipeline deals at stage 'Decision' with no decision yet
    const readyForDecision = pipelineDeals.filter((d) => d.status === "Decision" && !d.decision).length;
    
    // Active Projects: all projects that have converted to projects or are in active development phases
    const activeProjectCount = projects.length > 0
      ? projects.length
      : deals.filter((d) => ["preconstruction", "permitting", "construction", "disposition", "completed"].includes(lifecycleOfDeal(d))).length;

    // Strictly under active vertical construction
    const underConstructionCount = constructionProjects.length;

    const openEstimates = estimates.filter((e) => e.status !== "approved" && e.status !== "archived").length;
    const pipelineValue = activePipelineDeals.reduce((s, d) => s + resolveDealArv(d), 0);
    const ordersInProgress = orders.filter((o) => o.status === "in_progress" || o.status === "processing" || o.status === "paid").length;
    return {
      inPipeline,
      readyForDecision,
      activeProjects: activeProjectCount,
      underConstruction: underConstructionCount,
      openEstimates,
      pipelineValue,
      ordersInProgress,
    };
  }, [deals, projects, estimates, orders, lifecycleOfDeal, resolveDealArv]);

  // ============= Reporting metrics =============
  const estimateTotals = useMemo(() => {
    const byEstimate = new Map<string, number>();
    for (const it of estimateItems) {
      const qty = Number(it.quantity) || 0;
      const cost = Number(it.unit_cost) || 0;
      const markup = Number(it.markup_pct) || 0;
      byEstimate.set(
        it.estimate_id,
        (byEstimate.get(it.estimate_id) ?? 0) + qty * cost * (1 + markup / 100),
      );
    }
    const totals = new Map<string, number>();
    for (const e of estimateFinancials) {
      const markedUp = byEstimate.get(e.id) ?? 0;
      if (markedUp === 0 && e.params) {
        const p = e.params as Record<string, unknown>;
        const fallback = Number(p.total_cost || p.totalCost || p.grand_total || p.grandTotal || p.build_cost || 0);
        if (fallback > 0) {
          totals.set(e.id, fallback);
          continue;
        }
      }
      const tax = markedUp * ((Number(e.tax_pct) || 0) / 100);
      const margin = (markedUp + tax) * ((Number(e.margin_pct) || 0) / 100);
      totals.set(e.id, markedUp + tax + margin);
    }
    return totals;
  }, [estimateItems, estimateFinancials]);

  const constructionValue = useMemo(() => {
    const constructionIds = new Set(constructionProjects.map((p) => p.id));
    let underConstruction = 0;
    let preConstruction = 0;
    let estimatesCounted = 0;
    for (const e of estimateFinancials) {
      if (e.status === "archived") continue;
      const total = estimateTotals.get(e.id) ?? 0;
      if (total <= 0) continue;
      estimatesCounted += 1;
      if (e.project_id && constructionIds.has(e.project_id)) underConstruction += total;
      else preConstruction += total;
    }
    return {
      underConstruction,
      preConstruction,
      total: underConstruction + preConstruction,
      estimatesCounted,
    };
  }, [estimateFinancials, estimateTotals, constructionProjects]);

  const scheduleHealth = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const overdueBySchedule = new Map<string, number>();
    const totalBySchedule = new Map<string, number>();
    for (const t of allScheduleTasks) {
      totalBySchedule.set(t.schedule_id, (totalBySchedule.get(t.schedule_id) ?? 0) + 1);
      if (isScheduleTaskComplete(t)) continue;
      if (!t.end_date) continue;
      if (new Date(t.end_date + "T00:00:00") < today) {
        overdueBySchedule.set(t.schedule_id, (overdueBySchedule.get(t.schedule_id) ?? 0) + 1);
      }
    }

    const rows = constructionProjects.map((p) => {
      const scheds = scheduleMeta.filter((s) => s.project_id === p.id);
      const overdue = scheds.reduce((n, s) => n + (overdueBySchedule.get(s.id) ?? 0), 0);
      return { project: p, overdue, behind: overdue > 0 };
    });
    const behind = rows.filter((r) => r.behind);
    return {
      rows,
      behindCount: behind.length,
      onTrackCount: rows.length - behind.length,
      totalOverdueTasks: rows.reduce((n, r) => n + r.overdue, 0),
    };
  }, [allScheduleTasks, constructionProjects, scheduleMeta]);

  const portfolioHealth = useMemo(() => {
    const stalled = deals.filter(
      (d) => daysSince(d.updated_at) > 30 && !(d.status === "Decision" && d.decision != null),
    ).length;
    const decided = deals.filter((d) => d.decision != null);
    const go = decided.filter((d) => (d.decision ?? "").toLowerCase().includes("go")
      && !(d.decision ?? "").toLowerCase().includes("hold")).length;
    const hold = decided.length - go;
    const converted = deals.filter((d) => d.converted_to_project).length;
    const conversionRate = deals.length ? Math.round((converted / deals.length) * 100) : 0;
    const avgAge = deals.length
      ? Math.round(deals.reduce((s, d) => s + daysSince(d.created_at), 0) / deals.length)
      : 0;
    return { stalled, go, hold, decidedCount: decided.length, converted, conversionRate, avgAge };
  }, [deals]);

  // ============= Pipeline grouping =============
  const dealsByStage = useMemo(() => {
    const map = new Map<PipelineStage, DealRow[]>();
    for (const s of PIPELINE_STAGES) map.set(s, []);
    for (const d of deals) map.get(d.status)?.push(d);
    return map;
  }, [deals, PIPELINE_STAGES]);

  // ============= Tasks: merge deal-checklist + project tasks =============
  const dealById = useMemo(() => new Map(deals.map((d) => [d.id, d])), [deals]);
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const allTasks: UnifiedTask[] = useMemo(() => {
    // Only surface checklist items whose deal still exists — a deleted deal's
    // to-dos must disappear from the dashboard immediately.
    const a: UnifiedTask[] = checklist.filter((c) => dealById.has(c.deal_id)).map((c) => {
      const d = dealById.get(c.deal_id);
      return {
        id: `c-${c.id}`,
        source: "checklist" as const,
        rowId: c.id,
        title: c.title,
        contextLabel: d?.address ?? "Deal",
        contextKind: "Deal" as const,
        contextHref: d ? { to: "/deals/$dealId", params: { dealId: d.id } } : undefined,
        assignee: c.assignee,
        created: new Date(c.created_at),
        due: c.due_date ? new Date(c.due_date + "T00:00:00") : null,
      };
    });
    const b: UnifiedTask[] = tasks.filter((t) => projectById.has(t.project_id)).map((t) => {
      const p = projectById.get(t.project_id);
      return {
        id: `t-${t.id}`,
        source: "task" as const,
        rowId: t.id,
        title: t.title,
        contextLabel: p?.name ?? "Project",
        contextKind: "Project" as const,
        contextHref: p ? { to: "/projects/$projectId", params: { projectId: p.id } } : undefined,
        assignee: t.assignee,
        created: new Date(t.created_at),
        due: t.due_date ? new Date(t.due_date + "T00:00:00") : null,
      };
    });
    // NOTE: schedule_tasks are deliberately excluded — they are build-schedule
    // action items owned by their schedule, not portfolio to-dos.
    return [...b, ...a];
  }, [checklist, tasks, dealById, projectById]);

  const newProject = () => setNewProjectOpen(true);

  const newDeal = () => openForeman({ prefill: "Start a new deal — I have a property to feasibility-check." });
  const newEstimate = () => navigate({ to: "/estimates", search: { new: "construction" } });
  const newSchedule = () => navigate({ to: "/schedules", search: { new: "1" } });
  const generateFeasibility = () => openForeman({ prefill: "Generate a feasibility report for one of my deals." });

  const uploadDoc = () => setUploadDocModalOpen(true);
  const createTask = () => setCreateTaskOpen(true);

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
  const isFirstTime = false;

  // ============ Section blocks (rendered in persona order) ============
  const pipelineKpis = (
    <>
      <KpiCard label="Pipeline Deals" value={kpis.inPipeline} icon={Briefcase} to="/deals" />
      <KpiCard label="Ready for Decision" value={kpis.readyForDecision} icon={CheckCircle2} accent to="/deals" />
      {isPro && (
        <KpiCard label="Pipeline Value" value={moneyCompact(kpis.pipelineValue)} icon={DollarSign} mono accent to="/deals" />
      )}
    </>
  );
  const executionKpis = (
    <>
      <KpiCard
        label={kpis.underConstruction > 0 ? "Under Construction" : "Active Projects"}
        value={kpis.underConstruction > 0 ? kpis.underConstruction : kpis.activeProjects}
        icon={Hammer}
        accent
        to="/projects"
      />
      <KpiCard label="Open Tasks" value={allTasks.length} icon={ClipboardList} />
      <KpiCard label="Orders In Progress" value={kpis.ordersInProgress} icon={ShoppingBag} to="/marketplace" />
    </>
  );
  const sharedKpis = (
    <KpiCard label="Open Estimates" value={kpis.openEstimates} icon={FileText} to="/estimates" />
  );

  const reportingSection = (
    <section key="reporting" className="space-y-4">
      <SectionHeader
        title="Portfolio Reporting"
        subtitle="High-level view of where the portfolio sits, what it's worth, and what's slipping."
        cta={{ label: "View portfolio", to: "/deals" }}
      />

      {/* Stage distribution */}
      <div className="bg-card border border-border rounded-2xl p-5 shadow-sm">
        <div className="flex items-baseline justify-between mb-4 gap-3 flex-wrap">
          <h3 className="font-display font-bold text-sm">Deals by Stage</h3>
          <span className="text-[11px] text-muted-foreground">
            {deals.length} {deals.length === 1 ? "deal" : "deals"} tracked
          </span>
        </div>
        {deals.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4">
            No deals yet. Once you add a property, you'll see how many sit in each stage here.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {PIPELINE_STAGES.map((stage) => {
                const list = dealsByStage.get(stage) ?? [];
                const value = list.reduce((s, d) => s + (Number(d.arv_estimate) || 0), 0);
                return (
                  <Link
                    key={stage}
                    to="/deals"
                    className="rounded-xl border border-border/60 bg-background p-3 hover:border-primary/40 hover:shadow-sm transition group"
                  >
                    <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground truncate">
                      {stage}
                    </div>
                    <div className="mt-1 text-2xl font-display font-bold group-hover:text-primary">
                      {list.length}
                    </div>
                    {isPro && (
                      <div className="text-[10px] font-mono text-muted-foreground mt-0.5">
                        {value > 0 ? moneyCompact(value) : "—"}
                      </div>
                    )}
                  </Link>
                );
              })}
            </div>
            {/* Distribution bar */}
            <div className="mt-4 flex h-2 w-full overflow-hidden rounded-full bg-muted">
              {PIPELINE_STAGES.map((stage, i) => {
                const n = (dealsByStage.get(stage) ?? []).length;
                if (!n) return null;
                const pct = (n / Math.max(deals.length, 1)) * 100;
                const tones = ["bg-primary", "bg-accent-amber", "bg-emerald-500", "bg-sky-500", "bg-violet-500", "bg-rose-500"];
                return (
                  <div
                    key={stage}
                    title={`${stage}: ${n}`}
                    style={{ width: `${pct}%` }}
                    className={tones[i % tones.length]}
                  />
                );
              })}
            </div>
          </>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Construction pipeline value */}
        {isPro && (
          <div className="bg-card border border-border rounded-2xl p-5 shadow-sm">
            <div className="flex items-center gap-2 mb-3">
              <DollarSign className="size-4 text-accent-amber" />
              <h3 className="font-display font-bold text-sm">Construction Pipeline Value</h3>
            </div>
            <div className="font-mono text-3xl font-bold tracking-tight">
              {constructionValue.total > 0 ? moneyCompact(constructionValue.total) : "—"}
            </div>
            <p className="text-[11px] text-muted-foreground mt-1">
              Across {constructionValue.estimatesCounted} priced{" "}
              {constructionValue.estimatesCounted === 1 ? "estimate" : "estimates"}.
            </p>
            <div className="mt-4 space-y-2">
              <ReportRow
                label="Under construction"
                value={moneyCompact(constructionValue.underConstruction)}
              />
              <ReportRow
                label="Pre-construction (estimated)"
                value={moneyCompact(constructionValue.preConstruction)}
              />
              <ReportRow
                label="Pipeline ARV (all deals)"
                value={moneyCompact(kpis.pipelineValue)}
              />
            </div>
            {constructionValue.total === 0 && (
              <p className="text-[11px] text-muted-foreground mt-3 leading-relaxed">
                Build an estimate with line items and its value will roll up here.
              </p>
            )}
          </div>
        )}

        {/* Schedule health */}
        <div className="bg-card border border-border rounded-2xl p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-3">
            <Hammer className="size-4 text-primary" />
            <h3 className="font-display font-bold text-sm">Schedule Health</h3>
          </div>
          <div className="flex items-end gap-4">
            <div>
              <div className="font-mono text-3xl font-bold tracking-tight">{scheduleHealth.rows.length}</div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                Under construction
              </div>
            </div>
            <div className="flex gap-2 pb-1">
              <span className="text-[11px] font-mono px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-600">
                {scheduleHealth.onTrackCount} on schedule
              </span>
              <span
                className={`text-[11px] font-mono px-2 py-1 rounded-lg ${
                  scheduleHealth.behindCount > 0
                    ? "bg-red-500/15 text-red-600"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                {scheduleHealth.behindCount} behind
              </span>
            </div>
          </div>
          <div className="mt-4 space-y-1.5">
            {scheduleHealth.rows.slice(0, 5).map((r) => (
              <Link
                key={r.project.id}
                to="/projects/$projectId"
                params={{ projectId: r.project.id }}
                className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background px-3 py-2 hover:border-primary/40 transition group"
              >
                <span className="text-xs truncate group-hover:text-primary">{r.project.name}</span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.5 rounded shrink-0 ${
                    r.behind ? "bg-red-500/15 text-red-600" : "bg-emerald-500/15 text-emerald-600"
                  }`}
                >
                  {r.behind ? `${r.overdue} late` : "On track"}
                </span>
              </Link>
            ))}
            {scheduleHealth.rows.length === 0 && (
              <p className="text-[11px] text-muted-foreground leading-relaxed py-2">
                Nothing under construction yet. Once a project has a schedule, its on-time status shows here.
              </p>
            )}
            {scheduleHealth.rows.length > 5 && (
              <Link
                to="/schedules"
                className="block text-center text-[10px] font-mono uppercase tracking-wider text-primary hover:underline pt-1"
              >
                + {scheduleHealth.rows.length - 5} more
              </Link>
            )}
          </div>
        </div>

        {/* Portfolio health */}
        <div className="bg-card border border-border rounded-2xl p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-3">
            <Compass className="size-4 text-accent-amber" />
            <h3 className="font-display font-bold text-sm">Portfolio Health</h3>
          </div>
          <div className="space-y-2">
            <ReportRow
              label="Stalled deals (no activity 30d+)"
              value={String(portfolioHealth.stalled)}
              tone={portfolioHealth.stalled > 0 ? "warn" : "default"}
            />
            <ReportRow label="Ready for decision" value={String(kpis.readyForDecision)} />
            <ReportRow
              label="Decisions made (GO / HOLD)"
              value={`${portfolioHealth.go} / ${portfolioHealth.hold}`}
            />
            <ReportRow
              label="Deals converted to projects"
              value={`${portfolioHealth.converted} (${portfolioHealth.conversionRate}%)`}
            />
            <ReportRow label="Average deal age" value={`${portfolioHealth.avgAge}d`} />
            <ReportRow
              label="Overdue construction tasks"
              value={String(scheduleHealth.totalOverdueTasks)}
              tone={scheduleHealth.totalOverdueTasks > 0 ? "warn" : "default"}
            />
            <ReportRow label="Orders in progress" value={String(kpis.ordersInProgress)} />
          </div>
        </div>
      </div>
    </section>
  );


  const projectsSection = (
    <section key="projects">
      <SectionHeader
        title="Projects Under Construction"
        subtitle="Projects in the construction phase with a schedule."
        cta={{ label: "View all projects", to: "/projects" }}
      />
      {constructionProjects.length === 0 ? (
        <div className="bg-card border border-dashed border-border rounded-2xl p-10 text-center shadow-sm">
          <Hammer className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-sm text-muted-foreground">
            Projects appear here after they enter construction and have a schedule.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto -mx-2 px-2 pb-2">
          <div className="grid grid-flow-col auto-cols-[minmax(280px,1fr)] gap-4">
            {constructionProjects.slice(0, 8).map((p, i) => (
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
        <TodayTasks tasks={allTasks} team={teamMembers} onCreate={createTask} />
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
  const briefingSection = <ForemanBriefingSection key="briefing" liveOpenItems={allTasks.length} />;

  const orderedSections =
    persona === "builder"
      ? [briefingSection, projectsSection, tasksSection, ...(LAUNCH_FLAGS.PORTFOLIO_ROLLUP ? [reportingSection] : [])]
      : [briefingSection, ...(LAUNCH_FLAGS.PORTFOLIO_ROLLUP ? [reportingSection] : []), tasksSection, projectsSection];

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
              <TodayTasks tasks={allTasks} team={teamMembers} onCreate={createTask} />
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

      <CreateTaskDialog open={createTaskOpen} onOpenChange={setCreateTaskOpen} />
      <CreateProjectDialog open={newProjectOpen} onOpenChange={setNewProjectOpen} />
      <DocumentUploadModal open={uploadDocModalOpen} onOpenChange={setUploadDocModalOpen} />
    </>
  );
}

function ReportRow({ label, value, tone = "default" }: { label: string; value: string; tone?: "default" | "warn" }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/40 pb-1.5 last:border-0 last:pb-0">
      <span className="text-xs text-muted-foreground leading-snug">{label}</span>
      <span
        className={`font-mono text-sm font-semibold shrink-0 ${
          tone === "warn" ? "text-accent-amber" : ""
        }`}
      >
        {value}
      </span>
    </div>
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
  to,
}: {
  label: string;
  value: string | number;
  icon: React.ComponentType<{ className?: string }>;
  accent?: boolean;
  mono?: boolean;
  to?: string;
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

  const content = (
    <div
      className={`bg-card border rounded-2xl p-3.5 sm:p-4 transition min-w-0 h-full flex flex-col justify-between shadow-sm hover:border-primary/40 group ${
        to ? "cursor-pointer hover:shadow-md" : ""
      } ${
        isZero ? "border-border/60 bg-card/60" : "border-border"
      }`}
    >
      <div className="flex items-start justify-between gap-2 mb-3">
        <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground leading-tight break-words min-w-0 group-hover:text-foreground transition-colors">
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

  if (to) {
    return (
      <Link to={to} className="block h-full">
        {content}
      </Link>
    );
  }

  return content;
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
  team,
  onCreate,
}: {
  tasks: UnifiedTask[];
  team: string[];
  onCreate: () => void;
}) {
  const qc = useQueryClient();
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const [filter, setFilter] = useState<"all" | TaskCategory>("all");

  const counts = useMemo(
    () => ({
      all: tasks.length,
      Deal: tasks.filter((t) => t.contextKind === "Deal").length,
      Project: tasks.filter((t) => t.contextKind === "Project").length,
      Estimate: tasks.filter((t) => t.contextKind === "Estimate").length,
    }),
    [tasks],
  );

  const visible = useMemo(
    () => (filter === "all" ? tasks : tasks.filter((t) => t.contextKind === filter)),
    [tasks, filter],
  );

  const assign = async (t: UnifiedTask, value: string) => {
    const assignee = value === "__unassigned" ? null : value;
    const table =
      t.source === "task" ? "tasks" : t.source === "schedule" ? "schedule_tasks" : "deal_checklist_items";
    const { error } = await supabase.from(table).update({ assignee }).eq("id", t.rowId);
    if (error) {
      toast.error("Couldn't update the owner. Please try again.");
      return;
    }
    toast.success(assignee ? `Assigned to ${assignee}` : "Owner cleared");
    qc.invalidateQueries({ queryKey: ["tasks-all"] });
    qc.invalidateQueries({ queryKey: ["dash-checklist"] });
    qc.invalidateQueries({ queryKey: ["dash-schedule-tasks"] });
  };

  const fmtDate = (d: Date) =>
    d.toLocaleDateString(undefined, { month: "short", day: "numeric" });

  const filterTabs: { key: "all" | TaskCategory; label: string }[] = [
    { key: "all", label: "All" },
    { key: "Deal", label: "Deals" },
    { key: "Project", label: "Construction" },
    { key: "Estimate", label: "Estimates" },
  ];


  return (
    <div className="bg-card border border-border rounded-2xl overflow-hidden h-full flex flex-col">
      <div className="p-5 border-b border-border/60 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-display font-bold text-lg flex items-center gap-2">
            <ClipboardList className="size-4 text-primary" /> To-Dos
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Roadmap tasks, DD tests, and project work — with owner, project and due date.
          </p>
        </div>
        <button
          onClick={onCreate}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider"
        >
          <Plus className="size-3.5" /> Create Task
        </button>
      </div>

      <div className="px-5 py-3 border-b border-border/60 flex items-center gap-1.5 flex-wrap">
        {filterTabs.map((tab) => {
          const active = filter === tab.key;
          return (
            <button
              key={tab.key}
              onClick={() => setFilter(tab.key)}
              className={`px-3 py-1.5 rounded-full text-[11px] font-mono uppercase tracking-wider transition border ${
                active
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-muted/40 text-muted-foreground border-transparent hover:bg-muted"
              }`}
            >
              {tab.label} <span className="tabular-nums opacity-70">{counts[tab.key]}</span>
            </button>
          );
        })}
      </div>

      {visible.length === 0 ? (
        <div className="p-10 text-center text-sm text-muted-foreground">
          <Sparkles className="size-6 mx-auto mb-2 text-accent-amber/60" />
          <div className="font-medium text-foreground mb-1">
            {tasks.length === 0 ? "Nothing due right now." : "No to-dos in this category."}
          </div>
          <div className="text-xs leading-relaxed max-w-xs mx-auto">
            Tasks you create on deals, estimates and construction schedules will show up here with their owner and due date.
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto overflow-x-auto max-h-[520px]">
          <table className="w-full text-left text-sm">
            <thead className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground bg-muted/30 sticky top-0 z-10">
              <tr>
                <th className="px-4 sm:px-5 py-2.5 font-medium">Task</th>
                <th className="px-2 sm:px-3 py-2.5 font-medium">Project / Deal</th>
                <th className="px-2 sm:px-3 py-2.5 font-medium">Owner</th>
                <th className="px-2 sm:px-3 py-2.5 font-medium whitespace-nowrap">Created</th>
                <th className="px-2 sm:px-3 py-2.5 font-medium whitespace-nowrap">Due</th>
                <th className="px-4 sm:px-5 py-2.5 font-medium text-right whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {visible.map((t) => {
                const daysOut = t.due
                  ? Math.ceil((t.due.getTime() - today.getTime()) / 86_400_000)
                  : null;
                const tone =
                  daysOut == null ? "bg-muted text-muted-foreground"
                  : daysOut < 0 ? "bg-red-500/15 text-red-600"
                  : daysOut <= 2 ? "bg-accent-amber/15 text-accent-amber"
                  : "bg-emerald-500/10 text-emerald-600";
                const statusLabel =
                  daysOut == null ? "No due date"
                  : daysOut < 0 ? `${Math.abs(daysOut)}d overdue`
                  : daysOut === 0 ? "Due today"
                  : `Due in ${daysOut}d`;
                return (
                  <tr key={t.id} className="hover:bg-muted/30 transition align-middle">
                    <td className="px-4 sm:px-5 py-2.5 max-w-[200px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="size-3.5 rounded-full border-2 border-muted-foreground/30 shrink-0" />
                        <span className="font-medium text-foreground truncate">{t.title}</span>
                      </div>
                    </td>
                    <td className="px-2 sm:px-3 py-2.5 max-w-[140px]">
                      {t.contextHref ? (
                        <Link
                          to={t.contextHref.to}
                          params={t.contextHref.params}
                          className="block truncate text-primary hover:underline text-xs font-medium"
                        >
                          {t.contextLabel}
                        </Link>
                      ) : (
                        <span className="block truncate text-muted-foreground text-xs">{t.contextLabel}</span>
                      )}
                      <span className="text-[9px] font-mono uppercase tracking-wider text-muted-foreground">
                        {t.contextKind}
                      </span>
                    </td>
                    <td className="px-2 sm:px-3 py-2.5">
                      <Select
                        value={t.assignee ?? "__unassigned"}
                        onValueChange={(v) => assign(t, v)}
                      >
                        <SelectTrigger className="h-7 w-[110px] sm:w-[125px] text-xs px-2 truncate bg-background">
                          <SelectValue placeholder="Unassigned" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__unassigned">Unassigned</SelectItem>
                          {team.map((m) => (
                            <SelectItem key={m} value={m}>
                              {m}
                            </SelectItem>
                          ))}
                          {t.assignee && !team.includes(t.assignee) && (
                            <SelectItem value={t.assignee}>{t.assignee}</SelectItem>
                          )}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-2 sm:px-3 py-2.5 text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                      {fmtDate(t.created)}
                    </td>
                    <td className="px-2 sm:px-3 py-2.5 text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                      {t.due ? fmtDate(t.due) : "—"}
                    </td>
                    <td className="px-4 sm:px-5 py-2.5 text-right whitespace-nowrap">
                      <span
                        className={`inline-block text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded ${tone}`}
                      >
                        {statusLabel}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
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
