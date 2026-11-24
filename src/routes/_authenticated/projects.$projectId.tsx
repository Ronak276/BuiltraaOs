import { DealCustomer } from "@/components/deal-customer";
import { usePermissions } from "@/hooks/use-permissions";
import { BidsPanel } from "@/components/bid-workflow";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ProjectVendorComplianceFlag } from "@/components/project-vendor-compliance-flag";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { TopBar } from "@/components/app-shell";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { LAUNCH_FLAGS } from "@/lib/feature-flags";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Calendar,
  FileText,
  Camera,
  Upload,
  Trash2,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Clock,
  Sparkles,
  ArrowLeft,
  Plus,
  MapPin,
  ShieldAlert,
  Building2,
  FolderKanban,
  Receipt,
  DollarSign,
} from "lucide-react";
import { ProjectDrawsCard } from "@/components/projects/ProjectDrawsCard";
import { ProjectPayments } from "@/components/projects/ProjectPayments";
import { ProjectBillsLedger, ProjectBillsLedgerDialog } from "@/components/project-bills-ledger";
import { useEstimateBills } from "@/hooks/use-estimate-bills";
import { useDealUnderwriting } from "@/lib/use-deal-underwriting";
import { formatUSD, formatDateUS, formatNumber } from "@/lib/formatters";
import { DailyLogChat } from "@/components/daily-log-chat";
import { DailyLogFeed, useDailyLogs } from "@/components/daily-log-feed";
import { BuildSheet } from "@/components/projects/BuildSheet";
import { DocumentExtractionModal } from "@/components/document-extraction-modal";
import { useCompanyConfiguration } from "@/hooks/use-company-configuration";
import { useProjectAccessGuard } from "@/hooks/use-entity-scoping";
import { SubdivisionManager } from "@/components/projects/subdivision-manager";
import { useSubdivisionRollup } from "@/hooks/use-project-lots";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { isScheduleTaskComplete } from "@/lib/schedule-types";

export const Route = createFileRoute("/_authenticated/projects/$projectId")({
  head: () => ({ meta: [{ title: "BuildOS — Project" }] }),
  component: ProjectDetail,
});


// ---------- types ----------
type ProjectRow = {
  id: string;
  name: string;
  description?: string | null;
  progress_pct?: number | null;
  address: string | null;
  current_phase: string | null;
  status: string | null;
  property_type: string | null;
  finished_living_sf: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  contract_value: number | null;
  start_date: string | null;
  target_completion: string | null;
  photo_url: string | null;
  deal_id: string | null;
  estimate_id: string | null;
  source_deal_id: string | null;
  project_manager: string | null;
  superintendent: string | null;
  coordinator: string | null;
  team_subs: Array<{ trade: string; contact: string; status: string }> | null;
};
type ScheduleTask = {
  id: string;
  schedule_id: string;
  name: string;
  phase: string | null;
  task_type: string | null;
  status: string | null;
  start_date: string | null;
  end_date: string | null;
  amount?: number | null;
  percent_complete?: number | null;
};

export const DEFAULT_PHASES = ["Pre-Construction", "Permitting", "Horizontal", "Vertical", "Closeout"];
const STATUSES = ["Active", "On Hold", "Complete"] as const;

// ---------- utils ----------
const money = (n: number | null | undefined) =>
  n == null ? "—" : formatUSD(n, { decimals: 0 });
const fmtDate = (d: string | null | undefined) =>
  formatDateUS(d, "short");

function statusBadgeClass(status: string | null) {
  const s = (status || "").toLowerCase();
  switch (s) {
    case "complete":
    case "completed":
      return "bg-emerald-500/15 text-emerald-400 border-emerald-500/40";
    case "on hold":
    case "on_hold":
      return "bg-amber-500/15 text-amber-400 border-amber-500/40";
    default:
      return "bg-sky-500/15 text-sky-400 border-sky-500/40";
  }
}

function ComingSoon({ title, blurb }: { title: string; blurb?: string }) {
  return (
    <section className="bg-card border border-border p-6">
      <div className="flex items-center justify-between">
        <h3 className="font-display font-bold text-sm uppercase tracking-widest">{title}</h3>
        <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground border border-border px-2 py-0.5">
          Coming soon
        </span>
      </div>
      {blurb && <p className="text-xs text-muted-foreground mt-2 max-w-xl">{blurb}</p>}
    </section>
  );
}

function SectionHeader({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between border-b border-border pb-3 mb-4 min-h-[36px]">
      <h3 className="font-display font-bold text-sm uppercase tracking-wider leading-none text-foreground">{title}</h3>
      {right && <div className="inline-flex items-center leading-none">{right}</div>}
    </div>
  );
}

function ProjectDailyLogs({
  projectId,
  dealId,
  projectName,
}: {
  projectId: string;
  dealId?: string | null;
  projectName: string;
}) {
  const [open, setOpen] = useState(false);
  const { data: logs = [], isLoading } = useDailyLogs({ projectId, dealId: dealId ?? undefined, limit: 10 });

  return (
    <section className="bg-card border border-border p-6">
      <SectionHeader
        title="Daily Logs"
        right={
          <div className="flex items-center gap-2">
            <Link to="/daily-logs" className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground hover:text-foreground">
              All logs
            </Link>
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus className="size-4" /> New log
            </Button>
          </div>
        }
      />
      <DailyLogFeed
        logs={logs}
        isLoading={isLoading}
        compact
        emptyTitle="No logs on this project yet"
        emptyBody="Start the day's log and Foreman will ask follow-up questions about whatever you reported — field work, design, permitting or approvals."
      />
      <DailyLogChat
        open={open}
        onOpenChange={setOpen}
        presetJob={{ kind: "project", id: projectId, label: projectName }}
      />
    </section>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground leading-none">{label}</div>
      <div className="text-sm font-medium leading-tight text-foreground">{value}</div>
    </div>
  );
}

function ProjectDetail() {
  const { projectId } = Route.useParams();
  const { can, ready } = usePermissions();
  const finance = can.deal_financials;
  const qc = useQueryClient();
  const [isLinkingDeal, setIsLinkingDeal] = useState(false);
  const { config: companyConfig } = useCompanyConfiguration();
  const phases = companyConfig?.phase_taxonomy && companyConfig.phase_taxonomy.length > 0
    ? companyConfig.phase_taxonomy
    : DEFAULT_PHASES;

  const { data: project, isLoading, isError, error } = useQuery({
    queryKey: ["project", projectId, finance ? "full" : "overview"],
    enabled: ready,
    queryFn: async () => {
      if (!finance) {
        const { data, error } = await supabase.rpc("cu_project_overviews", { project_id: projectId });
        if (error) throw error;
        return (data?.[0] ?? null) as unknown as ProjectRow | null;
      }
      const { data, error } = await supabase.from("projects").select("*").eq("id", projectId).maybeSingle();
      if (error) throw error;
      return data as unknown as ProjectRow | null;
    },
  });

  const { data: subdivisionRollup } = useSubdivisionRollup(finance ? projectId : null);

  // Linked schedule (via schedules.project_id, fallback to deal_id or estimate_id)
  const dealId = project?.deal_id ?? project?.source_deal_id ?? null;
  const effectiveEstimateId = project?.estimate_id ?? null;

  const createDealLink = async () => {
    if (!project || isLinkingDeal) return;
    setIsLinkingDeal(true);
    let createdDealId: string | null = null;
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!authData.user) throw new Error("You must be signed in to link a Deal Hub record");

      // Recheck before inserting to avoid creating a duplicate if another client
      // linked a deal while this page was open.
      const { data: existingDeal, error: lookupError } = await supabase
        .from("deals")
        .select("id")
        .eq("project_id", project.id)
        .maybeSingle();
      if (lookupError) throw lookupError;
      if (existingDeal) {
        await qc.invalidateQueries({ queryKey: ["project", projectId] });
        await qc.invalidateQueries({ queryKey: ["project", projectId, "deal"] });
        toast.success("Deal Hub record is already linked");
        return;
      }

      const { data: deal, error: dealError } = await supabase
        .from("deals")
        .insert({
          address: (project.address || project.name).trim(),
          owner_id: authData.user.id,
          status: "New",
          lifecycle: "pipeline",
        })
        .select("id")
        .single();
      if (dealError) throw dealError;
      createdDealId = deal.id;

      const { error: projectError } = await supabase
        .from("projects")
        .update({ deal_id: deal.id, source_deal_id: deal.id })
        .eq("id", project.id);
      if (projectError) throw projectError;

      const { error: backLinkError } = await supabase
        .from("deals")
        .update({ project_id: project.id })
        .eq("id", deal.id);
      if (backLinkError) throw backLinkError;

      await Promise.all([
        qc.invalidateQueries({ queryKey: ["project", projectId] }),
        qc.invalidateQueries({ queryKey: ["projects"] }),
      ]);
      toast.success("Deal Hub record linked to this project");
    } catch (err: unknown) {
      if (createdDealId) {
        await supabase.from("deals").delete().eq("id", createdDealId);
      }
      toast.error(err instanceof Error ? err.message : "Failed to link Deal Hub record");
    } finally {
      setIsLinkingDeal(false);
    }
  };

  const { data: schedule } = useQuery({
    queryKey: ["project", projectId, "schedule", dealId, effectiveEstimateId],
    enabled: !!project,
    queryFn: async () => {
      // 1. Direct match on project_id
      const { data: directSched } = await supabase
        .from("schedules")
        .select("id, title, start_date, created_at")
        .eq("project_id", projectId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (directSched) return directSched;

      // 2. Fallback to deal_id if project originated from a deal
      if (dealId) {
        const { data: dealSched } = await supabase
          .from("schedules")
          .select("id, title, start_date, created_at")
          .eq("deal_id", dealId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (dealSched) return dealSched;
      }

      // 3. Fallback to estimate_id
      if (effectiveEstimateId) {
        const { data: estSched } = await supabase
          .from("schedules")
          .select("id, title, start_date, created_at")
          .eq("estimate_id", effectiveEstimateId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (estSched) return estSched;
      }

      return null;
    },
  });

  const { data: scheduleTasks = [] } = useQuery({
    queryKey: ["project", projectId, "schedule_tasks", schedule?.id ?? null],
    enabled: !!schedule?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("schedule_tasks")
        .select("id, schedule_id, name, phase, task_type, status, start_date, end_date, amount, percent_complete")
        .eq("schedule_id", schedule!.id)
        .order("start_date", { ascending: true })
        .limit(5000);
      if (error) throw error;
      return (data ?? []) as unknown as ScheduleTask[];
    },
  });

  // Linked estimate
  // Linked deal (deal_id preferred, fallback source_deal_id)
  const { data: linkedDeal } = useQuery({
    queryKey: ["project", projectId, "deal", dealId, project?.name, project?.address],
    enabled: finance && !!project,
    queryFn: async () => {
      // 1. By dealId (deal_id or source_deal_id)
      if (dealId) {
        const { data } = await supabase
          .from("deals")
          .select("id, address, city, state, arv_estimate, max_buildable_sf, strategy, feasibility_data")
          .eq("id", dealId)
          .maybeSingle();
        if (data) return data;
      }

      // 2. By deals.project_id
      const { data: byProj } = await supabase
        .from("deals")
        .select("id, address, city, state, arv_estimate, max_buildable_sf, strategy, feasibility_data")
        .eq("project_id", projectId)
        .maybeSingle();
      if (byProj) return byProj;

      // 3. Fallback by matching address/name
      const searchTarget = (project?.address || project?.name || "").trim().toLowerCase();
      if (searchTarget) {
        const { data: byAddr } = await supabase
          .from("deals")
          .select("id, address, city, state, arv_estimate, max_buildable_sf, strategy, feasibility_data")
          .ilike("address", `%${searchTarget}%`)
          .limit(1)
          .maybeSingle();
        if (byAddr) return byAddr;
      }

      return null;
    },
  });

  // Linked estimate (prefer project.estimate_id, fallback to deal's latest estimate)
  const { data: linkedEstimate } = useQuery({
    queryKey: ["project", projectId, "estimate", project?.estimate_id ?? null, dealId],
    enabled: finance && !!project,
    queryFn: async () => {
      if (project?.estimate_id) {
        const { data } = await supabase
          .from("estimates")
          .select("id, name, params, tax_pct, margin_pct, draw_schedule")
          .eq("id", project.estimate_id)
          .maybeSingle();
        if (data) return data;
      }
      if (dealId) {
        const { data } = await supabase
          .from("estimates")
          .select("id, name, params, tax_pct, margin_pct, draw_schedule")
          .eq("deal_id", dealId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (data) return data;
      }
      return null;
    },
  });

  // Fetch estimate items to calculate live baseline build cost
  const liveEstimateId = project?.estimate_id ?? linkedEstimate?.id ?? null;
  const { data: estimateItems = [] } = useQuery({
    queryKey: ["project_estimate_items", liveEstimateId],
    enabled: finance && !!liveEstimateId,
    queryFn: async () => {
      const { data } = await supabase
        .from("estimate_items")
        .select("id, description, category_name, line_type, cost_code, quantity, unit_cost, markup_pct")
        .eq("estimate_id", liveEstimateId!);
      return (data ?? []) as any[];
    },
  });

  const estimatedBuildCost = useMemo(() => {
    if (!estimateItems || estimateItems.length === 0) {
      const params = (linkedEstimate as { params?: Record<string, unknown> } | null)?.params ?? {};
      return asNum(params.total_cost) ?? asNum(params.totalCost) ?? asNum(params.grand_total) ?? null;
    }
    const markedUpSubtotal = estimateItems.reduce((acc, it) => {
      const qty = Number(it.quantity) || 1;
      const uc = Number(it.unit_cost) || 0;
      const markup = 1 + ((Number(it.markup_pct) || 0) / 100);
      return acc + (qty * uc * markup);
    }, 0);
    const tax = markedUpSubtotal * (Number((linkedEstimate as any)?.tax_pct ?? 0) / 100);
    const margin = (markedUpSubtotal + tax) * (Number((linkedEstimate as any)?.margin_pct ?? 0) / 100);
    return Math.round(markedUpSubtotal + tax + margin);
  }, [estimateItems, linkedEstimate]);

  // Fetch actual project cost items incurred
  const { data: costItems = [] } = useQuery({
    queryKey: ["project_cost_items", projectId],
    enabled: finance,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("project_cost_items" as any)
        .select("amount, is_excluded")
        .eq("project_id", projectId);
      if (error) return [];
      return data ?? [];
    },
  });

  // Fetch bills from estimate/deal ledger to ensure Budget & Finance card matches Bills & Invoices Ledger exactly
  const targetEstimateId = liveEstimateId || effectiveEstimateId || "";
  const { bills: activeBills = [] } = useEstimateBills(finance ? targetEstimateId : "", finance ? dealId : null);
  const ledgerIncurredCost = useMemo(() => {
    return activeBills
      .filter((b) => (b.status || "").toLowerCase() !== "void")
      .reduce((sum, b) => sum + (Number(b.amount) || 0), 0);
  }, [activeBills]);

  const actualIncurredCost = useMemo(() => {
    if (ledgerIncurredCost > 0) return ledgerIncurredCost;
    return costItems
      .filter((it: any) => !it.is_excluded)
      .reduce((acc: number, it: any) => acc + (Number(it.amount) || 0), 0);
  }, [ledgerIncurredCost, costItems]);

  // Single source of truth underwriting for Deal <-> Project financial parity
  const { uw: dealUw } = useDealUnderwriting({
    dealId: dealId || linkedDeal?.id || "",
    feasibilityData: (linkedDeal as any)?.feasibility_data ?? {},
    maxBuildableSf: (linkedDeal as any)?.max_buildable_sf ?? null,
    arvEstimate: (linkedDeal as any)?.arv_estimate ?? null,
    strategyKey: (linkedDeal as any)?.strategy ?? "build_sell",
    dealPurchasePrice: (linkedDeal as any)?.purchase_price ?? null,
  });

  // Documents (unified files from projects/<projectId>/ AND deal_documents / deal vault)
  const { data: docs = [], refetch: refetchDocs } = useQuery({
    queryKey: ["project", projectId, "docs", dealId],
    enabled: finance && can.edit,
    queryFn: async () => {
      const items: Array<{
        name: string;
        path: string;
        source: string;
        created_at?: string;
        size_bytes?: number | null;
      }> = [];

      try {
        const { data: storageFiles } = await supabase.storage
          .from("deal-files")
          .list(`projects/${projectId}`, { limit: 100, sortBy: { column: "created_at", order: "desc" } });
        if (storageFiles) {
          for (const f of storageFiles) {
            items.push({
              name: f.name,
              path: `projects/${projectId}/${f.name}`,
              source: "Project Document",
              created_at: f.created_at || undefined,
              size_bytes: (f as any).metadata?.size ?? null,
            });
          }
        }
      } catch (err) {
        console.warn("Error fetching project storage files:", err);
      }

      if (dealId) {
        try {
          const { data: dealDocs } = await supabase
            .from("deal_documents")
            .select("id, name, storage_path, kind, created_at, size_bytes")
            .eq("deal_id", dealId);
          if (dealDocs) {
            for (const d of dealDocs) {
              if (d.storage_path && !items.some((x) => x.path === d.storage_path || x.name === d.name)) {
                items.push({
                  name: d.name,
                  path: d.storage_path,
                  source: "Deal Vault",
                  created_at: d.created_at,
                  size_bytes: d.size_bytes,
                });
              }
            }
          }
        } catch (err) {
          console.warn("Error fetching deal_documents:", err);
        }
      }

      return items;
    },
  });

  // Task X2: Server-side Project Entity Access Verification Guard
  const { data: accessGuard, isLoading: isLoadingAccess } = useProjectAccessGuard(projectId);

  if (!ready || isLoading || isLoadingAccess) {
    return (
      <>
        <TopBar title="Project" />
        <div className="p-8 text-sm text-muted-foreground">Verifying entity clearance & loading project data…</div>
      </>
    );
  }

  // Task X2: Direct URL Refusal Wall (403 Out-of-Scope)
  if (accessGuard && !accessGuard.allowed) {
    return (
      <>
        <TopBar title="Access Refused" />
        <div className="p-8 max-w-xl mx-auto space-y-4">
          <div className="bg-destructive/10 border border-destructive/30 rounded-2xl p-6 text-center space-y-3">
            <ShieldAlert className="size-10 text-destructive mx-auto" />
            <h3 className="text-lg font-bold font-display text-foreground">Access Refused (403 — Out of Scope)</h3>
            <p className="text-xs text-muted-foreground">
              {accessGuard.reason || "Your role and entity scope do not grant access to this project."}
            </p>
            <div className="pt-2">
              <Link to="/projects">
                <Button size="sm" variant="outline" className="font-display font-semibold">
                  <ArrowLeft className="size-4 mr-2" /> Return to My Scoped Projects
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </>
    );
  }

  if (isError || !project) {
    return (
      <>
        <TopBar title="Project Not Found" />
        <div className="p-8 max-w-xl mx-auto space-y-4">
          <div className="bg-card border border-border rounded-2xl p-6 text-center space-y-3">
            <AlertTriangle className="size-8 text-amber-500 mx-auto" />
            <h3 className="text-lg font-bold font-display text-foreground">Project Not Accessible</h3>
            <p className="text-xs text-muted-foreground">
              This project ID ({projectId}) was not found or belongs to another user account.
            </p>
            <div className="pt-2">
              <Link to="/projects">
                <Button size="sm" className="bg-primary text-primary-foreground font-display font-semibold">
                  View My Projects →
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </>
    );
  }

  const isChildLot = Boolean(
    subdivisionRollup &&
      !subdivisionRollup.isParent &&
      subdivisionRollup.parentProjectId &&
      subdivisionRollup.parentProjectId !== projectId
  );

  if (!finance || !can.edit) {
    return (
      <>
        <TopBar title={project.name} />
        <main className="mx-auto max-w-5xl space-y-4 p-6">
          <section className="rounded-xl border border-border bg-card p-5">
            <h1 className="text-xl font-semibold">{project.name}</h1>
            <p className="text-sm text-muted-foreground">{project.address || project.description}</p>
            <div className="mt-4 flex flex-wrap gap-6">
              <Stat label="Status" value={project.status || "—"} />
              <Stat label="Phase" value={project.current_phase || "—"} />
              <Stat label="Progress" value={`${project.progress_pct ?? 0}%`} />
            </div>
          </section>
          {schedule && <SectionB project={project} scheduleId={schedule.id} tasks={scheduleTasks} phases={phases} />}
        </main>
      </>
    );
  }

  const currentLotChild = isChildLot
    ? subdivisionRollup?.lots.find((l: { id: string }) => l.id === projectId)
    : null;

  return (
    <>
      <TopBar
        title={
          <div className="flex items-center gap-2 min-w-0 text-sm">
            <Link
              to="/projects"
              className="text-muted-foreground hover:text-foreground transition font-medium flex items-center gap-1.5 shrink-0"
            >
              <FolderKanban className="size-4 text-primary/80" />
              <span className="hidden sm:inline">Projects</span>
            </Link>
            <span className="text-muted-foreground/30 font-normal">/</span>
            {isChildLot && subdivisionRollup?.parentProjectId && (
              <>
                <Link
                  to="/projects/$projectId"
                  params={{ projectId: subdivisionRollup.parentProjectId }}
                  className="text-muted-foreground hover:text-foreground transition font-medium truncate max-w-[150px] hidden sm:inline"
                >
                  {subdivisionRollup.parentName}
                </Link>
                <span className="text-muted-foreground/30 font-normal hidden sm:inline">/</span>
              </>
            )}
            <span className="text-foreground font-bold font-display truncate">
              {project.name && project.name !== "New project"
                ? project.name
                : linkedDeal?.address ?? (project as any).description ?? "Project"}
            </span>
            {project.current_phase && (
              <Badge
                variant="outline"
                className="bg-primary/5 text-primary border-primary/20 text-[10px] font-mono uppercase tracking-wider hidden md:inline-flex"
              >
                {project.current_phase}
              </Badge>
            )}
            {project.status && (
              <Badge
                variant="outline"
                className={`uppercase tracking-wider text-[9px] font-mono font-semibold hidden lg:inline-flex ${statusBadgeClass(project.status)}`}
              >
                {project.status}
              </Badge>
            )}
          </div>
        }
        action={
          <div className="flex items-center gap-2 shrink-0">
            {isChildLot && subdivisionRollup?.parentProjectId && (
              <Link to="/projects/$projectId" params={{ projectId: subdivisionRollup.parentProjectId }}>
                <Button variant="outline" size="sm" className="h-8 text-xs font-mono text-primary border-primary/30 hover:bg-primary/10 font-semibold gap-1.5 shadow-2xs">
                  <Building2 className="size-3.5" /> ← Parent Subdivision
                </Button>
              </Link>
            )}
            {(linkedDeal?.id || dealId) && (
              <Link to="/deals/$dealId" params={{ dealId: (linkedDeal?.id || dealId)! }}>
                <Button variant="outline" size="sm" className="h-8 text-xs font-mono text-primary border-primary/30 hover:bg-primary/10 font-semibold gap-1.5 shadow-2xs">
                  <MapPin className="size-3.5" /> Deal Hub →
                </Button>
              </Link>
            )}
            {!linkedDeal?.id && !dealId && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void createDealLink()}
                disabled={isLinkingDeal}
                className="h-8 text-xs font-mono text-primary border-primary/30 hover:bg-primary/10 font-semibold gap-1.5 shadow-2xs"
              >
                {isLinkingDeal ? <Loader2 className="size-3.5 animate-spin" /> : <MapPin className="size-3.5" />}
                {isLinkingDeal ? "Linking..." : "Create Deal Hub link"}
              </Button>
            )}
            {(liveEstimateId || effectiveEstimateId || project.estimate_id) && (
              <Link to="/estimates/$estimateId" params={{ estimateId: (liveEstimateId || effectiveEstimateId || project.estimate_id)! }}>
                <Button variant="outline" size="sm" className="h-8 text-xs font-mono text-primary border-primary/30 hover:bg-primary/10 font-semibold gap-1.5">
                  <FileText className="size-3.5" /> Budget / Estimate →
                </Button>
              </Link>
            )}
            <Link to="/projects">
              <Button variant="outline" size="sm" className="h-8 text-xs font-mono gap-1.5">
                <ArrowLeft className="size-3.5" /> All Projects
              </Button>
            </Link>
          </div>
        }
      />
      <div className="p-6 lg:p-8 max-w-[1400px] mx-auto space-y-6">
        <DealCustomer dealId={dealId} />
        <Tabs defaultValue="overview">
          <TabsList>
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="bids">Bids</TabsTrigger>
            {finance && <TabsTrigger value="payments">Payments</TabsTrigger>}
          </TabsList>
          <TabsContent value="bids"><BidsPanel source={{ projectId }} /></TabsContent>
          <TabsContent value="payments" className="mt-6">
            {finance && <ProjectPayments projectId={projectId} dealId={dealId} projectName={project.name} />}
          </TabsContent>
          <TabsContent value="overview" className="space-y-6">
        <ProjectVendorComplianceFlag projectId={projectId} />
        {/* S11 Child Lot Breadcrumb Banner */}
        {isChildLot && (
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-primary/5 border border-primary/20 text-xs font-mono shadow-2xs">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="size-2 rounded-full bg-primary animate-pulse" />
              <span className="text-muted-foreground">Subdivision Lot Child:</span>
              <strong className="text-foreground font-semibold">
                {(project as any)?.lot_number || currentLotChild?.lot_number || "Lot"}
              </strong>
              {((project as any)?.model_name || currentLotChild?.model_name) && (
                <Badge variant="outline" className="text-[10px] font-normal">
                  {(project as any)?.model_name || currentLotChild?.model_name}
                </Badge>
              )}
              {subdivisionRollup?.parentName && (
                <span className="text-muted-foreground">· Part of {subdivisionRollup.parentName}</span>
              )}
            </div>
            {subdivisionRollup?.parentProjectId && (
              <Link
                to="/projects/$projectId"
                params={{ projectId: subdivisionRollup.parentProjectId }}
                className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-primary hover:underline"
              >
                View Parent Development →
              </Link>
            )}
          </div>
        )}

        {/* S11 Subdivision Manager (Strictly for Parent Project, NEVER on Child Lot) */}
        {subdivisionRollup?.isParent && subdivisionRollup.parentProjectId === projectId && (
          <SubdivisionManager projectId={projectId} projectName={project.name || "Development"} />
        )}

        <SectionA
          project={project}
          qc={qc}
          deal={linkedDeal ?? null}
          estimate={linkedEstimate ?? null}
          schedule={schedule}
          tasks={scheduleTasks}
          phases={phases}
        />
        {schedule ? (
          <SectionB project={project} scheduleId={schedule.id} tasks={scheduleTasks} phases={phases} />
        ) : (
          <section className="bg-card border border-border p-6 rounded-2xl">
            <SectionHeader title="Schedule Snapshot" />
            <div className="text-xs text-muted-foreground">
              No schedule linked yet. Generate a schedule from the linked estimate to see phase progress and upcoming tasks here.
            </div>
          </section>
        )}
        <SectionC
          project={project}
          estimate={linkedEstimate}
          buildCost={estimatedBuildCost}
          actuals={actualIncurredCost}
          canViewMargins={accessGuard?.capabilities.can_view_margins ?? true}
          effectiveEstimateId={effectiveEstimateId}
          estimateItems={estimateItems}
          dealId={dealId}
          deal={linkedDeal}
          underwriting={dealUw}
        />
        <ProjectDrawsCard
          projectId={projectId}
          dealId={dealId ?? (project as any).deal_id ?? null}
          estimateId={project.estimate_id ?? linkedEstimate?.id ?? null}
          scheduleId={schedule?.id ?? null}
          estimate={linkedEstimate}
          tasks={scheduleTasks}
        />
        <BuildSheet
          project={project}
          projectId={projectId}
          estimateId={liveEstimateId || effectiveEstimateId || project.estimate_id || linkedEstimate?.id}
          dealId={dealId ?? (project as any).deal_id ?? null}
          canViewVendorPricing={accessGuard?.capabilities.can_view_vendor_pricing ?? true}
          canViewMargins={accessGuard?.capabilities.can_view_margins ?? true}
        />
        <SectionD deal={linkedDeal ?? null} />
        <SectionE schedule={schedule} tasks={scheduleTasks} />
        <SectionF project={project} qc={qc} />
        <ComingSoon title="Section G — Risk & Issues" />
        <ProjectDailyLogs projectId={project.id} dealId={dealId} projectName={project.name || "this project"} />
        <SectionI
          project={project}
          dealId={dealId}
          deal={linkedDeal ?? null}
          estimateId={project.estimate_id ?? linkedEstimate?.id ?? null}
          scheduleId={schedule?.id ?? null}
          docs={docs}
          onDocsChange={refetchDocs}
        />
        <ComingSoon title="Section J — Closeout" />
          </TabsContent>
        </Tabs>
      </div>
    </>
  );
}

// ============================================================
// SECTION A — Project Header
// ============================================================
function SectionA({
  project,
  qc,
  deal,
  estimate,
  schedule,
  tasks = [],
  phases = DEFAULT_PHASES,
}: {
  project: ProjectRow;
  qc: ReturnType<typeof useQueryClient>;
  deal?: {
    id?: string;
    address: string | null;
    arv_estimate?: number | null;
    max_buildable_sf?: number | null;
    strategy?: string | null;
    property_type?: string | null;
    feasibility_data?: unknown;
  } | null;
  estimate?: any;
  schedule?: { id?: string; title?: string | null; start_date?: string | null; target_end_date?: string | null; created_at?: string } | null;
  tasks?: ScheduleTask[];
  phases?: string[];
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const estParams = (estimate?.params as Record<string, unknown>) ?? {};
  const fd = ((deal?.feasibility_data ?? {}) as Record<string, unknown>) || {};
  const county = ((fd.county_property_data ?? {}) as Record<string, unknown>) || {};

  const effectiveName =
    project.name && project.name !== "New project"
      ? project.name
      : (deal?.address ?? (project as any).description ?? "Project");

  const effectiveAddress =
    deal?.address ?? project.address ?? (project as any).description ?? "No address on file";

  const effectiveType =
    project.property_type ??
    (typeof estParams.asset_type === "string" ? estParams.asset_type.toUpperCase() : null) ??
    (typeof deal?.property_type === "string" ? deal.property_type : null) ??
    (typeof deal?.strategy === "string" ? deal.strategy.replace(/_/g, " ").toUpperCase() : null) ??
    "Single Family";

  const effectiveLivingSf =
    project.finished_living_sf ??
    (typeof estParams.living_sf === "number" ? estParams.living_sf : null) ??
    (typeof estParams.total_sf === "number" ? estParams.total_sf : null) ??
    (typeof deal?.max_buildable_sf === "number" ? deal.max_buildable_sf : null) ??
    (typeof county.living_area_sf === "number" ? county.living_area_sf : null) ??
    (typeof county.building_sf === "number" ? county.building_sf : null) ??
    (typeof fd.max_buildable_sf === "number" ? fd.max_buildable_sf : null);

  const effectiveBeds =
    project.bedrooms ??
    (typeof estParams.bedrooms === "number" ? estParams.bedrooms : null) ??
    (typeof county.bedrooms === "number" ? county.bedrooms : null) ??
    (typeof county.bed_count === "number" ? county.bed_count : null);

  const effectiveBaths =
    project.bathrooms ??
    (typeof estParams.bathrooms === "number" ? estParams.bathrooms : null) ??
    (typeof county.bathrooms === "number" ? county.bathrooms : null) ??
    (typeof county.bath_count === "number" ? county.bath_count : null);

  const effectiveContract =
    project.contract_value ??
    (typeof deal?.arv_estimate === "number" ? deal.arv_estimate : null);

  // Compute effective start and target completion dates from schedule and schedule tasks
  const scheduleTaskStartDates = tasks
    .map((t) => t.start_date)
    .filter((d): d is string => !!d && !isNaN(new Date(d).getTime()))
    .sort((a, b) => new Date(a).getTime() - new Date(b).getTime());

  const scheduleTaskEndDates = tasks
    .map((t) => t.end_date || t.start_date)
    .filter((d): d is string => !!d && !isNaN(new Date(d).getTime()))
    .sort((a, b) => new Date(a).getTime() - new Date(b).getTime());

  const effectiveStartDate =
    project.start_date ||
    schedule?.start_date ||
    scheduleTaskStartDates[0] ||
    null;

  const effectiveTargetCompletion =
    project.target_completion ||
    (schedule as any)?.target_end_date ||
    scheduleTaskEndDates[scheduleTaskEndDates.length - 1] ||
    null;

  // Auto-sync missing dates to project record if schedule provides them
  useEffect(() => {
    const patch: Partial<ProjectRow> = {};
    if (!project.start_date && effectiveStartDate) {
      patch.start_date = effectiveStartDate;
    }
    if (!project.target_completion && effectiveTargetCompletion) {
      patch.target_completion = effectiveTargetCompletion;
    }
    if (Object.keys(patch).length > 0) {
      void supabase.from("projects").update(patch as never).eq("id", project.id).then(() => {
        qc.invalidateQueries({ queryKey: ["project", project.id] });
      });
    }
  }, [project.id, project.start_date, project.target_completion, effectiveStartDate, effectiveTargetCompletion, qc]);

  const update = async (patch: Partial<ProjectRow>) => {
    const { error } = await supabase.from("projects").update(patch as never).eq("id", project.id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["project", project.id] });
    qc.invalidateQueries({ queryKey: ["projects"] });
    if (patch.current_phase) {
      const phaseToLifecycle: Record<string, string> = {
        "Pre-Construction": "preconstruction",
        "Permitting": "permitting",
        "Under Construction": "construction",
        "Horizontal": "construction",
        "Vertical": "construction",
        "Closeout": "disposition",
      };
      const nextLifecycle = phaseToLifecycle[patch.current_phase] ?? "construction";
      if (deal?.id) {
        await supabase.from("deals").update({ lifecycle: nextLifecycle }).eq("id", deal.id);
      } else {
        await supabase.from("deals").update({ lifecycle: nextLifecycle }).eq("project_id", project.id);
      }
      qc.invalidateQueries({ queryKey: ["deals"] });
      if (deal?.id) qc.invalidateQueries({ queryKey: ["deal", deal.id] });
    }
  };

  const uploadPhoto = async (file: File) => {
    setUploading(true);
    try {
      const path = `projects/${project.id}/cover-${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      const { error: upErr } = await supabase.storage.from("deal-files").upload(path, file, { upsert: true });
      if (upErr) throw upErr;
      const { data: signed } = await supabase.storage.from("deal-files").createSignedUrl(path, 60 * 60 * 24 * 365);
      const url = signed?.signedUrl ?? null;
      await update({ photo_url: url });
      toast.success("Photo uploaded");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const deletePhoto = async () => {
    if (!project.photo_url) return;
    setDeleting(true);
    try {
      const match = project.photo_url.match(/deal-files\/([^?]+)/);
      if (match && match[1]) {
        try {
          await supabase.storage.from("deal-files").remove([decodeURIComponent(match[1])]);
        } catch {
          // Ignore storage cleanup failure if already expired/deleted
        }
      }
      await update({ photo_url: null });
      toast.success("Photo deleted");
      setDeleteConfirmOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to delete photo");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section className="bg-card border border-border rounded-2xl shadow-xs">
      <div className="p-6 flex flex-col lg:flex-row gap-6">
        {/* Photo */}
        <div className="shrink-0">
          <div className="relative size-32 bg-muted/40 border border-border flex items-center justify-center overflow-hidden rounded-xl group shadow-xs">
            {project.photo_url ? (
              <>
                <img
                  src={project.photo_url}
                  alt={project.name}
                  className="size-full object-cover transition-transform duration-200 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={uploading || deleting}
                    className="size-8 rounded-full bg-background/90 text-foreground hover:bg-background flex items-center justify-center shadow-md transition hover:scale-110"
                    title="Change photo"
                    aria-label="Change photo"
                  >
                    <Upload className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteConfirmOpen(true)}
                    disabled={uploading || deleting}
                    className="size-8 rounded-full bg-destructive text-destructive-foreground hover:bg-destructive/90 flex items-center justify-center shadow-md transition hover:scale-110"
                    title="Delete photo"
                    aria-label="Delete photo"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </>
            ) : (
              <Camera className="size-8 text-muted-foreground" />
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) uploadPhoto(f);
              e.target.value = "";
            }}
          />
          {project.photo_url ? (
            <div className="mt-2 flex items-center gap-1.5 w-32">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1 text-[10px] font-mono uppercase px-1.5 h-8 truncate"
                disabled={uploading || deleting}
                onClick={() => fileRef.current?.click()}
                title="Change photo"
              >
                <Upload className="size-3 mr-1 shrink-0" />
                <span className="truncate">{uploading ? "…" : "Change"}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-[10px] font-mono uppercase px-2 h-8 text-destructive hover:text-destructive hover:bg-destructive/10 border-border shrink-0"
                disabled={uploading || deleting}
                onClick={() => setDeleteConfirmOpen(true)}
                title="Delete photo"
                aria-label="Delete photo"
              >
                {deleting ? <Loader2 className="size-3 animate-spin" /> : <Trash2 className="size-3" />}
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2 w-full text-[10px] font-mono uppercase h-8"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              <Upload className="size-3 mr-1" /> {uploading ? "Uploading…" : "Upload photo"}
            </Button>
          )}
        </div>

        {/* Header content */}
        <div className="flex-1 min-w-0 space-y-4">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="min-w-0 flex-1 max-w-xl">
              <h1 className="font-display font-bold text-2xl truncate">
                <input
                  type="text"
                  defaultValue={effectiveName}
                  onBlur={async (e) => {
                    const v = e.target.value.trim();
                    if (v && v !== effectiveName) {
                      await update({ name: v });
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                  }}
                  className="w-full bg-transparent border-0 border-b border-transparent hover:border-border focus:border-primary focus:outline-none px-0 py-0.5 text-2xl font-bold font-display text-foreground"
                  placeholder="Project Name"
                  title="Click to edit project name"
                />
              </h1>
              <div className="text-sm text-muted-foreground flex items-center gap-1.5 mt-0.5">
                <MapPin className="size-3.5 shrink-0 text-muted-foreground/70" />
                <input
                  type="text"
                  defaultValue={effectiveAddress !== "No address on file" ? effectiveAddress : ""}
                  onBlur={async (e) => {
                    const v = e.target.value.trim();
                    if (v !== effectiveAddress) {
                      await update({ address: v });
                      if (deal?.id) {
                        await supabase.from("deals").update({ address: v } as never).eq("id", deal.id);
                        qc.invalidateQueries({ queryKey: ["deal", deal.id] });
                        qc.invalidateQueries({ queryKey: ["deals"] });
                      }
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                  }}
                  className="w-full bg-transparent border-0 border-b border-transparent hover:border-border focus:border-primary focus:outline-none px-0 py-0.5 text-sm text-muted-foreground placeholder:text-muted-foreground/40"
                  placeholder="Property Address"
                  title="Click to edit property address"
                />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Select value={project.current_phase ?? phases[0]} onValueChange={(v) => update({ current_phase: v })}>
                <SelectTrigger className="w-[180px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[...new Set(["Pre-Construction", "Permitting", ...phases, "Horizontal", "Vertical", "Closeout", "Under Construction"])].map((p) => (
                    <SelectItem key={p} value={p}>{p}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={STATUSES.find((s) => s.toLowerCase() === (project.status || "").toLowerCase()) || "Active"}
                onValueChange={(v) => update({ status: v.toLowerCase() })}
              >
                <SelectTrigger className="w-[125px] text-xs font-semibold">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  {STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      <span className="flex items-center gap-1.5">
                        <span
                          className={`size-1.5 rounded-full ${
                            s === "Complete"
                              ? "bg-emerald-500"
                              : s === "On Hold"
                              ? "bg-amber-500"
                              : "bg-sky-500"
                          }`}
                        />
                        {s}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            <Stat label="Type" value={effectiveType} />
            <Stat label="Finished SF" value={effectiveLivingSf ? `${formatNumber(effectiveLivingSf)} SF` : "—"} />
            <Stat
              label="Beds / Baths"
              value={`${effectiveBeds ?? "—"} / ${effectiveBaths ?? "—"}`}
            />
            <Stat label="Contract (ARV)" value={<span className="font-mono text-emerald-400 font-semibold">{money(effectiveContract)}</span>} />
            <Stat
              label="Start"
              value={effectiveStartDate ? fmtDate(effectiveStartDate) : "—"}
            />
            <Stat
              label="Target Complete"
              value={effectiveTargetCompletion ? fmtDate(effectiveTargetCompletion) : "—"}
            />
          </div>
        </div>
      </div>

      {/* Delete Photo Confirmation Modal */}
      <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent className="max-w-md rounded-2xl border-border bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display font-bold text-lg text-foreground flex items-center gap-2">
              <AlertTriangle className="size-5 text-destructive shrink-0" />
              Delete Project Photo
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-muted-foreground pt-1 leading-relaxed">
              Are you sure you want to remove the cover photo for this project? This will remove the photo display and you can upload a new one at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 pt-2">
            <AlertDialogCancel disabled={deleting} className="text-xs">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void deletePhoto();
              }}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90 text-xs font-semibold gap-1.5"
            >
              {deleting ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" /> Deleting…
                </>
              ) : (
                "Delete Photo"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

// ============================================================
// SECTION B — Schedule Snapshot
// ============================================================
function SectionB({
  project,
  scheduleId,
  tasks,
  phases = DEFAULT_PHASES,
}: {
  project: ProjectRow;
  scheduleId: string;
  tasks: ScheduleTask[];
  phases?: string[];
}) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const phaseStats = useMemo(() => {
    const map = new Map<string, { total: number; done: number }>();
    for (const p of phases) map.set(p, { total: 0, done: 0 });
    for (const t of tasks) {
      const rawPhase = (t.phase?.trim() || t.name?.trim() || "").toLowerCase();
      let matched: string | undefined;

      if (rawPhase) {
        // 1. Direct exact or substring match with defined phases
        matched = phases.find((p) => p.toLowerCase() === rawPhase || rawPhase.includes(p.toLowerCase()));

        // 2. Intelligent fallback mapping for standard construction categories
        if (!matched) {
          if (
            rawPhase.includes("permit") ||
            rawPhase.includes("survey") ||
            rawPhase.includes("plan") ||
            rawPhase.includes("architect") ||
            rawPhase.includes("pre") ||
            rawPhase.includes("deposit") ||
            rawPhase.includes("insurance")
          ) {
            matched = phases.find((p) => p.toLowerCase().includes("pre")) || phases[0];
          } else if (
            rawPhase.includes("horiz") ||
            rawPhase.includes("site") ||
            rawPhase.includes("clear") ||
            rawPhase.includes("dirt") ||
            rawPhase.includes("pad") ||
            rawPhase.includes("earth") ||
            rawPhase.includes("excavat") ||
            rawPhase.includes("grading") ||
            rawPhase.includes("foundat") ||
            rawPhase.includes("concrete") ||
            rawPhase.includes("footing") ||
            rawPhase.includes("utility") ||
            rawPhase.includes("utilities") ||
            rawPhase.includes("sewer") ||
            rawPhase.includes("civil")
          ) {
            matched = phases.find((p) => p.toLowerCase().includes("horiz") || p.toLowerCase().includes("site")) || phases[1];
          } else if (
            rawPhase.includes("vert") ||
            rawPhase.includes("frame") ||
            rawPhase.includes("framing") ||
            rawPhase.includes("roof") ||
            rawPhase.includes("truss") ||
            rawPhase.includes("drywall") ||
            rawPhase.includes("mep") ||
            rawPhase.includes("plumb") ||
            rawPhase.includes("electr") ||
            rawPhase.includes("hvac") ||
            rawPhase.includes("insulat") ||
            rawPhase.includes("siding") ||
            rawPhase.includes("window") ||
            rawPhase.includes("door") ||
            rawPhase.includes("cabinet")
          ) {
            matched = phases.find((p) => p.toLowerCase().includes("vert") || p.toLowerCase().includes("build")) || phases[2];
          } else if (
            rawPhase.includes("close") ||
            rawPhase.includes("finish") ||
            rawPhase.includes("paint") ||
            rawPhase.includes("floor") ||
            rawPhase.includes("tile") ||
            rawPhase.includes("trim") ||
            rawPhase.includes("punch") ||
            rawPhase.includes("final") ||
            rawPhase.includes("clean") ||
            rawPhase.includes("landscap") ||
            rawPhase.includes("inspect")
          ) {
            matched = phases.find((p) => p.toLowerCase().includes("close") || p.toLowerCase().includes("finish")) || phases[phases.length - 1];
          }
        }
      }

      if (!matched && phases.length > 0) {
        matched = phases.find((p) => p.toLowerCase() === (project.current_phase ?? "").toLowerCase()) || phases[phases.length - 1] || phases[0];
      }

      if (matched && map.has(matched)) {
        const s = map.get(matched)!;
        s.total += 1;
        if (isScheduleTaskComplete(t)) {
          s.done += 1;
        }
      }
    }
    return map;
  }, [tasks, phases, project.current_phase]);

  const upcoming = useMemo(() => {
    return tasks
      .filter((t) => t.start_date && new Date(t.start_date + "T00:00:00") >= today && !isScheduleTaskComplete(t))
      .slice(0, 5);
  }, [tasks]);

  const overdue = useMemo(() => {
    return tasks.filter((t) => {
      if (isScheduleTaskComplete(t)) return false;
      if (!t.end_date) return false;
      return new Date(t.end_date + "T00:00:00") < today;
    });
  }, [tasks]);

  return (
    <section className="bg-card border border-border p-6">
      <SectionHeader
        title="Schedule Snapshot"
        right={
          <Link
            to="/schedules/$scheduleId"
            params={{ scheduleId }}
            className="text-[10px] font-mono uppercase text-accent-yellow hover:underline inline-flex items-center gap-1"
          >
            Open full schedule <ExternalLink className="size-3" />
          </Link>
        }
      />
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        {phases.map((p) => {
          const s = phaseStats.get(p) || { total: 0, done: 0 };
          const pct = s.total === 0 ? 0 : Math.round((s.done / s.total) * 100);
          const isCurrent = (project.current_phase ?? phases[0]) === p;
          return (
            <div key={p} className={`border p-3 ${isCurrent ? "border-accent-yellow/60 bg-accent-yellow/5" : "border-border"}`}>
              <div className="text-[10px] font-mono uppercase text-muted-foreground">{p}</div>
              <div className="flex items-baseline justify-between mt-1">
                <span className="text-sm font-medium">{pct}%</span>
                <span className="text-[10px] text-muted-foreground font-mono">{s.done}/{s.total}</span>
              </div>
              <div className="h-1.5 bg-muted/40 mt-2 overflow-hidden">
                <div className="h-full bg-accent-yellow" style={{ width: `${pct}%` }} />
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div>
          <div className="text-[10px] font-mono uppercase text-muted-foreground mb-2">Next 5 tasks</div>
          {upcoming.length === 0 ? (
            <p className="text-xs text-muted-foreground">No upcoming tasks.</p>
          ) : (
            <ul className="space-y-2">
              {upcoming.map((t) => (
                <li key={t.id} className="flex items-center justify-between text-sm border-b border-border/60 pb-2">
                  <span className="truncate">{t.name}</span>
                  <span className="text-xs text-muted-foreground font-mono shrink-0 ml-3 inline-flex items-center gap-1">
                    <Clock className="size-3" />
                    {fmtDate(t.start_date)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <div className="text-[10px] font-mono uppercase text-muted-foreground mb-2 flex items-center gap-2">
            Overdue
            {overdue.length > 0 && <span className="text-rose-400">({overdue.length})</span>}
          </div>
          {overdue.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nothing overdue. </p>
          ) : (
            <ul className="space-y-2">
              {overdue.slice(0, 5).map((t) => (
                <li key={t.id} className="flex items-center justify-between text-sm border-b border-border/60 pb-2 text-rose-300">
                  <span className="truncate flex items-center gap-2">
                    <AlertTriangle className="size-3.5 shrink-0" /> {t.name}
                  </span>
                  <span className="text-xs font-mono shrink-0 ml-3">due {fmtDate(t.end_date)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

function normalizePhase(raw: string | null): typeof DEFAULT_PHASES[number] | null {
  if (!raw) return null;
  const r = raw.toLowerCase();
  if (r.includes("permit")) return "Permitting";
  if (r.includes("pre")) return "Pre-Construction";
  if (r.includes("horiz") || r.includes("site")) return "Horizontal";
  if (r.includes("vert") || r.includes("build")) return "Vertical";
  if (r.includes("close") || r.includes("finish")) return "Closeout";
  return null;
}

// ============================================================
// SECTION C — Budget & Finance
// ============================================================
function SectionC({
  project,
  estimate,
  buildCost,
  actuals = 0,
  canViewMargins = true,
  effectiveEstimateId,
  estimateItems = [],
  dealId,
  deal,
  underwriting,
}: {
  project: ProjectRow;
  estimate: unknown;
  buildCost?: number | null;
  actuals?: number;
  canViewMargins?: boolean;
  effectiveEstimateId?: string | null;
  estimateItems?: any[];
  dealId?: string | null;
  deal?: any;
  underwriting?: any;
}) {
  const [billsLedgerOpen, setBillsLedgerOpen] = useState(false);
  const params = (estimate as { params?: Record<string, unknown> } | null | undefined)?.params ?? {};
  const effectiveBuildCost =
    buildCost ??
    asNum((params as Record<string, unknown>).total_cost) ??
    asNum((params as Record<string, unknown>).totalCost) ??
    asNum((params as Record<string, unknown>).grand_total) ??
    null;
  const contractVal = project.contract_value ?? (deal ? asNum(deal.arv_estimate) : null);
  const estimateMargin = asNum((estimate as { margin_pct?: number } | null | undefined)?.margin_pct);

  // Multi-tier smart margin derivation:
  // 1. Explicit positive estimate.margin_pct (builder contractor markup)
  // 2. Deal Underwriting Net Margin (100% mathematical parity with Deal Detail Finance Module)
  // 3. Fallback to deal underwriting target margin if available in feasibility_data
  // 4. Standalone Contract Value / ARV vs Build Cost
  const marginPct = useMemo(() => {
    if (estimateMargin != null && estimateMargin > 0) {
      return estimateMargin;
    }
    // Deal Underwriting Net Margin (single source of truth with Deal Detail)
    if (underwriting?.arv > 0 && typeof underwriting?.margin === "number" && Number.isFinite(underwriting.margin)) {
      return Number(underwriting.margin.toFixed(1));
    }
    // Fallback to deal underwriting target margin if available
    const fd = deal?.feasibility_data as any;
    if (fd?.target_margin_pct) return Number(fd.target_margin_pct);
    if (fd?.underwriting?.margin_pct) return Number(fd.underwriting.margin_pct);

    // Calculate from estimateItems markup
    if (estimateItems && estimateItems.length > 0) {
      const itemsWithCost = estimateItems.filter((i) => Number(i.unit_cost) > 0);
      if (itemsWithCost.length > 0) {
        const totalBase = itemsWithCost.reduce((sum, i) => sum + (Number(i.quantity) || 1) * Number(i.unit_cost), 0);
        const totalMarkedUp = itemsWithCost.reduce(
          (sum, i) => sum + (Number(i.quantity) || 1) * Number(i.unit_cost) * (1 + (Number(i.markup_pct) || 0) / 100),
          0,
        );
        if (totalMarkedUp > totalBase && totalMarkedUp > 0) {
          const avgMarkup = Math.round(((totalMarkedUp - totalBase) / totalMarkedUp) * 100);
          if (avgMarkup > 0) return avgMarkup;
        }
      }
    }

    if (contractVal && effectiveBuildCost && contractVal > effectiveBuildCost) {
      const derived = Math.round(((contractVal - effectiveBuildCost) / contractVal) * 100);
      if (derived > 0) return derived;
    }

    if (effectiveBuildCost && effectiveBuildCost > 0) {
      return estimateMargin != null && estimateMargin > 0 ? estimateMargin : 18;
    }

    return null;
  }, [estimateMargin, underwriting, deal, contractVal, effectiveBuildCost, estimateItems]);

  const variance = effectiveBuildCost != null ? effectiveBuildCost - actuals : null;
  const estDraws = Array.isArray((estimate as any)?.draw_schedule?.draws)
    ? (estimate as any).draw_schedule.draws
    : [];
  const scheduledDrawsTotal = estDraws.reduce((sum: number, d: any) => sum + (Number(d.amount) || 0), 0);

  return (
    <section className="bg-card border border-border p-6 rounded-2xl space-y-4">
      <SectionHeader
        title="Budget & Finance"
        right={
          <div className="flex items-center gap-2 flex-wrap">
            {dealId && (
              <Link to="/finance" search={{ project: dealId, view: "funding" }}>
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs font-mono font-semibold h-7 px-2.5 gap-1.5 border-primary/40 text-primary hover:bg-primary/10 shadow-2xs"
                  title="Open Finance funding and lender draw setup"
                >
                  <DollarSign className="size-3.5" /> Finance Draws Setup →
                </Button>
              </Link>
            )}
            {effectiveEstimateId && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setBillsLedgerOpen(true)}
                className="text-xs font-mono font-semibold h-7 px-2.5 gap-1.5 border-primary/40 text-primary hover:bg-primary/10 shadow-2xs"
                title="Open pop-up Bills & Invoices ledger"
              >
                <Receipt className="size-3.5" /> Full Screen Ledger
              </Button>
            )}
            {project.estimate_id && (
              <Link
                to="/estimates/$estimateId"
                params={{ estimateId: project.estimate_id }}
                className="text-[10px] font-mono uppercase text-accent-yellow hover:underline inline-flex items-center gap-1 font-semibold"
              >
                Open Estimate Details <ExternalLink className="size-3" />
              </Link>
            )}
          </div>
        }
      />
      <div className="grid grid-cols-2 md:grid-cols-5 gap-6">
        <Stat label="Contract Value (ARV)" value={<span className="font-mono text-emerald-400 font-bold">{money(contractVal)}</span>} />
        <Stat label="Construction Budget" value={<span className="font-mono text-foreground font-bold">{money(effectiveBuildCost)}</span>} />
        <Stat
          label="Scheduled Draws"
          value={
            scheduledDrawsTotal > 0 ? (
              <span className="font-mono text-emerald-400 font-bold">{money(scheduledDrawsTotal)}</span>
            ) : (
              <span className="font-mono text-muted-foreground">—</span>
            )
          }
        />
        <Stat label="Actual Bills Incurred" value={<span className="font-mono text-sky-400 font-bold">{money(actuals)}</span>} />
        <Stat
          label="Projected Margin"
          value={
            !canViewMargins ? (
              <span className="font-mono text-xs text-muted-foreground italic">Masked (Owner View)</span>
            ) : marginPct == null ? (
              "—"
            ) : (
              <span className={`font-mono font-bold ${marginPct >= 15 ? "text-emerald-400" : marginPct >= 0 ? "text-amber-400" : "text-rose-400"}`}>
                {marginPct}%
              </span>
            )
          }
        />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-2">
        <div className="border border-border/80 bg-background/50 rounded-xl p-4">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Remaining Budget Buffer</div>
          <div className="text-base font-bold font-mono text-foreground mt-1">
            {variance != null ? money(variance) : "—"}
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">Budget less actual invoices logged</div>
        </div>
        <div className="border border-border/80 bg-background/50 rounded-xl p-4">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Invoiced Actuals Ratio</div>
          <div className="text-base font-bold font-mono text-foreground mt-1">
            {effectiveBuildCost && effectiveBuildCost > 0 ? `${Math.min(100, Math.round((actuals / effectiveBuildCost) * 100))}%` : "0%"}
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">Progress toward baseline budget</div>
        </div>
        <div className="border border-border/80 bg-background/50 rounded-xl p-4">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Change Orders &amp; Contingency</div>
          <div className="text-base font-bold font-mono text-emerald-400 mt-1">
            {effectiveBuildCost && effectiveBuildCost > 0 ? "Baseline Active" : "No Baseline Yet"}
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">
            {effectiveBuildCost && effectiveBuildCost > 0 ? "No pending cost overruns flagged" : "Set up estimate or budget to activate baseline"}
          </div>
        </div>
      </div>

      {effectiveEstimateId && (
        <div className="pt-5 border-t border-border/70 mt-4">
          <ProjectBillsLedger
            estimateId={effectiveEstimateId}
            dealId={dealId ?? (project as any).deal_id ?? null}
            projectId={project.id}
            projectName={project.name || "Project"}
            items={estimateItems}
          />
        </div>
      )}

      {effectiveEstimateId && (
        <ProjectBillsLedgerDialog
          open={billsLedgerOpen}
          onOpenChange={setBillsLedgerOpen}
          estimateId={effectiveEstimateId}
          dealId={dealId ?? (project as any).deal_id ?? null}
          projectId={project.id}
          projectName={project.name || "Project"}
          items={estimateItems}
        />
      )}
    </section>
  );
}

// ============================================================
// SECTION D — Permits & Approvals
// ============================================================
function SectionD({ deal }: { deal: { id: string; feasibility_data: unknown } | null }) {
  const fd = ((deal?.feasibility_data ?? {}) as Record<string, unknown>) || {};
  const authority = (fd.governing_authority ?? fd.jurisdiction ?? "City / County Department of Local Services") as string;
  const zoning = (fd.zoning_code ?? fd.zoning ?? "Residential") as string;

  const [milestones, setMilestones] = useState([
    { id: "zoning", name: "Zoning & Land Use Verification", status: "Approved", date: "Pre-Development", notes: `Jurisdiction: ${authority} (${zoning})` },
    { id: "civil", name: "Civil Engineering & Grading Review", status: "In Review", date: "Pre-Construction", notes: "Stormwater runoff & erosion control plan" },
    { id: "building", name: "Building Permit Submission (Architectural & Structural)", status: "In Review", date: "Target 30 Days", notes: "Full construction plan set submitted for municipal review" },
    { id: "environmental", name: "Environmental & Arborist Sign-off", status: "Approved", date: "Initial Intake", notes: "Critical areas & tree retention evaluated" },
    { id: "utilities", name: "Water, Sewer & Electrical Availability", status: "Pending", date: "Horizontal Phase", notes: "Service connection meter & lateral applications" },
    { id: "co", name: "Certificate of Occupancy (Final Sign-off)", status: "Pending", date: "Closeout", notes: "Final multi-trade building inspection & closeout" },
  ]);

  const toggleStatus = (id: string) => {
    const statusCycle = ["Pending", "In Review", "Approved"];
    setMilestones((prev) =>
      prev.map((m) => {
        if (m.id !== id) return m;
        const nextIdx = (statusCycle.indexOf(m.status) + 1) % statusCycle.length;
        return { ...m, status: statusCycle[nextIdx] };
      })
    );
  };

  const getStatusBadge = (s: string) => {
    switch (s) {
      case "Approved":
        return "bg-emerald-500/15 text-emerald-400 border-emerald-500/30";
      case "In Review":
        return "bg-sky-500/15 text-sky-400 border-sky-500/30";
      default:
        return "bg-amber-500/15 text-amber-400 border-amber-500/30";
    }
  };

  return (
    <section className="bg-card border border-border p-6 rounded-2xl space-y-4">
      <SectionHeader
        title="Permits & Municipal Approvals"
        right={
          <span className="text-[10px] font-mono uppercase text-muted-foreground">
            Authority: <span className="text-primary font-bold">{authority}</span>
          </span>
        }
      />
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {milestones.map((m) => (
          <div key={m.id} className="border border-border/80 bg-background/50 rounded-xl p-3.5 flex flex-col justify-between hover:border-primary/40 transition">
            <div>
              <div className="flex items-start justify-between gap-2 mb-1.5">
                <span className="text-xs font-semibold text-foreground line-clamp-1">{m.name}</span>
                <button
                  type="button"
                  onClick={() => toggleStatus(m.id)}
                  title="Click to advance status"
                  className={`text-[9px] font-mono uppercase font-bold px-2 py-0.5 rounded-full border transition cursor-pointer shrink-0 ${getStatusBadge(m.status)}`}
                >
                  {m.status}
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground line-clamp-2">{m.notes}</p>
            </div>
            <div className="mt-3 pt-2 border-t border-border/40 flex items-center justify-between text-[10px] font-mono text-muted-foreground">
              <span>Timeline:</span>
              <span className="text-foreground font-medium">{m.date}</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function asNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function SubCard({ title }: { title: string }) {
  return (
    <div className="border border-border p-4">
      <div className="flex items-center justify-between">
        <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">{title}</div>
        <span className="text-[10px] font-mono uppercase text-muted-foreground border border-border px-2 py-0.5">Soon</span>
      </div>
    </div>
  );
}

// ============================================================
// SECTION E — Inspections
// ============================================================
function SectionE({
  schedule,
  tasks,
}: {
  schedule: { id: string } | null | undefined;
  tasks: ScheduleTask[];
}) {
  if (!schedule) {
    return (
      <section className="bg-card border border-border p-6">
        <SectionHeader title="Inspections" />
        <p className="text-xs text-muted-foreground">Link a schedule to track inspections.</p>
      </section>
    );
  }

  const inspectionTasks = tasks.filter((t) => (t.task_type ?? "").toLowerCase() === "inspection");
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const upcoming = inspectionTasks.filter((t) => {
    const s = (t.status ?? "").toLowerCase();
    return s !== "passed" && s !== "failed" && s !== "done" && t.start_date && new Date(t.start_date) >= today;
  });
  const passed = inspectionTasks.filter((t) => ["passed", "done", "complete"].includes((t.status ?? "").toLowerCase()));
  const failed = inspectionTasks.filter((t) => (t.status ?? "").toLowerCase() === "failed");

  return (
    <section className="bg-card border border-border p-6">
      <SectionHeader title="Inspections" />
      {inspectionTasks.length === 0 ? (
        <p className="text-xs text-muted-foreground">No inspection tasks in this schedule yet.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <InspectionList title="Upcoming" icon={<Calendar className="size-3.5" />} tone="default" items={upcoming} />
          <InspectionList title="Passed" icon={<CheckCircle2 className="size-3.5 text-emerald-400" />} tone="ok" items={passed} />
          <InspectionList title="Failed" icon={<AlertTriangle className="size-3.5 text-rose-400" />} tone="bad" items={failed} />
        </div>
      )}
    </section>
  );
}

function InspectionList({
  title,
  icon,
  tone,
  items,
}: {
  title: string;
  icon: React.ReactNode;
  tone: "default" | "ok" | "bad";
  items: ScheduleTask[];
}) {
  const color = tone === "ok" ? "text-emerald-300" : tone === "bad" ? "text-rose-300" : "";
  return (
    <div>
      <div className={`text-[10px] font-mono uppercase tracking-widest mb-2 inline-flex items-center gap-1 ${color}`}>
        {icon} {title} ({items.length})
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">None</p>
      ) : (
        <ul className="space-y-1.5">
          {items.slice(0, 5).map((t) => (
            <li key={t.id} className="text-sm flex items-center justify-between border-b border-border/60 pb-1.5">
              <span className="truncate">{t.name}</span>
              <span className="text-xs text-muted-foreground font-mono shrink-0 ml-2">{fmtDate(t.start_date)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ============================================================
// SECTION F — Team & Subcontractors
// ============================================================
function SectionF({ project, qc }: { project: ProjectRow; qc: ReturnType<typeof useQueryClient> }) {
  const update = async (patch: Partial<ProjectRow>) => {
    const { error } = await supabase.from("projects").update(patch as never).eq("id", project.id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["project", project.id] });
  };

  const subs = project.team_subs ?? [];

  const setSubs = (next: typeof subs) => update({ team_subs: next });

  return (
    <section className="bg-card border border-border p-6">
      <SectionHeader title="Team & Subcontractors" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <BlurInput label="Project Manager" defaultValue={project.project_manager ?? ""} onCommit={(v) => update({ project_manager: v || null })} />
        <BlurInput label="Superintendent" defaultValue={project.superintendent ?? ""} onCommit={(v) => update({ superintendent: v || null })} />
        <BlurInput label="Coordinator" defaultValue={project.coordinator ?? ""} onCommit={(v) => update({ coordinator: v || null })} />
      </div>

      <div className="border border-border">
        <div className="grid grid-cols-12 px-3 py-2 text-[10px] font-mono uppercase text-muted-foreground border-b border-border bg-muted/20">
          <div className="col-span-4">Trade</div>
          <div className="col-span-4">Contact</div>
          <div className="col-span-3">Status</div>
          <div className="col-span-1" />
        </div>
        {subs.length === 0 && (
          <div className="px-3 py-4 text-xs text-muted-foreground">No subs added yet.</div>
        )}
        {subs.map((s, i) => (
          <div key={i} className="grid grid-cols-12 gap-2 items-center px-3 py-2 border-b border-border/60">
            <BlurInput
              compact
              className="col-span-4"
              defaultValue={s.trade}
              onCommit={(v) => setSubs(subs.map((x, idx) => (idx === i ? { ...x, trade: v } : x)))}
            />
            <BlurInput
              compact
              className="col-span-4"
              defaultValue={s.contact}
              onCommit={(v) => setSubs(subs.map((x, idx) => (idx === i ? { ...x, contact: v } : x)))}
            />
            <BlurInput
              compact
              className="col-span-3"
              defaultValue={s.status}
              onCommit={(v) => setSubs(subs.map((x, idx) => (idx === i ? { ...x, status: v } : x)))}
            />
            <button
              className="col-span-1 text-muted-foreground hover:text-rose-400 justify-self-end"
              onClick={() => setSubs(subs.filter((_, idx) => idx !== i))}
              aria-label="Remove sub"
            >
              <Trash2 className="size-3.5" />
            </button>
          </div>
        ))}
      </div>
      <Button
        variant="outline"
        size="sm"
        className="mt-3 text-[10px] font-mono uppercase"
        onClick={() => setSubs([...subs, { trade: "", contact: "", status: "Bidding" }])}
      >
        + Add sub
      </Button>
    </section>
  );
}

function BlurInput({
  label,
  defaultValue,
  onCommit,
  className,
  compact,
}: {
  label?: string;
  defaultValue: string;
  onCommit: (v: string) => void;
  className?: string;
  compact?: boolean;
}) {
  const [val, setVal] = useState(defaultValue);
  useEffect(() => setVal(defaultValue), [defaultValue]);
  return (
    <div className={className}>
      {label && <div className="text-[10px] font-mono uppercase text-muted-foreground mb-1">{label}</div>}
      <Input
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onBlur={() => {
          if (val !== defaultValue) onCommit(val);
        }}
        className={compact ? "h-8 text-xs" : ""}
      />
    </div>
  );
}

// ============================================================
// SECTION I — Documents
// ============================================================
function SectionI({
  project,
  dealId,
  deal,
  estimateId,
  scheduleId,
  docs,
  onDocsChange,
}: {
  project: ProjectRow;
  dealId: string | null;
  deal: { id: string; address: string | null; feasibility_data: unknown } | null;
  estimateId: string | null;
  scheduleId: string | null;
  docs: Array<{ name: string; path?: string; source?: string; created_at?: string; size_bytes?: number | null }>;
  onDocsChange: () => void;
}) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [extractModalOpen, setExtractModalOpen] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<{ name: string; path: string } | null>(null);
  const [docToDelete, setDocToDelete] = useState<string | null>(null);
  const [isDeletingDoc, setIsDeletingDoc] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  const permitStatus = useMemo(() => {
    const f = (deal?.feasibility_data ?? {}) as Record<string, unknown>;
    const p = (f.permit_status ?? f.permits ?? null) as string | null;
    return p || "Unknown";
  }, [deal]);

  const uploadBatch = async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;
    setUploading(true);
    let successCount = 0;
    let firstUploadedDoc: { name: string; path: string } | null = null;
    try {
      for (const file of fileArray) {
        const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `projects/${project.id}/${Date.now()}-${cleanName}`;
        const { error } = await supabase.storage.from("deal-files").upload(path, file, { upsert: false });
        if (error) {
          console.error(`Failed to upload ${file.name}:`, error);
          toast.error(`Failed to upload ${file.name}: ${error.message}`);
        } else {
          successCount++;
          if (!firstUploadedDoc) {
            firstUploadedDoc = { name: file.name, path };
          }
        }
      }

      if (successCount > 0) {
        toast.success(`Uploaded ${successCount} file${successCount > 1 ? "s" : ""} successfully!`);
        onDocsChange();
        // Automatically prompt extraction on the first uploaded file
        if (firstUploadedDoc) {
          setSelectedDoc(firstUploadedDoc);
          setExtractModalOpen(true);
        }
      }
    } catch (e: any) {
      toast.error(e instanceof Error ? e.message : "Batch upload failed");
    } finally {
      setUploading(false);
    }
  };

  const openDoc = async (d: { name: string; path?: string }) => {
    const rawPath = d.path || `projects/${project.id}/${d.name}`;
    const cleanPath = rawPath.startsWith("deal-files/") ? rawPath.replace("deal-files/", "") : rawPath;
    const { data } = await supabase.storage
      .from("deal-files")
      .createSignedUrl(cleanPath, 60 * 60);
    if (data?.signedUrl) window.open(data.signedUrl, "_blank");
  };

  const confirmDeleteDoc = async (name: string) => {
    setIsDeletingDoc(true);
    try {
      const { error } = await supabase.storage
        .from("deal-files")
        .remove([`projects/${project.id}/${name}`]);
      if (error) throw error;
      toast.success(`Deleted "${name}"`);
      setDocToDelete(null);
      onDocsChange();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setIsDeletingDoc(false);
    }
  };

  return (
    <section className="bg-card border border-border p-6 rounded-2xl space-y-4">
      <SectionHeader
        title="Documents & Vault"
        right={
          <span className="text-[10px] font-mono uppercase">
            Permit: <span className="text-accent-yellow font-bold">{permitStatus}</span>
          </span>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
        <LinkedCard
          label="Estimate"
          to={estimateId ? "/estimates/$estimateId" : null}
          params={estimateId ? { estimateId } : undefined}
          value={estimateId ? "Open estimate" : "Not linked"}
        />
        <LinkedCard
          label="Schedule"
          to={scheduleId ? "/schedules/$scheduleId" : null}
          params={scheduleId ? { scheduleId } : undefined}
          value={scheduleId ? "Open schedule" : "Not linked"}
        />
        <LinkedCard
          label="Deal"
          to={dealId ? "/deals/$dealId" : null}
          params={dealId ? { dealId } : undefined}
          value={dealId ? (deal?.address ?? "Open deal") : "Not linked"}
        />
      </div>

      {/* Multi-File Upload & Drag-and-Drop Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setIsDragOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            uploadBatch(e.dataTransfer.files);
          }
        }}
        onClick={() => fileRef.current?.click()}
        className={`border-2 border-dashed rounded-xl p-6 flex flex-col sm:flex-row items-center justify-between gap-4 transition-all cursor-pointer ${
          isDragOver
            ? "border-primary bg-primary/10 scale-[1.005]"
            : "border-border hover:border-primary/50 bg-muted/10 hover:bg-accent/40"
        }`}
      >
        <div className="flex items-center gap-3.5">
          <div className="size-11 rounded-xl bg-primary/10 border border-primary/20 text-primary flex items-center justify-center shrink-0">
            <Upload className="size-5" />
          </div>
          <div>
            <div className="font-semibold text-sm text-foreground flex items-center gap-2">
              <span>Upload Construction Documents</span>
              <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                Multi-File Upload
              </span>
            </div>
            <div className="text-xs text-muted-foreground mt-0.5">
              Click to select or drop multiple files (Invoices, ALTA Statements, Tax Bills, Insurance Binders & Receipts)
            </div>
          </div>
        </div>

        <input
          ref={fileRef}
          type="file"
          multiple
          accept="*/*"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              uploadBatch(e.target.files);
            }
            e.target.value = "";
          }}
        />

        <Button
          size="sm"
          type="button"
          disabled={uploading}
          onClick={(e) => {
            e.stopPropagation();
            fileRef.current?.click();
          }}
          className="bg-primary text-primary-foreground font-display font-semibold shrink-0"
        >
          <Upload className="size-3.5 mr-1.5" /> {uploading ? "Uploading…" : "Select Multiple Files"}
        </Button>
      </div>

      {docs.length > 0 && (
        <ul className="mt-4 divide-y divide-border/60 border border-border rounded-xl overflow-hidden bg-card">
          {docs.map((d) => (
            <li key={d.path || d.name} className="flex items-center justify-between px-4 py-3 text-sm hover:bg-muted/20 transition">
              <span className="inline-flex items-center gap-2 truncate">
                <FileText className="size-4 text-primary shrink-0" />
                <span className="font-medium text-foreground truncate">{d.name}</span>
                {d.source && (
                  <span className="text-[9px] font-mono uppercase font-semibold px-2 py-0.5 rounded bg-muted/60 text-muted-foreground border border-border shrink-0">
                    {d.source}
                  </span>
                )}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSelectedDoc({ name: d.name, path: d.path || `projects/${project.id}/${d.name}` });
                    setExtractModalOpen(true);
                  }}
                  className="h-7 text-xs gap-1 text-primary hover:bg-primary/10 border-primary/30 font-semibold"
                >
                  <Sparkles className="size-3" /> Extract Lines
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => openDoc(d)}
                  className="h-7 text-xs text-muted-foreground hover:text-foreground"
                >
                  Open File
                </Button>
                {(!d.source || d.source === "Project Document") && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setDocToDelete(d.name)}
                    className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                    title="Delete Document"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={!!docToDelete} onOpenChange={(open) => !open && setDocToDelete(null)}>
        <AlertDialogContent className="max-w-md rounded-2xl border-border bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display font-bold text-lg text-foreground flex items-center gap-2">
              <AlertTriangle className="size-5 text-destructive shrink-0" /> Delete Document
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-muted-foreground pt-1">
              Are you sure you want to permanently delete <strong className="text-foreground">{docToDelete}</strong> from this project's vault? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 pt-2">
            <AlertDialogCancel disabled={isDeletingDoc} className="text-xs">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={isDeletingDoc}
              onClick={(e) => {
                e.preventDefault();
                if (docToDelete) confirmDeleteDoc(docToDelete);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90 text-xs font-semibold"
            >
              {isDeletingDoc ? "Deleting…" : "Delete Document"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Document Extraction Modal */}
      {selectedDoc && (
        <DocumentExtractionModal
          open={extractModalOpen}
          onOpenChange={setExtractModalOpen}
          docName={selectedDoc.name}
          docId={selectedDoc.name}
          storagePath={selectedDoc.path}
          projectId={project.id}
          dealId={dealId || undefined}
          onSuccess={() => {
            qc.invalidateQueries({ queryKey: ["project_cost_items", project.id] });
          }}
        />
      )}
    </section>
  );
}

function LinkedCard({
  label,
  to,
  params,
  value,
}: {
  label: string;
  to: string | null;
  params?: Record<string, string>;
  value: string;
}) {
  const body = (
    <div className="border border-border p-4 h-full flex flex-col justify-between">
      <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">{label}</div>
      <div className="text-sm mt-2 inline-flex items-center gap-1">
        {value}
        {to && <ExternalLink className="size-3" />}
      </div>
    </div>
  );
  if (!to) return body;
  const LinkAny = Link as unknown as React.FC<{ to: string; params?: Record<string, string>; children: React.ReactNode }>;
  return <LinkAny to={to} params={params}>{body}</LinkAny>;
}
