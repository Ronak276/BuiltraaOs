import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { TopBar, PrimaryButton } from "@/components/app-shell";
import { toast } from "sonner";
import { useState, useEffect, useRef, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { openForeman } from "@/components/floating-chat";
import { runFeasibilityStream } from "@/lib/feasibility-client";
import { OrdersList } from "@/components/orders-list";
import { DocumentUploadModal } from "@/components/document-upload-modal";
import { DocumentExtractionModal } from "@/components/document-extraction-modal";
import {
  deleteDealDocument,
  createDealCustomFolder,
  deleteDealCustomFolder,
  moveDealDocumentToFolder,
  DEFAULT_DOCUMENT_FOLDERS,
  autoDetectDocumentFolder,
  getDealCustomFolders,
} from "@/lib/documents.functions";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  FileText,
  MapPin,
  Ruler,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Circle,
  Activity as ActivityIcon,
  ShoppingBag,
  ListChecks,
  Folder,
  FolderPlus,
  FolderOpen,
  FolderInput,
  ChevronLeft,
  Search,
  TrendingUp,
  Info,
  Plus,
  Trash2,
  SkipForward,
  Loader2,
  AlertTriangle,
  Sparkles,
  Store,
  ArrowRight,
  Download,
  Upload,
  Layers,
  FileSpreadsheet,
  Image as ImageIcon,
  FolderArchive,
  RefreshCw,
  X,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AttachedEstimates } from "@/components/attached-estimates";
import { AttachedSchedule } from "@/components/attached-schedule";
import { autoCreateOrAttachProject } from "@/lib/project-creation.functions";
import { UnderwritingHub } from "@/components/underwriting-hub";
import { AcquisitionHub } from "@/components/acquisition-hub";
import { confirm } from "@/components/confirm-dialog";
import { useIsHomeowner } from "@/hooks/use-user-type";
import { useFirstName } from "@/hooks/use-first-name";
import {
  WhatYouCanBuildSummary,
  YourCostEstimateSummary,
  ReassuranceCards,
  PlainLanguageFeasibilityCard,
  PlainLanguageCostCard,
} from "@/components/landowner-summary";
import { RequestDesignDialog } from "@/components/request-design-dialog";
import { DesignRequestStatusCard } from "@/components/design-request-status";


type CheckoutSearch = { order_id?: string; checkout?: "success" | "cancel" };

export const Route = createFileRoute("/_authenticated/deals/$dealId")({
  head: () => ({ meta: [{ title: "BuildOS — Deal" }] }),
  component: DealDetail,
  validateSearch: (s: Record<string, unknown>): CheckoutSearch => ({
    order_id: typeof s.order_id === "string" ? s.order_id : undefined,
    checkout: s.checkout === "success" || s.checkout === "cancel" ? s.checkout : undefined,
  }),
});


type ServiceRow = {
  id: string;
  name: string;
  base_price: number;
  price_unit: "flat" | "per_sf";
  description: string | null;
  pre_dev_stage: number;
  is_conditional: boolean;
  category: string;
  type: "buildos" | "vendor";
};

// Pipedrive-style pipeline stages for the chevron bar
const PIPELINE_STAGES = ["New", "Feasibility", "Strategy", "Underwriting", "Decision"] as const;
type PipelineStage = (typeof PIPELINE_STAGES)[number];

// Pre-development roadmap — friendly 6-step order for first-time builders
type RoadmapStage = {
  n: number;
  title: string;
  subtitle: string;
  explainer: string;
  skippable?: boolean;
  defaultTasks: string[];
};
const ROADMAP_STAGES: RoadmapStage[] = [
  {
    n: 1,
    title: "Feasibility",
    subtitle: "Can you build something worth it here? Confirm zoning, what fits, and rough numbers.",
    explainer:
      "This is your quick gut-check. Before spending real money, we look at what the zoning allows, how big you can build, and whether the deal is likely to make sense financially.",
    defaultTasks: [
      "Run Feasibility Lite",
      "Run Feasibility Enhanced",
      "Confirm setbacks & zoning corrections",
      "Confirm utilities",
      "Confirm environmental factors affecting buildability",
      "Confirm highest & best use / buildability",
      "Confirm zoning code issues or limitations",
    ],
  },
  {
    n: 2,
    title: "Underwriting & Strategy",
    subtitle: "Decide what to build and check the numbers work before you commit.",
    explainer:
      "Pick a strategy (build & sell, build & hold, renovate) and pressure-test the budget vs. resale value. The goal is a clear go / no-go before any contracts are signed.",
    defaultTasks: [
      "Pick your build strategy (sell, hold, or rent)",
      "Estimate total project cost (land + build + soft costs)",
      "Confirm projected ROI clears your hurdle",
      "Identify how you'll fund it (cash, loan, partner)",
    ],
  },
  {
    n: 3,
    title: "Acquisition",
    subtitle: "Get the property under contract, run site diligence, and close.",
    explainer:
      "If you don't already own the lot, this is where you negotiate, sign a purchase agreement, and close. During your due-diligence window you also confirm what's actually on the dirt — boundary survey, soils, utilities, and environmental — so there are no surprises before design starts. Skip the purchase steps if the property is already yours.",
    skippable: true,
    defaultTasks: [
      "Make an offer / sign purchase agreement",
      "Open escrow & order title report",
      "Order a boundary survey",
      "Order soils / geotechnical report if flagged",
      "Confirm no environmental or historic flags",
      "Close on the property",
    ],
  },
  {
    n: 4,
    title: "Design & Engineering",
    subtitle: "Turn the plan into a permit-ready set of drawings.",
    explainer:
      "Your architect and engineers produce a full plan set — floor plans, elevations, structural, energy — detailed enough for the city to review and for a builder to price.",
    defaultTasks: [
      "Hire an architect / designer",
      "Approve schematic design",
      "Approve design development",
      "Finalize permit-ready construction documents",
    ],
  },
  {
    n: 5,
    title: "Permitting & Approvals",
    subtitle: "Get your plans approved by the city.",
    explainer:
      "Plans go to the city for plan-check. Expect a few rounds of corrections. Once cleared, you'll pay fees and pull a building permit — the green light to start construction.",
    defaultTasks: [
      "Submit plans to the building department",
      "Respond to plan-check corrections",
      "Pay permit fees",
      "Pull the building permit",
    ],
  },
  {
    n: 6,
    title: "Pre-Construction & Bid-Out",
    subtitle: "Line up your builder, finalize the budget, and get ready to build.",
    explainer:
      "You send the approved plans to qualified general contractors for bids, compare apples-to-apples, sign a construction contract, and lock the final budget and schedule before breaking ground.",
    defaultTasks: [
      "Send plans to 3 general contractors for bids",
      "Compare bids and references",
      "Sign construction contract",
      "Confirm financing & schedule a start date",
    ],
  },
];

// Strategy presets — switching adjusts underwriting numbers live
const STRATEGY_PRESETS: { id: string; label: string; hardPerSf: number; softPct: number; arvMult: number }[] = [
  { id: "build_sell", label: "Build & Sell", hardPerSf: 250, softPct: 0.15, arvMult: 1.0 },
  { id: "build_hold", label: "Build & Hold", hardPerSf: 265, softPct: 0.18, arvMult: 0.95 },
  { id: "renovate", label: "Renovate", hardPerSf: 160, softPct: 0.12, arvMult: 0.85 },
];

const GEO_KEYWORDS = ["soil", "slope", "grade"];
const ENV_KEYWORDS = ["contamination", "environmental", "older structure"];

function flagsMatch(flags: unknown, keywords: string[]): boolean {
  if (!Array.isArray(flags)) return false;
  return flags.some((f) => {
    const s = typeof f === "string" ? f : typeof f === "object" && f ? JSON.stringify(f) : String(f);
    const lower = s.toLowerCase();
    return keywords.some((k) => lower.includes(k));
  });
}

function money(n: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
}
function servicePrice(s: ServiceRow) {
  if (s.name.toLowerCase().includes("design service")) return `${money(s.base_price)} + design`;
  if (s.type === "vendor" && s.base_price === 0) return "Quoted";
  if (s.price_unit === "per_sf") return `${money(s.base_price)}/SF`;
  return money(s.base_price);
}

function DealDetail() {
  const { dealId } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const search = Route.useSearch();
  const handledOrderRef = useRef<string | null>(null);
  const isHomeowner = useIsHomeowner();

  const { data: deal, isLoading, refetch } = useQuery({
    queryKey: ["deal", dealId],
    queryFn: async () => {
      const { data, error } = await supabase.from("deals").select("*").eq("id", dealId).single();
      if (error) throw error;
      return data;
    },
  });

  const { data: ownerProfile } = useQuery({
    queryKey: ["profile", deal?.owner_id],
    enabled: !!deal?.owner_id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("display_name")
        .eq("id", deal!.owner_id)
        .maybeSingle();
      if (error) throw error;
      return data as { display_name: string | null } | null;
    },
  });

  const [form, setForm] = useState<Record<string, unknown>>({});
  const [strategyKey, setStrategyKey] = useState<string>("build_sell");
  const [subjectPanelOpen, setSubjectPanelOpen] = useState(false);
  useEffect(() => { if (deal) setForm(deal); }, [deal]);

  // Realtime replaces polling as the source of truth for "did the job
  // finish" — any writer (this tab's own stream below, another tab, the
  // chat widget) flips deals.feasibility_data/status and every subscribed
  // client picks it up immediately, no poll interval needed.
  useEffect(() => {
    const channel = supabase
      .channel(`deal-${dealId}-feasibility`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "deals", filter: `id=eq.${dealId}` },
        () => qc.invalidateQueries({ queryKey: ["deal", dealId] }),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [dealId, qc]);

  // Deterministic trigger + stale-job recovery: drive a "queued" job
  // immediately (nothing else has started it yet), or a "running" one only
  // if it's stuck past STALE_FEASIBILITY_JOB_MS (dropped stream/connection
  // with nothing left advancing it) — since there's no cron/queue infra
  // wired up in this repo to sweep stuck jobs proactively, whoever next
  // opens the deal page is the recovery mechanism.
  const drivingRef = useRef<string | null>(null);
  useEffect(() => {
    if (!deal) return;
    const job = (deal.feasibility_data as { job?: { status?: string } } | null)?.job;
    if (job?.status !== "queued" && job?.status !== "running") return;
    if (job.status === "running") {
      const updatedAtMs = new Date(deal.updated_at).getTime();
      // Keep in sync with STALE_FEASIBILITY_JOB_MS in src/lib/foreman-feasibility.ts
      // (not imported directly — that module is server-only).
      const STALE_FEASIBILITY_JOB_MS = 5 * 60 * 1000;
      if (Date.now() - updatedAtMs <= STALE_FEASIBILITY_JOB_MS) return;
    }
    if (drivingRef.current === deal.id) return;
    drivingRef.current = deal.id;

    void runFeasibilityStream(deal.id).finally(() => {
      drivingRef.current = null;
      qc.invalidateQueries({ queryKey: ["deal", dealId] });
    });
  }, [deal, dealId, qc]);

  // Handle Stripe Checkout return
  useEffect(() => {
    if (!search.order_id || !search.checkout) return;
    if (handledOrderRef.current === search.order_id) return;
    handledOrderRef.current = search.order_id;
    const orderId = search.order_id;
    const status = search.checkout;
    (async () => {
      if (status === "success") {
        const t = toast.loading("Finalizing your order…");
        try {
          const { error } = await supabase.functions.invoke("fulfill-order", { body: { order_id: orderId } });
          if (error) throw error;
          toast.success("Payment received — order routed to fulfillment", { id: t });
          qc.invalidateQueries({ queryKey: ["orders"] });
          qc.invalidateQueries({ queryKey: ["deal", dealId] });
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Could not finalize order", { id: t });
        }
      } else {
        toast.info("Checkout cancelled");
        await supabase.from("orders").update({ status: "cancelled" }).eq("id", orderId);
        qc.invalidateQueries({ queryKey: ["orders"] });
      }
      navigate({ to: "/deals/$dealId", params: { dealId }, search: {}, replace: true });
    })();
  }, [search.order_id, search.checkout, dealId, navigate, qc]);


  const { data: existingProject } = useQuery({
    queryKey: ["project", "by-deal", dealId],
    enabled: !!deal,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("projects")
        .select("id, name")
        .eq("source_deal_id", dealId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const { data: services = [] } = useQuery({
    queryKey: ["services", "all"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("services")
        .select("id, name, base_price, price_unit, description, pre_dev_stage, is_conditional, category, type")
        .order("pre_dev_stage");
      if (error) throw error;
      return data as ServiceRow[];
    },
  });

  const { data: dealOrders = [] } = useQuery({
    queryKey: ["orders", "deal", dealId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("id, service_id, status")
        .eq("deal_id", dealId)
        .in("status", ["pending_payment", "paid", "Ordered", "In Progress", "Delivered"]);
      if (error) throw error;
      return data as Array<{ id: string; service_id: string; status: string }>;
    },
  });

  // ====== CHECKLIST: per-step tasks =================================
  type ChecklistItem = { id: string; deal_id: string; stage: number; title: string; done: boolean; position: number };
  const { data: checklist = [] } = useQuery({
    queryKey: ["deal-checklist", dealId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deal_checklist_items")
        .select("id, deal_id, stage, title, done, position")
        .eq("deal_id", dealId)
        .order("stage")
        .order("position");
      if (error) throw error;
      return data as ChecklistItem[];
    },
  });
  const checklistByStage = useMemo(() => {
    const m = new Map<number, ChecklistItem[]>();
    for (const it of checklist) {
      if (!m.has(it.stage)) m.set(it.stage, []);
      m.get(it.stage)!.push(it);
    }
    return m;
  }, [checklist]);

  // Seed defaults the first time this deal is opened with an empty checklist.
  // Guarded by a DB count check + unique index (deal_id, stage, title) so
  // remounts / StrictMode double-invokes can never duplicate rows.
  const seededRef = useRef(false);
  useEffect(() => {
    if (!deal || seededRef.current) return;
    if (checklist.length > 0) { seededRef.current = true; return; }
    seededRef.current = true;
    (async () => {
      // Re-check on the server right before inserting to avoid races
      const { count, error: countErr } = await supabase
        .from("deal_checklist_items")
        .select("id", { count: "exact", head: true })
        .eq("deal_id", dealId);
      if (countErr) { console.warn("checklist count failed:", countErr.message); return; }
      if ((count ?? 0) > 0) {
        qc.invalidateQueries({ queryKey: ["deal-checklist", dealId] });
        return;
      }
      const rows = ROADMAP_STAGES.flatMap((s) =>
        s.defaultTasks.map((title, i) => ({
          deal_id: dealId,
          owner_id: deal.owner_id,
          stage: s.n,
          title,
          position: i,
          done: false,
        })),
      );
      const { error } = await supabase
        .from("deal_checklist_items")
        .upsert(rows as never, { onConflict: "deal_id,stage,title", ignoreDuplicates: true });
      if (error) {
        console.warn("Failed to seed checklist defaults:", error.message);
        return;
      }
      qc.invalidateQueries({ queryKey: ["deal-checklist", dealId] });
    })();
  }, [deal, checklist.length, dealId, qc]);

  const addChecklistItem = async (stage: number, title: string) => {
    if (!deal || !title.trim()) return;
    const pos = (checklistByStage.get(stage)?.length ?? 0);
    const { error } = await supabase.from("deal_checklist_items").insert({
      deal_id: dealId, owner_id: deal.owner_id, stage, title: title.trim(), position: pos, done: false,
    } as never);
    if (error) { toast.error(error.message); return; }
    qc.invalidateQueries({ queryKey: ["deal-checklist", dealId] });
  };
  const toggleChecklistItem = async (id: string, done: boolean) => {
    qc.setQueryData<ChecklistItem[]>(["deal-checklist", dealId], (prev) =>
      (prev ?? []).map((it) => (it.id === id ? { ...it, done } : it)),
    );
    const { error } = await supabase.from("deal_checklist_items").update({ done } as never).eq("id", id);
    if (error) {
      toast.error(error.message);
      qc.invalidateQueries({ queryKey: ["deal-checklist", dealId] });
    }
  };
  const updateChecklistTitle = async (id: string, title: string) => {
    if (!title.trim()) return;
    const { error } = await supabase.from("deal_checklist_items").update({ title: title.trim() } as never).eq("id", id);
    if (error) { toast.error(error.message); return; }
    qc.invalidateQueries({ queryKey: ["deal-checklist", dealId] });
  };
  const deleteChecklistItem = async (id: string) => {
    qc.setQueryData<ChecklistItem[]>(["deal-checklist", dealId], (prev) =>
      (prev ?? []).filter((it) => it.id !== id),
    );
    const { error } = await supabase.from("deal_checklist_items").delete().eq("id", id);
    if (error) {
      toast.error(error.message);
      qc.invalidateQueries({ queryKey: ["deal-checklist", dealId] });
    }
  };
  const markStageSkipped = async (stage: number) => {
    const items = checklistByStage.get(stage) ?? [];
    for (const it of items) {
      if (!it.done) await supabase.from("deal_checklist_items").update({ done: true } as never).eq("id", it.id);
    }
    qc.invalidateQueries({ queryKey: ["deal-checklist", dealId] });
    toast.success("Step marked complete");
  };

  if (isLoading || !deal) {
    return (
      <>
        <TopBar title={isHomeowner ? "My Property" : "Deal"} />
        <div className="p-8 text-sm text-muted-foreground">Loading…</div>
      </>
    );
  }

  const orderedServiceIds = new Set(dealOrders.map((o) => o.service_id));
  const showGeo = flagsMatch(deal.risk_flags, GEO_KEYWORDS);
  const showEnv = flagsMatch(deal.risk_flags, ENV_KEYWORDS);
  const servicesForStage = (n: number) =>
    services.filter((s) => {
      if (s.pre_dev_stage !== n) return false;
      if (!s.is_conditional) return true;
      if (s.category === "geotech") return showGeo;
      if (s.category === "environmental") return showEnv;
      return false;
    });

  const set = (k: string, v: unknown) => setForm((f) => ({ ...f, [k]: v }));
  const num = (v: unknown) => (v === "" || v == null ? null : Number(v));

  const save = async (overrides?: Record<string, unknown>): Promise<void> => {
    const merged = { ...form, ...(overrides ?? {}) };
    const { id: _id, created_at: _c, updated_at: _u, owner_id: _o, ...patch } = merged as Record<string, unknown>;
    const { error } = await supabase.from("deals").update(patch as never).eq("id", dealId);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Saved");
    qc.invalidateQueries({ queryKey: ["deal", dealId] });
    qc.invalidateQueries({ queryKey: ["deals"] });
  };

  const setStage = async (s: PipelineStage) => {
    set("status", s);
    await save({ status: s });
  };
  const setDecision = async (d: "Go" | "Pass" | "Hold") => {
    const next = (form.decision as string) === d ? null : d;
    set("decision", next);
    await save({ decision: next });
  };

  const handleOrder = (s: ServiceRow) => {
    openForeman({
      orderContext: {
        service_id: s.id,
        service_name: s.name,
        deal_id: dealId,
        deal_address: deal.address,
      },
    });
  };

  const convert = async () => {
    const linkedProjectId = (deal as unknown as { project_id?: string | null })?.project_id ?? existingProject?.id ?? null;
    if (linkedProjectId) {
      navigate({ to: "/projects/$projectId", params: { projectId: linkedProjectId } });
      return;
    }
    if (!(await confirm({ title: "Convert deal to project?", description: "This will create an active project from this deal.", confirmLabel: "Convert" }))) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    // Most recently linked estimate / schedule for this deal (if any)
    const { data: estRow } = await supabase
      .from("estimates")
      .select("id")
      .eq("deal_id", dealId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { data: schedRow } = await supabase
      .from("schedules")
      .select("id")
      .eq("deal_id", dealId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const result = await autoCreateOrAttachProject({
      data: {
        estimateId: (estRow?.id as string | undefined) ?? null,
        scheduleId: (schedRow?.id as string | undefined) ?? null,
        userId: user.id,
      },
    });

    if ("error" in result) {
      toast.error(result.error);
      return;
    }

    toast.success("Project created");
    qc.invalidateQueries({ queryKey: ["project", "by-deal", dealId] });
    qc.invalidateQueries({ queryKey: ["projects"] });
    qc.invalidateQueries({ queryKey: ["deal", dealId] });
    navigate({ to: "/projects/$projectId", params: { projectId: result.projectId } });
  };

  const currentStage = ((form.status as string) ?? "New") as PipelineStage;
  const decision = (form.decision as string | null) ?? null;

  return (
    <>
      <TopBar
        title={deal.address}
        action={
          <div className="flex items-center gap-2">
            <button
              onClick={() => save()}
              className="text-xs font-display font-bold px-4 py-2 rounded-md border border-border hover:bg-accent/60"
            >
              SAVE
            </button>
            {(() => {
              const d = deal as unknown as { converted_to_project?: boolean | null; project_id?: string | null };
              const linkedProjectId = d.project_id ?? existingProject?.id ?? null;
              if (d.converted_to_project === true && linkedProjectId) {
                return (
                  <Link
                    to="/projects/$projectId"
                    params={{ projectId: linkedProjectId }}
                    className="text-xs font-display font-bold px-4 py-2 rounded-md border border-border hover:bg-accent/60"
                  >
                    View Project →
                  </Link>
                );
              }
              if (decision === "Go") {
                return <PrimaryButton onClick={convert}>CONVERT TO PROJECT</PrimaryButton>;
              }
              return null;
            })()}
          </div>
        }
      />

      <div className="p-6 lg:p-8 max-w-[1400px] mx-auto space-y-6">
        {/* breadcrumb */}
        <div className="flex items-center justify-between">
          <Link to="/deals" className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground hover:text-primary">
            ← Back to {isHomeowner ? "my property" : "deals"}
          </Link>
          <p className="text-[11px] font-mono text-muted-foreground">
            Created {new Date(deal.created_at).toLocaleDateString(undefined, { dateStyle: "medium" })} by {ownerProfile?.display_name ?? "—"}
          </p>
        </div>

        {/* hero: address + location subline */}
        <div>
          <h1 className="font-display text-3xl lg:text-4xl font-bold tracking-tight text-foreground">
            {deal.address}
          </h1>
          <div className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
            <MapPin className="size-4" />
            <span>
              {[deal.city, deal.state].filter(Boolean).join(", ") || "Location not set"}
              {deal.apn ? ` · APN ${deal.apn}` : ""}
            </span>
          </div>
          {isHomeowner && (
            <p className="mt-3 text-base text-foreground/80 leading-relaxed max-w-2xl">
              Here's your rebuild journey — six clear steps from where you are today to breaking ground. Take it one step at a time. We'll be right here.
            </p>
          )}
        </div>

        <FeasibilityStatusBanner
          feasibilityData={deal.feasibility_data as unknown}
          dealId={dealId}
          onRerun={() => qc.invalidateQueries({ queryKey: ["deal", dealId] })}
        />

        <RunFeasibilityButton
          feasibilityData={deal.feasibility_data as unknown}
          dealId={dealId}
          onTriggered={() => qc.invalidateQueries({ queryKey: ["deal", dealId] })}
        />




        {isHomeowner ? (
          <LandownerJourney
            deal={deal}
            dealId={dealId}
            currentStatus={(form.status as string) ?? "New"}
            decision={(form.decision as string | null) ?? null}
            hasProject={!!existingProject}
            checklistByStage={checklistByStage}
            strategyKey={strategyKey}
            onOpenDetails={() => setSubjectPanelOpen(true)}
            renderDetails={() => (
              <div className="space-y-6">
                <DetailPanel title="Site" icon={<MapPin className="size-3.5" />}>
                  <DetailRow label="Address" value={
                    <EditableInput value={form.address} onChange={(v) => set("address", v)} onBlur={() => save()} />
                  } />
                  <DetailRow label="City" value={
                    <EditableInput value={form.city} onChange={(v) => set("city", v)} onBlur={() => save()} />
                  } />
                  <DetailRow label="State" value={
                    <EditableInput value={form.state} onChange={(v) => set("state", v)} onBlur={() => save()} />
                  } />
                  <DetailRow label="APN" value={
                    <EditableInput value={form.apn} onChange={(v) => set("apn", v)} onBlur={() => save()} />
                  } />
                  <DetailRow label="Lot Size" value={
                    <EditableInput value={form.lot_size_sf} onChange={(v) => set("lot_size_sf", num(v))} onBlur={() => save()} type="number" suffix="SF" />
                  } />
                </DetailPanel>
                <DetailPanel title="Zoning & Envelope" icon={<Ruler className="size-3.5" />}>
                  <div className="flex items-center justify-between pb-3 border-b border-border/60">
                    <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Zoning</span>
                    <span className="px-2.5 py-1 rounded-md bg-primary/10 text-primary text-xs font-display font-bold">
                      {(form.zoning_code as string) || "—"}
                    </span>
                  </div>
                  {deal.zoning_summary && (
                    <p className="text-xs text-muted-foreground leading-relaxed py-2">{deal.zoning_summary}</p>
                  )}
                  <SetbackDiagram
                    front={Number(form.setbacks_front) || 0}
                    side={Number(form.setbacks_side) || 0}
                    rear={Number(form.setbacks_rear) || 0}
                  />
                  <DetailRow label="Max Height" value={
                    <EditableInput value={form.max_height_ft} onChange={(v) => set("max_height_ft", num(v))} onBlur={() => save()} type="number" suffix="ft" />
                  } />
                  <DetailRow label="Max Buildable" value={
                    <EditableInput value={form.max_buildable_sf} onChange={(v) => set("max_buildable_sf", num(v))} onBlur={() => save()} type="number" suffix="SF" />
                  } />
                </DetailPanel>
                <UnderwritingPanel
                  deal={deal}
                  form={form}
                  set={set}
                  save={save}
                  num={num}
                  strategyKey={strategyKey}
                  setStrategyKey={setStrategyKey}
                  isHomeowner={isHomeowner}
                  onRequestBuildDetails={() => setSubjectPanelOpen(true)}
                />
                <SubjectProgramPanel
                  deal={deal}
                  dealId={dealId}
                  forceOpen={subjectPanelOpen}
                  onClose={() => setSubjectPanelOpen(false)}
                />
              </div>
            )}
          />
        ) : null}


        {/* STAGE PROGRESS BAR + actions — developers/investors only; landowners get the warm journey above */}
        {!isHomeowner && (
          <div className="bg-card border border-border rounded-2xl p-4 lg:p-5 shadow-sm flex flex-col lg:flex-row lg:items-center gap-4">
            <StageChevronBar current={currentStage} onChange={setStage} isHomeowner={isHomeowner} />
            <div className="flex items-center gap-2 lg:ml-auto shrink-0">
              <DecisionPill label="Go" active={decision === "Go"} tone="emerald" onClick={() => setDecision("Go")} />
              <DecisionPill label="Pass" active={decision === "Pass"} tone="red" onClick={() => setDecision("Pass")} />
              <DecisionPill label="Hold" active={decision === "Hold"} tone="amber" onClick={() => setDecision("Hold")} />
              <button
                onClick={async () => {
                  if (!(await confirm({ title: "Close deal?", description: `Close & delete "${deal.address}". This cannot be undone.`, confirmLabel: "Close deal", destructive: true }))) return;
                  const { error } = await supabase.from("deals").delete().eq("id", dealId);
                  if (error) return toast.error(error.message);
                  toast.success("Deal closed");
                  qc.invalidateQueries({ queryKey: ["deals"] });
                  navigate({ to: "/deals" });
                }}
                className="ml-2 text-xs font-display font-bold uppercase tracking-wider px-4 py-2 rounded-lg bg-primary-deep text-primary-foreground hover:opacity-90 transition"
              >
                Close Deal
              </button>
            </div>
          </div>
        )}

        {/* MAIN GRID — developers/investors only; landowners see the warm journey above and the Documents/Activity tabs below */}
        {!isHomeowner && (
        <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-6">
          {/* LEFT RAIL */}
          <aside className="space-y-6">
            <DetailPanel title="Site" icon={<MapPin className="size-3.5" />}>
              <DetailRow label="Address" value={
                <EditableInput value={form.address} onChange={(v) => set("address", v)} onBlur={() => save()} />
              } />
              <DetailRow label="City" value={
                <div>
                  <EditableInput value={form.city} onChange={(v) => set("city", v)} onBlur={() => save()} />
                  {!form.city && <p className="text-xs text-muted-foreground mt-1">Will be auto-filled after running feasibility</p>}
                </div>
              } />
              <DetailRow label="State" value={
                <div>
                  <EditableInput value={form.state} onChange={(v) => set("state", v)} onBlur={() => save()} />
                  {!form.state && <p className="text-xs text-muted-foreground mt-1">Will be auto-filled after running feasibility</p>}
                </div>
              } />
              <DetailRow label="APN" value={
                <div>
                  <EditableInput value={form.apn} onChange={(v) => set("apn", v)} onBlur={() => save()} />
                  {!form.apn && <p className="text-xs text-muted-foreground mt-1">Will be auto-filled after running feasibility, or enter manually</p>}
                </div>
              } />
              <DetailRow label="Lot Size" value={
                <EditableInput
                  value={form.lot_size_sf}
                  onChange={(v) => set("lot_size_sf", num(v))}
                  onBlur={() => save()}
                  type="number"
                  suffix="SF"
                />
              } />
            </DetailPanel>

            <DetailPanel title="Zoning & Envelope" icon={<Ruler className="size-3.5" />}>
              <div className="flex items-center justify-between pb-3 border-b border-border/60">
                <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Zoning</span>
                <span className="px-2.5 py-1 rounded-md bg-primary/10 text-primary text-xs font-display font-bold">
                  {(form.zoning_code as string) || "—"}
                </span>
              </div>
              {deal.zoning_summary && (
                <p className="text-xs text-muted-foreground leading-relaxed py-2">
                  {deal.zoning_summary}
                </p>
              )}
              <SetbackDiagram
                front={Number(form.setbacks_front) || 0}
                side={Number(form.setbacks_side) || 0}
                rear={Number(form.setbacks_rear) || 0}
              />
              <DetailRow label="Max Height" value={
                <EditableInput value={form.max_height_ft} onChange={(v) => set("max_height_ft", num(v))} onBlur={() => save()} type="number" suffix="ft" />
              } />
              <DetailRow label="Max Width × Depth" value={
                <div className="flex items-center gap-1.5">
                  <EditableInput value={form.max_width_ft} onChange={(v) => set("max_width_ft", num(v))} onBlur={() => save()} type="number" compact />
                  <span className="text-muted-foreground">×</span>
                  <EditableInput value={form.max_depth_ft} onChange={(v) => set("max_depth_ft", num(v))} onBlur={() => save()} type="number" compact suffix="ft" />
                </div>
              } />
              <DetailRow label="Max Buildable" value={
                <EditableInput value={form.max_buildable_sf} onChange={(v) => set("max_buildable_sf", num(v))} onBlur={() => save()} type="number" suffix="SF" />
              } />
            </DetailPanel>

            <UnderwritingPanel
              deal={deal}
              form={form}
              set={set}
              save={save}
              num={num}
              strategyKey={strategyKey}
              setStrategyKey={setStrategyKey}
              isHomeowner={isHomeowner}
              onRequestBuildDetails={() => setSubjectPanelOpen(true)}
            />

            <SubjectProgramPanel
              deal={deal}
              dealId={dealId}
              forceOpen={subjectPanelOpen}
              onClose={() => setSubjectPanelOpen(false)}
            />
          </aside>

          {/* RIGHT TABS */}
          <main>
            <Tabs defaultValue="roadmap" className="w-full">
              <TabsList className="bg-card border border-border rounded-xl p-1 h-auto">
                <TabsTrigger value="roadmap" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-4 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5">
                  <ListChecks className="size-3.5" /> Roadmap
                </TabsTrigger>
                <TabsTrigger value="services" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-4 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5">
                  <ShoppingBag className="size-3.5" /> Services & Orders
                </TabsTrigger>
                <TabsTrigger value="documents" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-4 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5">
                  <FolderOpen className="size-3.5" /> Documents
                </TabsTrigger>
                <TabsTrigger value="activity" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-4 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5">
                  <ActivityIcon className="size-3.5" /> Activity
                </TabsTrigger>
              </TabsList>

              {/* ROADMAP */}
              <TabsContent value="roadmap" className="mt-5 space-y-4">
                <div className="bg-card border border-border rounded-3xl p-6 lg:p-8 shadow-sm">
                  <div className="mb-7 max-w-2xl">
                    <h2 className="font-display font-bold text-xl">
                      {isHomeowner ? "Your Step-by-Step Plan" : "Your Build Roadmap"}
                    </h2>
                    <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed">
                      {isHomeowner
                        ? "Think of this as your honest guide — six clear steps from \"I have a piece of land\" to \"we're breaking ground.\" Tap any step for a plain-English explainer, check tasks off as you go, and add your own."
                        : "Seven steps from \"I have a piece of land\" to \"we're breaking ground.\" Tap any step for a plain-English explainer, check tasks off as you go, and add your own."}
                    </p>
                  </div>
                  {(() => {
                    // Derive visual stage state from existing checklist completion (no logic change).
                    const completion = ROADMAP_STAGES.map((s) => {
                      const t = checklistByStage.get(s.n) ?? [];
                      return t.length > 0 && t.every((x) => x.done);
                    });
                    const activeIdx = completion.findIndex((c) => !c);
                    const stageState = (idx: number): "upcoming" | "active" | "complete" =>
                      completion[idx] ? "complete" : idx === activeIdx ? "active" : "upcoming";
                    return (
                  <ol className="relative">
                    {ROADMAP_STAGES.map((stage, idx) => {
                      const displayStage = isHomeowner
                        ? {
                            ...stage,
                            title:
                              stage.n === 1
                                ? "What You Can Build"
                                : stage.n === 2
                                ? "Cost & Budget"
                                : stage.n === 3
                                ? "Buying the Property"
                                : stage.n === 6
                                ? "Get Competitive Quotes"
                                : stage.title,
                          }
                        : stage;
                      return (
                      <RoadmapPhase
                        key={stage.n}
                        stage={displayStage}
                        stageState={stageState(idx)}
                        isLast={idx === ROADMAP_STAGES.length - 1}
                        services={servicesForStage(stage.n)}
                        orderedServiceIds={orderedServiceIds}
                        onOrder={handleOrder}
                        tasks={checklistByStage.get(stage.n) ?? []}
                        onAddTask={(title) => addChecklistItem(stage.n, title)}
                        onToggleTask={toggleChecklistItem}
                        onRenameTask={updateChecklistTitle}
                        onDeleteTask={deleteChecklistItem}
                        onSkip={() => markStageSkipped(stage.n)}
                        defaultOpen={stage.n === 1 || stage.n === 2}
                      >
                        {stage.n === 2 && deal && !isHomeowner ? (
                          <UnderwritingHub
                            deal={{
                              id: deal.id,
                              decision: deal.decision ?? null,
                              proforma_confirmed: !!(deal as { proforma_confirmed?: boolean }).proforma_confirmed,
                              dev_memo: (deal as { dev_memo?: unknown }).dev_memo ?? null,
                              pitch_deck: (deal as { pitch_deck?: unknown }).pitch_deck ?? null,
                              address: deal.address ?? null,
                              city: deal.city ?? null,
                              state: deal.state ?? null,
                            }}
                          />
                        ) : null}
                        {stage.n === 3 && deal ? (
                          <AcquisitionHub
                            dealId={deal.id}
                            stageServices={servicesForStage(3).map((s) => ({ id: s.id, name: s.name, category: s.category }))}
                            orderedServiceIds={orderedServiceIds}
                            onOrder={(s) => {
                              const full = servicesForStage(3).find((x) => x.id === s.id);
                              if (full) handleOrder(full);
                            }}
                          />
                        ) : null}

                      </RoadmapPhase>
                      );
                    })}
                  </ol>
                    );
                  })()}

                </div>

                <PermitAICard
                  deal={deal}
                  dealId={dealId}
                  onSaved={() => qc.invalidateQueries({ queryKey: ["deal", dealId] })}
                />
              </TabsContent>

              {/* SERVICES / ORDERS */}
              <TabsContent value="services" className="mt-5 space-y-6">
                <div className="bg-card border border-border rounded-2xl p-6 shadow-sm">
                  <h2 className="font-display font-bold text-lg mb-1">Orders</h2>
                  <p className="text-sm text-muted-foreground mb-5">
                    Services you've ordered for this deal and their current status.
                  </p>
                  <OrdersList dealId={dealId} />
                </div>
                <AttachedEstimates dealId={dealId} projectId={existingProject?.id ?? null} />
                <AttachedSchedule dealId={dealId} projectId={existingProject?.id ?? null} />
              </TabsContent>

              {/* DOCUMENTS */}
              <TabsContent value="documents" className="mt-5">
                <DocumentVault deal={deal} onDocsChange={() => refetch()} />
              </TabsContent>

              {/* ACTIVITY */}
              <TabsContent value="activity" className="mt-5">
                <ActivityTimeline deal={deal} ownerName={ownerProfile?.display_name ?? null} />
              </TabsContent>
            </Tabs>
          </main>
        </div>
        )}

        {isHomeowner && (
          <div className="bg-card border border-border rounded-2xl p-6 shadow-sm">
            <Tabs defaultValue="documents" className="w-full">
              <TabsList className="bg-background border border-border rounded-xl p-1 h-auto">
                <TabsTrigger value="documents" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-4 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5">
                  <FolderOpen className="size-3.5" /> Documents
                </TabsTrigger>
                <TabsTrigger value="orders" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-4 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5">
                  <ShoppingBag className="size-3.5" /> Orders
                </TabsTrigger>
                <TabsTrigger value="activity" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-4 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5">
                  <ActivityIcon className="size-3.5" /> Activity
                </TabsTrigger>
              </TabsList>
              <TabsContent value="documents" className="mt-5">
                <DocumentVault deal={deal} onDocsChange={() => refetch()} />
              </TabsContent>
              <TabsContent value="orders" className="mt-5">
                <OrdersList dealId={dealId} />
              </TabsContent>
              <TabsContent value="activity" className="mt-5">
                <ActivityTimeline deal={deal} ownerName={ownerProfile?.display_name ?? null} />
              </TabsContent>
            </Tabs>
          </div>
        )}

        {isHomeowner && (
          <div className="flex justify-center pt-2">
            <button
              onClick={async () => {
                if (!(await confirm({ title: "Remove this property?", description: `Remove "${deal.address}" from your dashboard. This cannot be undone.`, confirmLabel: "Remove property", destructive: true }))) return;
                const { error } = await supabase.from("deals").delete().eq("id", dealId);
                if (error) return toast.error(error.message);
                toast.success("Property removed");
                qc.invalidateQueries({ queryKey: ["deals"] });
                navigate({ to: "/deals" });
              }}
              className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground hover:text-destructive transition"
            >
              Remove this property
            </button>
          </div>
        )}
      </div>
    </>
  );
}

/* ============================== LANDOWNER JOURNEY ============================== */


const LANDOWNER_STEP_BLUEPRINT: { n: number; title: string; helper: string; ctaLabel: string; ctaPrompt: string }[] = [
  {
    n: 1,
    title: "What You Can Build",
    helper: "We start by figuring out what's actually allowed on your lot — the zoning, the size, and a first read on whether it pencils out. Low-stakes, fast, and the answer shapes everything else.",
    ctaLabel: "Start your feasibility",
    ctaPrompt: "Run a feasibility check on my property and walk me through what I can build.",
  },
  {
    n: 2,
    title: "Cost & Budget",
    helper: "Now we put real numbers on it — what the build is likely to cost, what it could be worth when done, and whether the gap is worth the effort. No surprises later.",
    ctaLabel: "Review the numbers with me",
    ctaPrompt: "Walk me through the cost and budget for my property in plain English.",
  },
  {
    n: 3,
    title: "Buying the Property",
    helper: "Skip this step if the land is already yours. Otherwise, this is where we negotiate, run site diligence (survey, soils, utilities), and close — so there are no surprises before design starts.",
    ctaLabel: "I already own this property",
    ctaPrompt: "I already own this property — please skip the acquisition steps and continue.",
  },
  {
    n: 4,
    title: "Design & Engineering",
    helper: "Time to turn the plan into real drawings. An architect and engineers produce a permit-ready set — detailed enough for the city to review and a builder to price.",
    ctaLabel: "Request a design",
    ctaPrompt: "Help me request a design for my property — what should I tell the architect?",
  },
  {
    n: 5,
    title: "Permitting & Approvals",
    helper: "Your plans go to the city. Expect a few rounds of corrections — totally normal. Once cleared, you pay fees and pull the building permit. That's the green light.",
    ctaLabel: "Get permitting help",
    ctaPrompt: "Help me understand the permitting process for my property and what to expect.",
  },
  {
    n: 6,
    title: "Get Competitive Quotes",
    helper: "Now we line up your builder. Send the approved plans to a few qualified general contractors, compare bids apples-to-apples, and lock the final budget and schedule before breaking ground.",
    ctaLabel: "Request quotes from builders",
    ctaPrompt: "Help me get competitive quotes from general contractors for my property.",
  },
];

type StepStat = { total: number; done: number };

function landownerCurrentStep(opts: {
  status: string;
  decision: string | null;
  hasProject: boolean;
  stepStats: StepStat[];
}): number {
  if (opts.hasProject) return 6;
  for (let n = 1; n <= 6; n++) {
    const s = opts.stepStats[n - 1] ?? { total: 0, done: 0 };
    const hasAny = s.total > 0;
    const allDone = hasAny && s.done === s.total;
    if (!allDone) {
      if (!hasAny) {
        if (opts.status === "Underwriting" || opts.status === "Strategy") return Math.max(n, 2);
        if (opts.status === "Feasibility") return Math.max(n, 1);
        if (opts.status === "Decision" && opts.decision === "Go") return Math.max(n, 4);
      }
      return n;
    }
  }
  return 6;
}

function LandownerJourney({
  deal,
  dealId,
  currentStatus,
  decision,
  hasProject,
  checklistByStage,
  strategyKey,
  onOpenDetails,
  renderDetails,
}: {
  deal: {
    id: string;
    address: string | null;
    arv_estimate: number | null;
    max_buildable_sf?: number | null;
    subject_program?: unknown;
    feasibility_data?: unknown;
  };
  dealId: string;
  currentStatus: string;
  decision: string | null;
  hasProject: boolean;
  checklistByStage: ReadonlyMap<number, ReadonlyArray<{ done: boolean }>>;
  strategyKey: string;
  onOpenDetails: () => void;
  renderDetails: () => React.ReactNode;
}) {
  const firstName = useFirstName();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [designDialogOpen, setDesignDialogOpen] = useState(false);
  const stepStats: StepStat[] = Array.from({ length: 6 }, (_, i) => {
    const items = checklistByStage.get(i + 1) ?? [];
    return { total: items.length, done: items.filter((it) => it.done).length };
  });
  const currentStep = landownerCurrentStep({ status: currentStatus, decision, hasProject, stepStats });

  // Friendly cost numbers driven by the same computeBudget used in the underwriting panel
  const budget = computeBudget(
    {
      max_buildable_sf: deal.max_buildable_sf ?? null,
      arv_estimate: deal.arv_estimate ?? null,
      feasibility_data: deal.feasibility_data,
    },
    strategyKey,
  );

  const { data: acquisition } = useQuery({
    queryKey: ["deal_acquisition", deal.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deal_acquisition")
        .select("purchase_price")
        .eq("deal_id", deal.id)
        .maybeSingle();
      if (error) throw error;
      return data as { purchase_price: number | null } | null;
    },
  });
  const acqPrice = Number(acquisition?.purchase_price) || 0;
  const totalCost = acqPrice + budget.total;

  const triggerCta = (step: typeof LANDOWNER_STEP_BLUEPRINT[number]) => {
    openForeman({
      prefill: `${step.ctaPrompt} (Property: ${deal.address ?? "my property"}, deal id ${dealId})`,
    });
  };

  return (
    <div className="space-y-6">
      {/* Friendly greeting */}
      <div className="bg-gradient-to-br from-primary/[0.04] via-amber-50/40 to-amber-100/30 dark:via-amber-950/10 dark:to-amber-900/10 border border-amber-200/50 dark:border-amber-800/30 rounded-2xl px-6 py-5">
        <p className="text-sm text-foreground/85 leading-relaxed">
          <span className="font-display font-bold text-foreground">Hi {firstName} —</span>{" "}
          you're on <span className="font-semibold text-amber-700 dark:text-amber-400">Step {currentStep} of 6</span>.{" "}
          {currentStep === 1
            ? "Let's start by figuring out what you can build."
            : currentStep === 6
            ? "Almost there — let's get builders bidding so you can break ground."
            : "Here's exactly what's next."}
        </p>
      </div>

      {/* Plain-language summary cards — feasibility & cost translated into simple sentences */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <PlainLanguageFeasibilityCard
          deal={{
            max_buildable_sf: deal.max_buildable_sf ?? null,
            subject_program: deal.subject_program,
            feasibility_data: deal.feasibility_data,
          }}
        />
        <PlainLanguageCostCard
          totalCost={totalCost}
          hardCost={budget.hard}
          softCost={budget.soft}
          contingency={budget.contingency}
          acquisition={acqPrice}
          arv={budget.arv}
        />
      </div>

      {/* Horizontal progress tracker */}
      <div className="bg-card border border-border rounded-2xl px-5 py-6 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display font-bold text-base text-foreground">Your rebuild journey</h2>
          <span className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground">
            {Math.round(((currentStep - 1) / 6) * 100)}% started
          </span>
        </div>
        <ol className="relative flex items-start justify-between gap-1 sm:gap-2">
          {LANDOWNER_STEP_BLUEPRINT.map((step, i) => {
            const isDone = step.n < currentStep;
            const isActive = step.n === currentStep;
            return (
              <li key={step.n} className="relative flex-1 min-w-0 flex flex-col items-center">
                {i < LANDOWNER_STEP_BLUEPRINT.length - 1 && (
                  <div
                    className={`absolute top-4 left-[calc(50%+18px)] right-[calc(-50%+18px)] h-0.5 ${
                      step.n < currentStep ? "bg-amber-400" : "bg-border"
                    }`}
                    aria-hidden
                  />
                )}
                <a
                  href={`#step-${step.n}`}
                  className={`relative z-10 size-9 rounded-full flex items-center justify-center text-xs font-display font-bold transition shrink-0 ${
                    isActive
                      ? "bg-amber-400 text-[hsl(220_50%_12%)] ring-4 ring-amber-200/60 dark:ring-amber-500/20"
                      : isDone
                      ? "bg-primary text-primary-foreground"
                      : "bg-background border-2 border-border text-muted-foreground"
                  }`}
                >
                  {isDone ? <CheckCircle2 className="size-4" /> : step.n}
                </a>
                <div className="mt-2.5 text-center px-1 hidden sm:block">
                  <div
                    className={`text-[10.5px] font-display font-bold uppercase tracking-wider leading-tight ${
                      isActive ? "text-amber-700 dark:text-amber-400" : isDone ? "text-foreground/70" : "text-muted-foreground"
                    }`}
                  >
                    {step.title}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Reassurance — flat fees, open-book financials, site cameras */}
      <ReassuranceCards />

      {/* Vertical timeline — one CTA per step */}
      <ol className="space-y-3">
        {LANDOWNER_STEP_BLUEPRINT.map((step) => {
          const isDone = step.n < currentStep;
          const isActive = step.n === currentStep;
          const isUpcoming = step.n > currentStep;
          return (
            <li key={step.n} id={`step-${step.n}`} className="scroll-mt-24">
              <div
                className={`rounded-2xl border transition overflow-hidden ${
                  isActive
                    ? "bg-card border-amber-300/70 dark:border-amber-700/50 shadow-md shadow-amber-200/30 dark:shadow-none"
                    : isDone
                    ? "bg-card/60 border-border"
                    : "bg-card/40 border-border/60"
                }`}
              >
                <div className="flex items-start gap-4 p-5">
                  <div
                    className={`size-10 rounded-full flex items-center justify-center font-display font-bold text-sm shrink-0 ${
                      isActive
                        ? "bg-amber-400 text-[hsl(220_50%_12%)]"
                        : isDone
                        ? "bg-primary text-primary-foreground"
                        : "bg-background border border-border text-muted-foreground"
                    }`}
                  >
                    {isDone ? <CheckCircle2 className="size-5" /> : step.n}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3
                        className={`font-display font-bold text-base ${
                          isUpcoming ? "text-muted-foreground" : "text-foreground"
                        }`}
                      >
                        {step.title}
                      </h3>
                      {isActive && (
                        <span className="text-[10px] font-display font-bold uppercase tracking-widest px-2 py-0.5 rounded-full bg-amber-400 text-[hsl(220_50%_12%)]">
                          You're here
                        </span>
                      )}
                      {isDone && (
                        <span className="text-[10px] font-display font-bold uppercase tracking-widest px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                          Done
                        </span>
                      )}
                    </div>
                    <p
                      className={`mt-2 text-sm leading-relaxed ${
                        isUpcoming ? "text-muted-foreground/80" : "text-foreground/75"
                      }`}
                    >
                      {step.helper}
                    </p>
                    {((isActive || isDone) || step.n === 4) && (
                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        {step.n === 4 ? (
                          <button
                            onClick={() => setDesignDialogOpen(true)}
                            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-display font-bold transition shadow-sm ${
                              isActive
                                ? "bg-amber-400 text-[hsl(220_50%_12%)] hover:bg-amber-300 shadow-amber-200/40 dark:shadow-none"
                                : "bg-background border border-border text-foreground/80 hover:border-primary/40 hover:text-primary"
                            }`}
                          >
                            Request a design
                            <span aria-hidden>→</span>
                          </button>
                        ) : (
                          <button
                            onClick={() => triggerCta(step)}
                            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-display font-bold transition shadow-sm ${
                              isActive
                                ? "bg-amber-400 text-[hsl(220_50%_12%)] hover:bg-amber-300 shadow-amber-200/40 dark:shadow-none"
                                : "bg-background border border-border text-foreground/80 hover:border-primary/40 hover:text-primary"
                            }`}
                          >
                            {step.ctaLabel}
                            <span aria-hidden>→</span>
                          </button>
                        )}
                        {step.n === 4 && (
                          <button
                            onClick={() => triggerCta(step)}
                            className="text-xs font-mono uppercase tracking-widest text-muted-foreground hover:text-primary"
                          >
                            or ask the guide first
                          </button>
                        )}
                      </div>
                    )}
                    {(isActive || isDone) && step.n === 1 && (
                      <WhatYouCanBuildSummary
                        deal={{
                          max_buildable_sf: deal.max_buildable_sf ?? null,
                          arv_estimate: deal.arv_estimate ?? null,
                          subject_program: deal.subject_program,
                          feasibility_data: deal.feasibility_data,
                        }}
                        estCost={totalCost}
                      />
                    )}
                    {(isActive || isDone) && step.n === 2 && (
                      <YourCostEstimateSummary
                        totalCost={totalCost}
                        hardCost={budget.hard}
                        softCost={budget.soft}
                        contingency={budget.contingency}
                        acquisition={acqPrice}
                      />
                    )}
                    {step.n === 4 && <DesignRequestStatusCard dealId={dealId} />}
                    {isUpcoming && step.n !== 4 && (
                      <p className="mt-3 text-xs text-muted-foreground/80 italic">
                        Unlocks after step {step.n - 1}.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      {/* Property details — collapsible disclosure */}
      <Collapsible open={detailsOpen} onOpenChange={setDetailsOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="w-full bg-card border border-border rounded-2xl px-5 py-4 flex items-center justify-between hover:border-primary/40 transition text-left"
          >
            <div>
              <div className="font-display font-bold text-sm">Property details</div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Zoning, lot size, buildable envelope, cost & budget. Optional — for when you want to dig in.
              </p>
            </div>
            {detailsOpen ? <ChevronUp className="size-4 text-muted-foreground" /> : <ChevronDown className="size-4 text-muted-foreground" />}
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-4">
          {renderDetails()}
          <div className="mt-3 text-right">
            <button
              onClick={onOpenDetails}
              className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground hover:text-primary"
            >
              Edit build details →
            </button>
          </div>
        </CollapsibleContent>
      </Collapsible>

      <RequestDesignDialog
        open={designDialogOpen}
        onOpenChange={setDesignDialogOpen}
        dealId={dealId}
      />
    </div>
  );
}

/* ============================== STAGE CHEVRON BAR ============================== */


function StageChevronBar({ current, onChange, isHomeowner }: { current: PipelineStage; onChange: (s: PipelineStage) => void; isHomeowner?: boolean }) {
  const STAGE_LABELS_LANDOWNER: Record<PipelineStage, string> = {
    New: "New",
    Feasibility: "What You Can Build",
    Strategy: "Cost & Budget",
    Underwriting: "Cost & Budget",
    Decision: "Is this worth doing?",
  };
  const currentIdx = PIPELINE_STAGES.indexOf(current);
  return (
    <div className="flex items-stretch w-full overflow-x-auto rounded-lg border border-border bg-background">
      {PIPELINE_STAGES.map((stage, i) => {
        const done = i < currentIdx;
        const active = i === currentIdx;
        return (
          <button
            key={stage}
            onClick={() => onChange(stage)}
            className={`relative flex-1 min-w-[110px] px-4 py-2.5 text-xs font-display font-bold uppercase tracking-wider transition
              ${active ? "bg-primary text-primary-foreground" : done ? "bg-primary/10 text-primary" : "bg-transparent text-muted-foreground hover:bg-accent/40"}
              ${i === 0 ? "" : "pl-7"}
              ${i === PIPELINE_STAGES.length - 1 ? "" : "pr-7"}
            `}
            style={{
              clipPath:
                i === 0
                  ? "polygon(0 0, calc(100% - 14px) 0, 100% 50%, calc(100% - 14px) 100%, 0 100%)"
                  : i === PIPELINE_STAGES.length - 1
                  ? "polygon(0 0, 100% 0, 100% 100%, 0 100%, 14px 50%)"
                  : "polygon(0 0, calc(100% - 14px) 0, 100% 50%, calc(100% - 14px) 100%, 0 100%, 14px 50%)",
            }}
          >
            <span className="inline-flex items-center gap-1.5">
              {done && <CheckCircle2 className="size-3.5" />}
              {isHomeowner ? STAGE_LABELS_LANDOWNER[stage] : stage}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function DecisionPill({
  label,
  active,
  tone,
  onClick,
}: {
  label: string;
  active: boolean;
  tone: "emerald" | "red" | "amber";
  onClick: () => void;
}) {
  const toneActive =
    tone === "emerald"
      ? "bg-emerald-500 text-white border-emerald-500"
      : tone === "red"
      ? "bg-red-500 text-white border-red-500"
      : "bg-amber-500 text-white border-amber-500";
  const toneIdle =
    tone === "emerald"
      ? "text-emerald-600 border-emerald-500/30 hover:bg-emerald-500/10"
      : tone === "red"
      ? "text-red-600 border-red-500/30 hover:bg-red-500/10"
      : "text-amber-600 border-amber-500/30 hover:bg-amber-500/10";
  return (
    <button
      onClick={onClick}
      className={`text-xs font-display font-bold uppercase tracking-wider px-3.5 py-2 rounded-lg border transition ${
        active ? toneActive : `bg-background ${toneIdle}`
      }`}
    >
      {label}
    </button>
  );
}

/* ============================== LEFT RAIL PANELS ============================== */

function DetailPanel({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
      <header className="px-5 py-3 border-b border-border/60 flex items-center gap-2 bg-muted/30">
        {icon && <span className="text-muted-foreground">{icon}</span>}
        <h3 className="font-display font-bold text-[11px] uppercase tracking-widest text-foreground/70">{title}</h3>
      </header>
      <div className="p-5 space-y-3">{children}</div>
    </section>
  );
}

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 min-h-[32px]">
      <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground shrink-0">{label}</span>
      <div className="text-sm font-medium text-foreground text-right min-w-0 flex-1">{value}</div>
    </div>
  );
}

function EditableInput({
  value,
  onChange,
  onBlur,
  type = "text",
  suffix,
  compact,
}: {
  value: unknown;
  onChange: (v: string) => void;
  onBlur?: () => void;
  type?: string;
  suffix?: string;
  compact?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-1 justify-end w-full">
      <input
        type={type}
        value={(value as string | number | null | undefined) ?? ""}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        className={`${compact ? "w-14" : "w-full"} bg-transparent border-0 border-b border-transparent hover:border-border focus:border-primary focus:outline-none px-1 py-0.5 text-sm font-medium text-right text-foreground`}
      />
      {suffix && <span className="text-[10px] font-mono uppercase text-muted-foreground">{suffix}</span>}
    </span>
  );
}

function SetbackDiagram({ front, side, rear }: { front: number; side: number; rear: number }) {
  const max = Math.max(front, side, rear, 10);
  const pad = Math.min(28, (max > 0 ? 28 : 0));
  return (
    <div className="py-3">
      <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">Setbacks (top-down)</div>
      <div className="relative aspect-[4/3] w-full rounded-lg bg-muted/40 border border-dashed border-border overflow-hidden">
        <div
          className="absolute bg-primary/20 border-2 border-primary/60 rounded-sm"
          style={{
            top: `${pad}%`,
            left: `${pad}%`,
            right: `${pad}%`,
            bottom: `${pad}%`,
          }}
        />
        <span className="absolute top-1.5 left-1/2 -translate-x-1/2 text-[10px] font-mono text-muted-foreground">
          Front {front || "—"}′
        </span>
        <span className="absolute bottom-1.5 left-1/2 -translate-x-1/2 text-[10px] font-mono text-muted-foreground">
          Rear {rear || "—"}′
        </span>
        <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-[10px] font-mono text-muted-foreground rotate-[-90deg] origin-left translate-x-2">
          Side {side || "—"}′
        </span>
      </div>
    </div>
  );
}

function computeBudget(
  deal: { max_buildable_sf: number | null; arv_estimate: number | null; feasibility_data: unknown },
  strategyKey: string,
) {
  const preset = STRATEGY_PRESETS.find((p) => p.id === strategyKey) ?? STRATEGY_PRESETS[0];
  const fd = (deal.feasibility_data ?? {}) as Record<string, unknown>;
  const envelope = (fd.max_buildable_envelope ?? {}) as Record<string, unknown>;
  const bldgSf = Number(deal.max_buildable_sf) || Number(envelope.max_buildable_sf) || 0;
  const arv = Math.round((Number(deal.arv_estimate) || 0) * preset.arvMult);
  const hard = bldgSf > 0 ? bldgSf * preset.hardPerSf : Math.round(arv * 0.55);
  const soft = Math.round(hard * preset.softPct);
  const contingency = Math.round((hard + soft) * 0.05);
  const total = hard + soft + contingency;
  return { bldgSf, hard, soft, contingency, total, arv, hardPerSf: preset.hardPerSf };
}

function UnderwritingPanel({
  deal,
  form,
  set,
  save,
  num,
  strategyKey,
  setStrategyKey,
  isHomeowner,
  onRequestBuildDetails,
}: {
  deal: {
    id: string;
    max_buildable_sf: number | null;
    arv_estimate: number | null;
    feasibility_data: unknown;
    arv_status?: string | null;
    arv_assumptions?: unknown;
  };
  form: Record<string, unknown>;
  set: (k: string, v: unknown) => void;
  save: (overrides?: Record<string, unknown>) => Promise<void>;
  num: (v: unknown) => number | null;
  strategyKey: string;
  setStrategyKey: (k: string) => void;
  isHomeowner?: boolean;
  onRequestBuildDetails?: () => void;
}) {
  const qc = useQueryClient();
  const merged = { ...deal, max_buildable_sf: (form.max_buildable_sf as number | null) ?? deal.max_buildable_sf, arv_estimate: (form.arv_estimate as number | null) ?? deal.arv_estimate };
  const budget = useMemo(() => computeBudget(merged, strategyKey), [merged, strategyKey]);

  // Source of truth for the acquisition price is deal_acquisition.purchase_price
  // (populated by the contract uploader / manual entry in the Acquisition Hub).
  const { data: acquisition } = useQuery({
    queryKey: ["deal_acquisition", deal.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deal_acquisition")
        .select("id, purchase_price")
        .eq("deal_id", deal.id)
        .maybeSingle();
      if (error) throw error;
      return data as { id: string; purchase_price: number | null } | null;
    },
  });

  const [localAcq, setLocalAcq] = useState<number | "" | null>(null);
  useEffect(() => {
    setLocalAcq(acquisition?.purchase_price ?? "");
  }, [acquisition?.purchase_price]);

  const acq = Number(localAcq || acquisition?.purchase_price || 0);
  const totalProject = acq + budget.total;
  const profit = budget.arv - totalProject;
  const roi = totalProject > 0 ? (profit / totalProject) * 100 : 0;

  const saveAcq = async () => {
    const next = localAcq === "" || localAcq == null ? null : Number(localAcq);
    if (next === (acquisition?.purchase_price ?? null)) return;
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return;
    const { error } = await supabase
      .from("deal_acquisition")
      .upsert(
        { deal_id: deal.id, owner_id: u.user.id, purchase_price: next } as never,
        { onConflict: "deal_id" },
      );
    if (error) { toast.error(error.message); return; }
    qc.invalidateQueries({ queryKey: ["deal_acquisition", deal.id] });
    toast.success("Acquisition price saved");
  };

  return (
    <section className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
      <header className="px-5 py-3 border-b border-border/60 flex items-center gap-2 bg-muted/30">
        <TrendingUp className="size-3.5 text-muted-foreground" />
        <h3 className="font-display font-bold text-[11px] uppercase tracking-widest text-foreground/70">
          {isHomeowner ? "Cost & Budget" : "Underwriting"}
        </h3>
      </header>

      {/* Strategy toggle */}
      <div className="px-5 pt-4">
        <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">Strategy</div>
        <div className="grid grid-cols-3 gap-1 p-1 bg-muted/50 rounded-lg">
          {STRATEGY_PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => setStrategyKey(p.id)}
              className={`text-[11px] font-display font-bold uppercase tracking-wider px-2 py-1.5 rounded-md transition ${
                strategyKey === p.id
                  ? "bg-card text-primary shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="p-5 space-y-3">
        <DetailRow label={isHomeowner ? "What you paid (or will pay) for the land" : "Acquisition Price"} value={
          <EditableInput
            value={localAcq ?? ""}
            onChange={(v) => setLocalAcq(v === "" ? "" : Number(v))}
            onBlur={saveAcq}
            type="number"
            suffix="$"
          />
        } />

        <DetailRow label="Build Cost" value={<span className="font-mono">{money(budget.hard)}</span>} />
        <DetailRow label="Soft Costs" value={<span className="font-mono text-muted-foreground">{money(budget.soft)}</span>} />
        <DetailRow label="Contingency" value={<span className="font-mono text-muted-foreground">{money(budget.contingency)}</span>} />
        <div className="border-t border-border/60 pt-3">
          <DetailRow label={isHomeowner ? "Total Cost to Build" : "Total Deal Cost"} value={<span className="font-mono font-bold">{money(totalProject)}</span>} />
        </div>
        <ArvDisclosure
          arvStatus={(deal.arv_status as string | null | undefined) ?? null}
          arvAssumptions={deal.arv_assumptions}
          onRequestBuildDetails={onRequestBuildDetails}
        />

        {(() => {
          const arvStatus = (deal.arv_status as string | null | undefined) ?? null;
          const arvLabel = isHomeowner ? "Estimated Home Value When Done" : "ARV";

          if (arvStatus === "deferred") {
            return (
              <DetailRow
                label={arvLabel}
                value={
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-muted-foreground italic">—</span>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={() => onRequestBuildDetails?.()}
                    >
                      Run ARV
                    </Button>
                    <button
                      type="button"
                      onClick={() => onRequestBuildDetails?.()}
                      className="text-xs text-primary underline-offset-2 hover:underline cursor-pointer"
                    >
                      Add property details
                    </button>
                  </div>
                }
              />
            );
          }

          return (
            <DetailRow
              label={arvLabel}
              value={
                <div className="flex items-center gap-2">
                  <EditableInput
                    value={form.arv_estimate}
                    onChange={(v) => set("arv_estimate", num(v))}
                    onBlur={() => save()}
                    type="number"
                    suffix="$"
                  />
                  {arvStatus === "verified" && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200 px-2 py-0.5 text-[10px] font-display font-bold uppercase tracking-wider">
                      <CheckCircle2 className="size-3" />
                      Verified
                    </span>
                  )}
                </div>
              }
            />
          );
        })()}

        {/* Pro-forma return metrics — hidden for landowners */}
        {!isHomeowner && (
          <div className="mt-4 rounded-xl p-4 bg-gradient-to-br from-primary/10 via-primary/5 to-accent-amber/10 border border-primary/20">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Projected ROI</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className={`font-display font-bold text-4xl ${roi >= 15 ? "text-emerald-600" : roi >= 0 ? "text-accent-amber" : "text-red-500"}`}>
                {roi.toFixed(1)}%
              </span>
              <span className="text-xs font-mono text-muted-foreground">
                {profit >= 0 ? "+" : ""}{money(profit)}
              </span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

/* ============================== ROADMAP PHASE ============================== */

type ChecklistTask = { id: string; title: string; done: boolean };

function RoadmapPhase({
  stage,
  stageState = "upcoming",
  isLast,
  services,
  orderedServiceIds,
  onOrder,
  tasks,
  onAddTask,
  onToggleTask,
  onRenameTask,
  onDeleteTask,
  onSkip,
  defaultOpen,
  children,
}: {
  stage: RoadmapStage;
  stageState?: "upcoming" | "active" | "complete";
  isLast: boolean;
  services: ServiceRow[];
  orderedServiceIds: Set<string>;
  onOrder: (s: ServiceRow) => void;
  tasks: ChecklistTask[];
  onAddTask: (title: string) => void | Promise<void>;
  onToggleTask: (id: string, done: boolean) => void | Promise<void>;
  onRenameTask: (id: string, title: string) => void | Promise<void>;
  onDeleteTask: (id: string) => void | Promise<void>;
  onSkip: () => void | Promise<void>;
  defaultOpen?: boolean;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(!!defaultOpen);
  const [newTask, setNewTask] = useState("");
  const doneCount = tasks.filter((t) => t.done).length;

  const isComplete = stageState === "complete";
  const isActive = stageState === "active";
  const isUpcoming = stageState === "upcoming";

  const bubbleClass = isComplete
    ? "bg-emerald-500 text-white shadow-[0_0_0_4px_theme(colors.emerald.500/15%)]"
    : isActive
    ? "bg-primary text-primary-foreground shadow-[0_0_0_4px_theme(colors.primary/15%)] animate-[pulse_2.4s_ease-in-out_infinite]"
    : "bg-muted text-muted-foreground border border-border";

  const cardClass = isComplete
    ? "border-emerald-500/25 bg-emerald-500/[0.03]"
    : isActive
    ? "border-primary/40 bg-primary/[0.04] shadow-sm"
    : open
    ? "border-border bg-muted/20"
    : "border-transparent hover:bg-muted/30";

  const connectorClass = isComplete ? "bg-emerald-500/60" : isActive ? "bg-primary/30" : "bg-border";

  return (
    <li className="relative pl-14 pb-6 last:pb-0">
      {/* connecting line */}
      {!isLast && (
        <span className={`absolute left-[19px] top-12 bottom-0 w-px ${connectorClass}`} aria-hidden />
      )}

      {/* step number bubble */}
      <span
        className={`absolute left-0 top-1 size-10 rounded-full flex items-center justify-center font-display font-bold text-sm ring-4 ring-card transition ${bubbleClass}`}
      >
        {isComplete ? (
          <CheckCircle2 className="size-5" />
        ) : isActive ? (
          <Sparkles className="size-4" />
        ) : (
          <span className={isUpcoming ? "opacity-60" : ""}>{stage.n}</span>
        )}
      </span>

      <Collapsible open={open} onOpenChange={setOpen}>
        <div className={`rounded-2xl border transition ${cardClass}`}>
          <CollapsibleTrigger className="w-full flex items-center gap-3 p-3 text-left">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`font-display font-semibold text-[15px] ${isUpcoming ? "text-muted-foreground" : "text-foreground"}`}>{stage.title}</span>
                {isActive && (
                  <span className="text-[9px] font-display font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-primary/15 text-primary border border-primary/30">
                    In Progress
                  </span>
                )}
                {isComplete && (
                  <span className="text-[9px] font-display font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                    Complete
                  </span>
                )}
                {isUpcoming && (
                  <span className="text-[9px] font-display font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border">
                    Upcoming
                  </span>
                )}
                <Popover>
                  <PopoverTrigger
                    asChild
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span
                      className="size-5 inline-flex items-center justify-center rounded-full text-muted-foreground hover:text-primary hover:bg-primary/10 transition cursor-pointer"
                      role="button"
                      aria-label={`What is ${stage.title}?`}
                    >
                      <Info className="size-3.5" />
                    </span>
                  </PopoverTrigger>
                  <PopoverContent
                    side="top"
                    align="start"
                    className="max-w-xs text-sm leading-relaxed bg-card border-border"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="font-display font-bold text-xs uppercase tracking-wider text-primary mb-1.5">
                      {stage.title}
                    </div>
                    <p className="text-foreground/80">{stage.explainer}</p>
                  </PopoverContent>
                </Popover>
                {stage.skippable && (
                  <span className="text-[9px] font-display font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-accent-amber/15 text-accent-amber-deep border border-accent-amber/30">
                    Skippable
                  </span>
                )}
              </div>
              <div className="text-[13px] text-muted-foreground mt-0.5 leading-snug">{stage.subtitle}</div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {tasks.length > 0 && (
                <span className="text-[11px] font-mono text-muted-foreground">
                  {doneCount}/{tasks.length}
                </span>
              )}
              {open ? <ChevronUp className="size-4 text-muted-foreground" /> : <ChevronDown className="size-4 text-muted-foreground" />}
            </div>
          </CollapsibleTrigger>

          <CollapsibleContent>
            <div className="px-4 pb-5 pt-1 space-y-5">
              <MarketplaceSuggestionCard services={services} orderedServiceIds={orderedServiceIds} />
              {children}
              {/* TASKS */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Tasks</div>
                  {stage.skippable && !isComplete && (
                    <button
                      onClick={onSkip}
                      className="inline-flex items-center gap-1 text-[10px] font-display font-bold uppercase tracking-wider text-muted-foreground hover:text-primary transition"
                    >
                      <SkipForward className="size-3" /> I already own this
                    </button>
                  )}
                </div>
                <ul className="space-y-1">
                  {tasks.length === 0 && (
                    <li className="text-xs text-muted-foreground italic py-1">No tasks yet — add your first one below.</li>
                  )}
                  {tasks.map((t) => (
                    <TaskRow
                      key={t.id}
                      task={t}
                      onToggle={(done) => onToggleTask(t.id, done)}
                      onRename={(title) => onRenameTask(t.id, title)}
                      onDelete={() => onDeleteTask(t.id)}
                    />
                  ))}
                </ul>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newTask.trim()) return;
                    void onAddTask(newTask);
                    setNewTask("");
                  }}
                  className="mt-2 flex items-center gap-2"
                >
                  <Plus className="size-3.5 text-muted-foreground" />
                  <input
                    value={newTask}
                    onChange={(e) => setNewTask(e.target.value)}
                    placeholder="Add a task…"
                    className="flex-1 bg-transparent border-0 border-b border-transparent focus:border-primary focus:outline-none text-sm py-1 placeholder:text-muted-foreground/60"
                  />
                  {newTask.trim() && (
                    <button
                      type="submit"
                      className="text-[10px] font-display font-bold uppercase tracking-wider px-2.5 py-1 rounded-md bg-primary text-primary-foreground hover:opacity-90"
                    >
                      Add
                    </button>
                  )}
                </form>
              </div>

              {/* AVAILABLE SERVICES */}
              {services.length > 0 && (
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
                    Need help? Order a service
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {services.map((s) => {
                      const ordered = orderedServiceIds.has(s.id);
                      const isFullFeasibility = s.category === "feasibility" && /full feasibility/i.test(s.name);

                      if (isFullFeasibility) {
                        return (
                          <div
                            key={s.id}
                            className={`w-full rounded-xl border p-4 transition ${
                              ordered
                                ? "bg-emerald-500/5 border-emerald-500/30"
                                : "bg-card border-border hover:border-primary/40"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3 flex-wrap">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-display font-bold text-sm text-foreground">{s.name}</span>
                                  <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                                    {servicePrice(s)}
                                  </span>
                                  {ordered && (
                                    <span className="text-[10px] font-display font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700">
                                      In Progress
                                    </span>
                                  )}
                                </div>
                                <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                                  A senior underwriter-grade review of this property, covering:
                                </p>
                                <ul className="mt-2 space-y-1 text-xs text-foreground/85">
                                  <li className="flex gap-2">
                                    <span className="text-primary shrink-0">•</span>
                                    Zoning &amp; entitlement pathway analysis
                                  </li>
                                  <li className="flex gap-2">
                                    <span className="text-primary shrink-0">•</span>
                                    Buildable envelope &amp; density options
                                  </li>
                                  <li className="flex gap-2">
                                    <span className="text-primary shrink-0">•</span>
                                    ARV &amp; comparable sales
                                  </li>
                                  <li className="flex gap-2">
                                    <span className="text-primary shrink-0">•</span>
                                    Preliminary cost framing
                                  </li>
                                  <li className="flex gap-2">
                                    <span className="text-primary shrink-0">•</span>
                                    Risk &amp; mitigants assessment with a HOLD/GO recommendation
                                  </li>
                                </ul>
                                <p className="mt-3 text-[11px] font-mono text-muted-foreground">
                                  Delivered to your team within 48 hours, pending municipal cooperation.
                                </p>
                              </div>
                              {!ordered && (
                                <button
                                  onClick={() => onOrder(s)}
                                  className="shrink-0 text-[10px] font-display font-bold uppercase tracking-wider px-3 py-1.5 rounded-md bg-primary text-primary-foreground hover:opacity-90"
                                >
                                  Order Report
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={s.id}
                          className={`flex items-center gap-3 px-3 py-2 rounded-full border transition ${
                            ordered
                              ? "bg-emerald-500/5 border-emerald-500/30"
                              : "bg-card border-border hover:border-primary/40"
                          }`}
                        >
                          {ordered ? <CheckCircle2 className="size-3.5 text-emerald-600" /> : <Circle className="size-3.5 text-muted-foreground" />}
                          <span className="text-xs font-medium">{s.name}</span>
                          <span className="text-xs font-mono text-muted-foreground">{servicePrice(s)}</span>
                          {ordered ? (
                            <span className="text-[10px] font-display font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700">
                              In Progress
                            </span>
                          ) : (
                            <button
                              onClick={() => onOrder(s)}
                              className="text-[10px] font-display font-bold uppercase tracking-wider px-2.5 py-1 rounded-md bg-primary text-primary-foreground hover:opacity-90"
                            >
                              Order
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </CollapsibleContent>
        </div>
      </Collapsible>
    </li>
  );
}

function MarketplaceSuggestionCard({
  services,
  orderedServiceIds,
}: {
  services: ServiceRow[];
  orderedServiceIds: Set<string>;
}) {
  if (!services.length) return null;
  // Prefer a BuildOS first-party service, otherwise the first listed for the stage.
  const featured = services.find((s) => s.type === "buildos") ?? services[0];
  const ordered = orderedServiceIds.has(featured.id);
  const priceLabel = servicePrice(featured);
  const categoryLabel = featured.category
    ? featured.category.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
    : featured.type === "buildos"
    ? "BuildOS Service"
    : "Vendor Service";

  return (
    <div className="rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/[0.06] via-card to-card overflow-hidden shadow-sm">
      <div className="px-4 py-4 sm:px-5 sm:py-4 flex items-start gap-3">
        <span className="size-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0 ring-1 ring-primary/20">
          <Store className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-mono uppercase tracking-widest text-primary/80">
            From the Marketplace
          </div>
          <div className="mt-0.5 flex items-center gap-2 flex-wrap">
            <span className="font-display font-bold text-[15px] text-foreground leading-tight">
              {featured.name}
            </span>
            <span className="text-[10px] font-display font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border">
              {categoryLabel}
            </span>
            {ordered && (
              <span className="text-[10px] font-display font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                Ordered
              </span>
            )}
          </div>
          {featured.description && (
            <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed line-clamp-2">
              {featured.description}
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <span className="text-sm font-mono font-semibold text-foreground">{priceLabel}</span>
            <Link
              to="/marketplace"
              className="inline-flex items-center gap-1 text-[11px] font-display font-bold uppercase tracking-wider text-primary hover:underline"
            >
              See in Marketplace <ArrowRight className="size-3.5" />
            </Link>
            {services.length > 1 && (
              <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                +{services.length - 1} more for this step
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}



function TaskRow({
  task,
  onToggle,
  onRename,
  onDelete,
}: {
  task: ChecklistTask;
  onToggle: (done: boolean) => void | Promise<void>;
  onRename: (title: string) => void | Promise<void>;
  onDelete: () => void | Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(task.title);
  useEffect(() => setDraft(task.title), [task.title]);

  const commit = () => {
    setEditing(false);
    if (draft.trim() && draft.trim() !== task.title) void onRename(draft);
    else setDraft(task.title);
  };

  return (
    <li className="group flex items-center gap-2.5 py-1">
      <button
        onClick={() => onToggle(!task.done)}
        className={`size-4 rounded-full border flex items-center justify-center shrink-0 transition ${
          task.done
            ? "bg-emerald-500 border-emerald-500 text-white"
            : "border-muted-foreground/40 hover:border-primary"
        }`}
        aria-label={task.done ? "Mark incomplete" : "Mark complete"}
      >
        {task.done && <CheckCircle2 className="size-3" />}
      </button>
      {editing ? (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") { setDraft(task.title); setEditing(false); }
          }}
          className="flex-1 bg-transparent border-b border-primary text-sm py-0.5 focus:outline-none"
        />
      ) : (
        <button
          onDoubleClick={() => setEditing(true)}
          onClick={() => setEditing(true)}
          className={`flex-1 text-left text-sm py-0.5 truncate ${task.done ? "line-through text-muted-foreground" : "text-foreground"}`}
        >
          {task.title}
        </button>
      )}
      <button
        onClick={async () => { if (await confirm({ title: "Delete task?", confirmLabel: "Delete", destructive: true })) void onDelete(); }}
        className="opacity-0 group-hover:opacity-100 transition text-muted-foreground hover:text-red-500 shrink-0"
        aria-label="Delete task"
      >
        <Trash2 className="size-3.5" />
      </button>
    </li>
  );
}



/* ============================== PERMIT AI CARD ============================== */

type PermitCheck = { item: string; status: "Pass" | "Flag" | "Unknown"; note: string };
type PermitResult = {
  revision_probability_pct: number;
  risk_level: "Low" | "Medium" | "High";
  compliance_checks: PermitCheck[];
  likely_correction_items: string[];
  summary: string;
};
function riskColor(risk: PermitResult["risk_level"]) {
  if (risk === "Low") return "text-emerald-500";
  if (risk === "Medium") return "text-amber-500";
  return "text-red-500";
}

function PermitAICard({
  deal,
  dealId,
  onSaved,
}: {
  deal: { strategy: string | null; zoning_code: string | null; city: string | null; state: string | null; address: string; permit_ai_result: unknown };
  dealId: string;
  onSaved: () => void;
}) {
  const [running, setRunning] = useState(false);
  const strategy = deal.strategy?.trim();
  if (!strategy) return null;
  const result = (deal.permit_ai_result as PermitResult | null) ?? null;

  const run = async () => {
    setRunning(true);
    try {
      const jurisdiction = [deal.city, deal.state].filter(Boolean).join(", ");
      const plan_summary = `Address ${deal.address}; strategy: ${strategy}`;
      const { data, error } = await supabase.functions.invoke("permit-ai", {
        body: { zoning_code: deal.zoning_code, strategy, jurisdiction, plan_summary },
      });
      if (error) throw error;
      const { error: upErr } = await supabase.from("deals").update({ permit_ai_result: data as never }).eq("id", dealId);
      if (upErr) throw upErr;
      toast.success("Permit AI check complete");
      onSaved();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Permit check failed");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="bg-card border border-border rounded-2xl p-6 shadow-sm">
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-display font-bold text-lg">Permit AI Check</h2>
        <Button onClick={run} disabled={running} size="sm">
          {running ? "Running…" : result ? "Re-run Check" : "Run Permit Check"}
        </Button>
      </div>
      {!result ? (
        <p className="text-sm text-muted-foreground">
          Run an AI compliance pre-check against typical zoning and building-code requirements for your strategy.
        </p>
      ) : (
        <div className="space-y-6">
          <div className="flex items-baseline gap-4">
            <div className={`font-display font-bold text-5xl ${riskColor(result.risk_level)}`}>
              {Math.round(result.revision_probability_pct)}%
            </div>
            <div>
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Revision Probability</div>
              <div className={`text-sm font-semibold ${riskColor(result.risk_level)}`}>{result.risk_level} Risk</div>
            </div>
          </div>
          <div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">Compliance Checks</div>
            <ul className="space-y-2">
              {result.compliance_checks.map((c, i) => (
                <li key={i} className="flex items-start gap-3 text-sm">
                  <span className={`shrink-0 inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                    c.status === "Pass" ? "bg-emerald-500/15 text-emerald-500"
                    : c.status === "Flag" ? "bg-amber-500/15 text-amber-500"
                    : "bg-muted text-muted-foreground"
                  }`}>{c.status}</span>
                  <div>
                    <div className="font-medium">{c.item}</div>
                    <div className="text-xs text-muted-foreground">{c.note}</div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          {result.likely_correction_items.length > 0 && (
            <div>
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">Likely Correction Items</div>
              <ul className="list-disc pl-5 space-y-1 text-sm text-foreground">
                {result.likely_correction_items.map((it, i) => <li key={i}>{it}</li>)}
              </ul>
            </div>
          )}
          <div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">Summary</div>
            <p className="text-sm text-muted-foreground leading-relaxed">{result.summary}</p>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================== DOCUMENT VAULT WITH FOLDERS ============================== */

type DocItem = {
  id: string;
  name: string;
  url?: string;
  added_at: string;
  size?: number;
  type?: string;
  category?: string;
  folder?: string;
  storage_path?: string;
};

const FOLDER_COLOR_MAP: Record<string, { bg: string; text: string; ring: string }> = {
  "Building Plans": { bg: "bg-blue-500/10", text: "text-blue-600 dark:text-blue-400", ring: "ring-blue-500/20" },
  "Bills & Invoices": { bg: "bg-amber-500/10", text: "text-amber-600 dark:text-amber-400", ring: "ring-amber-500/20" },
  "Paid Bills & Receipts": { bg: "bg-emerald-500/10", text: "text-emerald-600 dark:text-emerald-400", ring: "ring-emerald-500/20" },
  "Vendor Quotes & Estimates": { bg: "bg-violet-500/10", text: "text-violet-600 dark:text-violet-400", ring: "ring-violet-500/20" },
  "Contracts & Legal": { bg: "bg-indigo-500/10", text: "text-indigo-600 dark:text-indigo-400", ring: "ring-indigo-500/20" },
  "Permits & Compliance": { bg: "bg-rose-500/10", text: "text-rose-600 dark:text-rose-400", ring: "ring-rose-500/20" },
  "Surveys & Environmental": { bg: "bg-teal-500/10", text: "text-teal-600 dark:text-teal-400", ring: "ring-teal-500/20" },
};

const SUGGESTED_FOLDERS = [
  "Building Plans",
  "Bills & Invoices",
  "Paid Bills & Receipts",
  "Vendor Quotes & Estimates",
  "Contracts & Legal",
  "Permits & Compliance",
  "Surveys & Environmental",
  "Job Photos & Daily Logs",
];

function DocumentVault({
  deal,
  onDocsChange,
}: {
  deal: { id: string; documents: unknown; custom_folders?: unknown };
  onDocsChange?: () => void;
}) {
  const docs = useMemo<DocItem[]>(() => {
    return Array.isArray(deal.documents) ? (deal.documents as DocItem[]) : [];
  }, [deal.documents]);

  const [currentFolder, setCurrentFolder] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [newFolderModalOpen, setNewFolderModalOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [movingDoc, setMovingDoc] = useState<DocItem | null>(null);
  const [selectedDocForExtract, setSelectedDocForExtract] = useState<DocItem | null>(null);

  // Combine default smart folders + user custom folders + any existing doc folder names
  const allFolders = useMemo(() => {
    const custom = getDealCustomFolders(deal.id);
    const fromDocs = docs.map((d) => d.folder || autoDetectDocumentFolder(d.name, d.category)).filter(Boolean);
    const combined = Array.from(new Set([...DEFAULT_DOCUMENT_FOLDERS, ...custom, ...fromDocs]));
    return combined;
  }, [deal.id, docs]);

  // Compute document count and size per folder
  const folderStats = useMemo(() => {
    const map: Record<string, { count: number; size: number }> = {};
    for (const f of allFolders) {
      map[f] = { count: 0, size: 0 };
    }
    for (const d of docs) {
      const f = d.folder || autoDetectDocumentFolder(d.name, d.category);
      if (!map[f]) map[f] = { count: 0, size: 0 };
      map[f].count += 1;
      map[f].size += d.size || 0;
    }
    return map;
  }, [allFolders, docs]);

  function formatBytes(bytes?: number) {
    if (!bytes) return "0 B";
    const k = 1024;
    const sizes = ["Bytes", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
  }

  function getDocIcon(name: string) {
    const ext = name.split(".").pop()?.toLowerCase();
    if (ext === "dwg" || ext === "dxf" || ext === "rvt" || ext === "ifc") {
      return <Layers className="size-4 text-amber-500 shrink-0" />;
    }
    if (ext === "xlsx" || ext === "xls" || ext === "csv") {
      return <FileSpreadsheet className="size-4 text-emerald-500 shrink-0" />;
    }
    if (ext === "png" || ext === "jpg" || ext === "jpeg" || ext === "webp") {
      return <ImageIcon className="size-4 text-blue-500 shrink-0" />;
    }
    if (ext === "zip" || ext === "7z") {
      return <FolderArchive className="size-4 text-purple-500 shrink-0" />;
    }
    return <FileText className="size-4 text-primary shrink-0" />;
  }

  const handleCreateFolder = async (folderName: string) => {
    const name = folderName.trim();
    if (!name) return toast.error("Please enter a folder name.");
    setIsCreatingFolder(true);
    try {
      await createDealCustomFolder({ dealId: deal.id, folderName: name });
      toast.success(`Created folder "📁 ${name}"`);
      setNewFolderName("");
      setNewFolderModalOpen(false);
      setCurrentFolder(name);
      if (onDocsChange) onDocsChange();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to create folder.";
      toast.error(msg);
    } finally {
      setIsCreatingFolder(false);
    }
  };

  const handleDeleteFolder = async (folderName: string) => {
    const ok = await confirm({
      title: "Delete Folder",
      description: `Are you sure you want to remove folder "${folderName}"? Documents inside will be kept in your vault.`,
      confirmLabel: "Delete Folder",
      destructive: true,
    });
    if (!ok) return;

    try {
      await deleteDealCustomFolder({ dealId: deal.id, folderName });
      toast.success(`Removed folder "${folderName}"`);
      if (currentFolder === folderName) setCurrentFolder(null);
      if (onDocsChange) onDocsChange();
    } catch (err) {
      toast.error("Failed to remove folder");
    }
  };

  const handleMoveDoc = async (doc: DocItem, targetFolder: string) => {
    try {
      await moveDealDocumentToFolder({
        dealId: deal.id,
        docId: doc.id,
        targetFolder: targetFolder === "root" ? undefined : targetFolder,
      });
      toast.success(`Moved "${doc.name}" to 📁 ${targetFolder === "root" ? "Vault Root" : targetFolder}`);
      setMovingDoc(null);
      if (onDocsChange) onDocsChange();
    } catch (err) {
      toast.error("Failed to move document");
    }
  };

  const downloadFile = async (doc: DocItem) => {
    if (doc.url) {
      window.open(doc.url, "_blank");
      return;
    }
    if (doc.storage_path) {
      const { data } = await supabase.storage.from("deal-files").createSignedUrl(doc.storage_path, 60 * 60);
      if (data?.signedUrl) window.open(data.signedUrl, "_blank");
      else toast.error("Could not generate download URL");
    } else {
      toast.error("File URL unavailable");
    }
  };

  const handleDeleteDoc = async (doc: DocItem) => {
    const ok = await confirm({
      title: "Delete Document",
      description: `Are you sure you want to delete "${doc.name}" from this property vault?`,
      confirmLabel: "Delete Document",
      destructive: true,
    });
    if (!ok) return;

    try {
      await deleteDealDocument({
        dealId: deal.id,
        docId: doc.id,
        storagePath: doc.storage_path,
      });
      toast.success(`Deleted "${doc.name}" successfully`);
      if (onDocsChange) onDocsChange();
    } catch (err) {
      toast.error("Failed to delete document");
    }
  };

  const handleExtractClick = async (doc: DocItem) => {
    let docUrl = doc.url;
    if (!docUrl && doc.storage_path) {
      const { data } = await supabase.storage.from("deal-files").createSignedUrl(doc.storage_path, 3600);
      if (data?.signedUrl) docUrl = data.signedUrl;
    }
    setSelectedDocForExtract({ ...doc, url: docUrl });
  };

  // Filter documents based on currentFolder and search query
  const displayedDocs = useMemo(() => {
    let list = docs;
    if (currentFolder) {
      list = list.filter((d) => (d.folder || autoDetectDocumentFolder(d.name, d.category)) === currentFolder);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          (d.category && d.category.toLowerCase().includes(q)) ||
          (d.folder && d.folder.toLowerCase().includes(q))
      );
    }
    return list;
  }, [docs, currentFolder, searchQuery]);

  return (
    <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-sm">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5 pb-4 border-b border-border">
        <div>
          <h2 className="font-display font-bold text-lg mb-1 flex items-center gap-2">
            <FolderOpen className="size-5 text-primary" /> Document Vault
            <span className="text-xs font-mono font-medium px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
              {docs.length} {docs.length === 1 ? "file" : "files"}
            </span>
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Blueprints, invoices, estimates, permits, and contracts organized into project folders.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setNewFolderModalOpen(true)}
            className="rounded-xl text-xs font-semibold gap-1.5 border-border hover:bg-accent/60"
          >
            <FolderPlus className="size-3.5 text-primary" /> New Folder
          </Button>

          <Button
            onClick={() => setUploadModalOpen(true)}
            className="brand-gradient text-white font-display font-bold text-xs uppercase tracking-wider px-4 py-2 rounded-xl shrink-0 shadow-md shadow-primary/20 hover:opacity-95 transition"
          >
            <Upload className="size-3.5 mr-1.5" /> Upload Document
          </Button>
        </div>
      </div>

      {/* Navigation Breadcrumb / Search row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
          {currentFolder ? (
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setCurrentFolder(null)}
                className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 transition"
              >
                <ChevronLeft className="size-4" /> Vault Root
              </button>
              <span className="text-muted-foreground">/</span>
              <span className="text-primary inline-flex items-center gap-1.5">
                <Folder className="size-4 text-primary" /> {currentFolder}
              </span>
              <span className="text-xs font-mono text-muted-foreground ml-1">
                ({displayedDocs.length})
              </span>
            </div>
          ) : (
            <span className="text-xs font-display font-bold uppercase tracking-wider text-muted-foreground">
              Folders &amp; Files
            </span>
          )}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search documents…"
            className="pl-8 text-xs h-8 bg-background border-border rounded-lg"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
      </div>

      {/* Root View: Folders Grid */}
      {!currentFolder && !searchQuery && (
        <div className="mb-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {allFolders.map((folderName) => {
              const stats = folderStats[folderName] || { count: 0, size: 0 };
              const color = FOLDER_COLOR_MAP[folderName] || {
                bg: "bg-primary/10",
                text: "text-primary",
                ring: "ring-primary/20",
              };
              const isCustom = getDealCustomFolders(deal.id).includes(folderName);

              return (
                <div
                  key={folderName}
                  onClick={() => setCurrentFolder(folderName)}
                  className="group relative cursor-pointer bg-background hover:bg-primary/[0.03] border border-border hover:border-primary/40 rounded-xl p-3.5 transition-all shadow-xs flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`size-10 rounded-xl ${color.bg} ${color.text} ring-1 ${color.ring} flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform`}
                    >
                      <Folder className="size-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold font-display text-foreground group-hover:text-primary transition truncate">
                        {folderName}
                      </div>
                      <div className="text-[10px] font-mono text-muted-foreground mt-0.5">
                        {stats.count} {stats.count === 1 ? "file" : "files"}
                        {stats.size > 0 ? ` · ${formatBytes(stats.size)}` : ""}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {isCustom && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteFolder(folderName);
                        }}
                        title="Delete custom folder"
                        className="opacity-0 group-hover:opacity-100 p-1 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md transition"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                    <span className="text-muted-foreground/50 group-hover:text-primary transition">
                      <ArrowRight className="size-3.5" />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Documents List — Only shown when inside a folder or during search */}
      {(currentFolder || searchQuery) && (
        <div>
          {displayedDocs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-8 text-center bg-muted/10">
              <FolderOpen className="size-8 text-muted-foreground mx-auto mb-2" />
              <p className="text-xs font-semibold text-foreground mb-1">
                {currentFolder ? `No documents in "📁 ${currentFolder}" yet` : "No documents match your search"}
              </p>
              <p className="text-[11px] text-muted-foreground mb-3 max-w-sm mx-auto">
                {currentFolder
                  ? `Upload blueprints, invoices, estimates, or contracts directly to ${currentFolder}.`
                  : "Try searching with a different filename, extension, or category."}
              </p>
              {currentFolder && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setUploadModalOpen(true)}
                  className="rounded-lg text-xs font-semibold"
                >
                  <Upload className="size-3 mr-1.5 text-primary" /> Upload to this Folder
                </Button>
              )}
            </div>
          ) : (
            <ul className="space-y-2">
              {displayedDocs.map((d) => {
                const assignedFolder = d.folder || autoDetectDocumentFolder(d.name, d.category);
                return (
                  <li
                    key={d.id}
                    className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl border border-border bg-background hover:border-primary/40 transition shadow-xs group"
                  >
                    {getDocIcon(d.name)}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-foreground truncate">{d.name}</span>
                        {assignedFolder && (
                          <span className="px-1.5 py-0.5 rounded-md bg-muted text-muted-foreground text-[9px] font-mono uppercase tracking-wider flex items-center gap-1">
                            <Folder className="size-2.5" /> {assignedFolder}
                          </span>
                        )}
                        {d.category && (
                          <span className="px-1.5 py-0.5 rounded-md bg-primary/10 text-primary text-[9px] font-mono font-semibold uppercase tracking-wider">
                            {d.category}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-muted-foreground flex items-center gap-2 mt-0.5">
                        <span>Added {new Date(d.added_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</span>
                        {d.size ? <span>· {formatBytes(d.size)}</span> : null}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleExtractClick(d)}
                        title="Extract line items to cost estimate using Claude AI"
                        className="text-[11px] font-semibold h-7 px-2.5 gap-1 text-amber-700 dark:text-amber-400 border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 rounded-lg transition"
                      >
                        <Sparkles className="size-3 text-amber-500" /> Extract
                      </Button>

                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => downloadFile(d)}
                        className="text-[11px] font-medium h-7 px-2 gap-1 text-primary hover:text-primary hover:bg-primary/10 rounded-lg"
                      >
                        <Download className="size-3" /> Download
                      </Button>

                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => setMovingDoc(d)}
                        title="Move to Folder"
                        className="size-7 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-lg"
                      >
                        <FolderInput className="size-3.5" />
                      </Button>

                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDeleteDoc(d)}
                        title="Delete Document"
                        className="size-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Upload Modal */}
      <DocumentUploadModal
        open={uploadModalOpen}
        onOpenChange={setUploadModalOpen}
        dealId={deal.id}
        targetFolder={currentFolder || undefined}
        availableFolders={allFolders}
        onSuccess={() => {
          if (onDocsChange) onDocsChange();
        }}
      />

      {/* Extraction Modal */}
      <DocumentExtractionModal
        open={!!selectedDocForExtract}
        onOpenChange={(open) => {
          if (!open) setSelectedDocForExtract(null);
        }}
        docName={selectedDocForExtract?.name ?? ""}
        docId={selectedDocForExtract?.id ?? ""}
        docUrl={selectedDocForExtract?.url}
        storagePath={selectedDocForExtract?.storage_path}
        dealId={deal.id}
        category={selectedDocForExtract?.category}
      />

      {/* Create Folder Dialog */}
      <Dialog open={newFolderModalOpen} onOpenChange={setNewFolderModalOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl p-6 bg-card border border-border shadow-xl">
          <DialogHeader>
            <DialogTitle className="font-display text-lg font-bold flex items-center gap-2">
              <FolderPlus className="size-5 text-primary" /> Create New Folder
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Create a custom folder for this property to organize submittals, vendor files, or permits.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div>
              <label className="text-xs font-semibold text-foreground uppercase tracking-wider block mb-1">
                Folder Name
              </label>
              <Input
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="e.g. Electrical Submittals, Phase 1 Drawings…"
                className="text-sm rounded-lg"
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleCreateFolder(newFolderName);
                }}
              />
            </div>

            <div>
              <div className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider mb-1.5">
                Suggested Presets:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SUGGESTED_FOLDERS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setNewFolderName(s)}
                    className="text-[11px] px-2.5 py-1 rounded-full border border-border bg-muted/40 hover:bg-primary/10 hover:border-primary/30 text-foreground transition"
                  >
                    + {s}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setNewFolderModalOpen(false)}
              disabled={isCreatingFolder}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => handleCreateFolder(newFolderName)}
              disabled={!newFolderName.trim() || isCreatingFolder}
              className="brand-gradient text-white font-semibold"
            >
              {isCreatingFolder ? <Loader2 className="size-3.5 animate-spin mr-1" /> : <Plus className="size-3.5 mr-1" />}
              Create Folder
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Move Document Dialog */}
      <Dialog open={!!movingDoc} onOpenChange={(open) => !open && setMovingDoc(null)}>
        <DialogContent className="sm:max-w-md rounded-2xl p-6 bg-card border border-border shadow-xl">
          <DialogHeader>
            <DialogTitle className="font-display text-lg font-bold flex items-center gap-2">
              <FolderInput className="size-5 text-primary" /> Move Document
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Select destination folder for "{movingDoc?.name}".
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 py-2 max-h-60 overflow-y-auto">
            {allFolders.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => movingDoc && handleMoveDoc(movingDoc, f)}
                className="w-full flex items-center justify-between p-2.5 rounded-xl border border-border hover:border-primary/40 hover:bg-primary/5 text-left text-xs font-medium transition"
              >
                <span className="flex items-center gap-2">
                  <Folder className="size-4 text-primary" /> {f}
                </span>
                <span className="text-[10px] font-mono text-muted-foreground">
                  {folderStats[f]?.count || 0} files
                </span>
              </button>
            ))}
          </div>

          <DialogFooter className="pt-2">
            <Button variant="outline" size="sm" onClick={() => setMovingDoc(null)}>
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ============================== ACTIVITY TIMELINE ============================== */

function ActivityTimeline({
  deal,
  ownerName,
}: {
  deal: { created_at: string; updated_at: string; status: string; decision: string | null };
  ownerName: string | null;
}) {
  const events = [
    { ts: deal.created_at, title: "Deal created", detail: `Added by ${ownerName ?? "—"}`, tone: "primary" as const },
    { ts: deal.updated_at, title: `Stage: ${deal.status}`, detail: deal.decision ? `Decision marked ${deal.decision}` : "Updated", tone: "amber" as const },
  ].sort((a, b) => new Date(b.ts).getTime() - new Date(a.ts).getTime());

  return (
    <div className="bg-card border border-border rounded-2xl p-6 shadow-sm">
      <h2 className="font-display font-bold text-lg mb-1">Activity</h2>
      <p className="text-sm text-muted-foreground mb-6">A timeline of changes and notes on this deal.</p>
      <ol className="space-y-5">
        {events.map((e, i) => (
          <li key={i} className="flex gap-4">
            <div className="flex flex-col items-center">
              <div className={`size-2.5 rounded-full mt-1.5 ${e.tone === "primary" ? "bg-primary" : "bg-accent-amber"}`} />
              {i < events.length - 1 && <div className="w-px flex-1 bg-border mt-1" />}
            </div>
            <div className="flex-1 pb-2">
              <div className="text-sm font-semibold text-foreground">{e.title}</div>
              <div className="text-xs text-muted-foreground mt-0.5">{e.detail}</div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground mt-1">
                {new Date(e.ts).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ============================== SUBJECT PROGRAM PANEL ============================== */

type ProductTypeOpt = "SFD" | "townhome" | "condo" | "duplex" | "multifamily" | "ADU";
type FinishLevelOpt = "basic" | "standard" | "premium" | "luxury";

const PRODUCT_TYPE_OPTIONS: { value: ProductTypeOpt; label: string }[] = [
  { value: "SFD", label: "Single-Family Detached" },
  { value: "townhome", label: "Townhome" },
  { value: "condo", label: "Condo" },
  { value: "duplex", label: "Duplex" },
  { value: "multifamily", label: "Multifamily" },
  { value: "ADU", label: "ADU" },
];

const FINISH_LEVEL_OPTIONS: { value: FinishLevelOpt; label: string }[] = [
  { value: "basic", label: "Basic" },
  { value: "standard", label: "Standard" },
  { value: "premium", label: "Premium" },
  { value: "luxury", label: "Luxury" },
];

function SubjectProgramPanel({
  deal,
  dealId,
  forceOpen = false,
  onClose,
}: {
  deal: Record<string, unknown>;
  dealId: string;
  forceOpen?: boolean;
  onClose?: () => void;
}) {
  const qc = useQueryClient();
  const arvStatus = (deal.arv_status as string | null | undefined) ?? null;
  const [dismissed, setDismissed] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [productType, setProductType] = useState<ProductTypeOpt | "">("");
  const [livingSf, setLivingSf] = useState<string>("");
  const [bedrooms, setBedrooms] = useState<string>("");
  const [bathrooms, setBathrooms] = useState<string>("");
  const [stories, setStories] = useState<string>("");
  const [hasPool, setHasPool] = useState(false);
  const [finishLevel, setFinishLevel] = useState<FinishLevelOpt | "">("");
  const [grossSf, setGrossSf] = useState<string>("");

  // Visibility: by default hide once ARV is computed; forceOpen overrides for
  // the "Enter build details" CTA in the preliminary-ARV disclosure.
  const defaultVisible = arvStatus === null || arvStatus === "deferred";
  if (!forceOpen && !defaultVisible) return null;
  if (!forceOpen && dismissed) return null;

  const userField = <T,>(value: T | null) =>
    value === null || value === undefined || (typeof value === "string" && value === "")
      ? { value: null, source: "user_provided" as const }
      : { value, source: "user_provided" as const };

  const toNum = (s: string): number | null => {
    if (s.trim() === "") return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  };

  const canSave =
    productType !== "" &&
    toNum(livingSf) !== null &&
    toNum(bedrooms) !== null &&
    toNum(bathrooms) !== null;

  const handleSave = async () => {
    if (!canSave || submitting) return;
    setSubmitting(true);
    try {
      const subject_program = {
        product_type: userField<ProductTypeOpt>(productType ? (productType as ProductTypeOpt) : null),
        finished_living_sf: userField<number>(toNum(livingSf)),
        gross_construction_sf: userField<number>(toNum(grossSf)),
        bedrooms: userField<number>(toNum(bedrooms)),
        bathrooms: userField<number>(toNum(bathrooms)),
        stories: userField<number>(toNum(stories)),
        has_pool: userField<boolean>(hasPool),
        finish_level: userField<FinishLevelOpt>(finishLevel ? (finishLevel as FinishLevelOpt) : null),
        lot_size_sf: { value: null, source: "user_provided" as const },
        other_amenities: { value: null, source: "user_provided" as const },
      };

      const { error } = await supabase
        .from("deals")
        .update({ subject_program, arv_status: "ready" } as never)
        .eq("id", dealId);
      if (error) throw error;

      // ARV is a separate, not-yet-built step (initial feasibility only
      // covers zoning + county data — see foreman-feasibility.ts). This used
      // to fire the old two-pass job's ARV pass via /api/foreman/process,
      // which no longer exists. Save the build details for whenever the ARV
      // step lands rather than silently no-op-ing against a dead endpoint.
      toast.success("Build details saved — ARV will use these once that step is available.");
      qc.invalidateQueries({ queryKey: ["deal", dealId] });
      onClose?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save build details");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="bg-card border border-primary/30 rounded-2xl shadow-sm overflow-hidden">
      <header className="px-5 py-3 border-b border-border/60 bg-primary/5">
        <h3 className="font-display font-bold text-sm text-foreground">
          Enter build details for an accurate ARV
        </h3>
        <p className="text-xs text-muted-foreground mt-1">
          Tell us what you plan to build. This ensures ARV reflects your actual project, not assumptions.
        </p>
      </header>

      <div className="p-5 space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="sp-product-type">Product Type</Label>
          <Select value={productType} onValueChange={(v) => setProductType(v as ProductTypeOpt)}>
            <SelectTrigger id="sp-product-type">
              <SelectValue placeholder="Select product type" />
            </SelectTrigger>
            <SelectContent>
              {PRODUCT_TYPE_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="sp-living-sf">Finished Living SF</Label>
            <Input id="sp-living-sf" type="number" inputMode="numeric" value={livingSf} onChange={(e) => setLivingSf(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sp-gross-sf">Gross Construction SF</Label>
            <Input id="sp-gross-sf" type="number" inputMode="numeric" value={grossSf} onChange={(e) => setGrossSf(e.target.value)} placeholder="Optional" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sp-beds">Bedrooms</Label>
            <Input id="sp-beds" type="number" inputMode="numeric" value={bedrooms} onChange={(e) => setBedrooms(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sp-baths">Bathrooms</Label>
            <Input id="sp-baths" type="number" inputMode="decimal" step="0.5" value={bathrooms} onChange={(e) => setBathrooms(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sp-stories">Stories</Label>
            <Input id="sp-stories" type="number" inputMode="numeric" value={stories} onChange={(e) => setStories(e.target.value)} placeholder="Optional" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sp-finish">Finish Level</Label>
            <Select value={finishLevel} onValueChange={(v) => setFinishLevel(v as FinishLevelOpt)}>
              <SelectTrigger id="sp-finish">
                <SelectValue placeholder="Optional" />
              </SelectTrigger>
              <SelectContent>
                {FINISH_LEVEL_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Checkbox id="sp-pool" checked={hasPool} onCheckedChange={(c) => setHasPool(c === true)} />
          <Label htmlFor="sp-pool" className="cursor-pointer">Has Pool</Label>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
          <Button variant="ghost" size="sm" onClick={() => { setDismissed(true); onClose?.(); }} disabled={submitting}>
            Skip for now
          </Button>
          <Button size="sm" onClick={handleSave} disabled={!canSave || submitting}>
            {submitting ? "Saving…" : "Save & Run ARV"}
          </Button>
        </div>
      </div>
    </section>
  );
}

/* ============================== ARV DISCLOSURE ============================== */

const ARV_FIELD_LABELS: Record<string, string> = {
  product_type: "Product type",
  finished_living_sf: "Finished living SF",
  gross_construction_sf: "Gross construction SF",
  bedrooms: "Bedrooms",
  bathrooms: "Bathrooms",
  stories: "Stories",
  has_pool: "Has pool",
  finish_level: "Finish level",
  lot_size_sf: "Lot size SF",
  other_amenities: "Other amenities",
};

const ARV_SOURCE_LABELS: Record<string, string> = {
  public_record: "county record",
  zoning_assumption: "assumed from zoning",
  model_default: "assumed",
};

function formatArvValue(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v)) return v.length ? v.join(", ") : "—";
  if (typeof v === "number") return v.toLocaleString();
  return String(v);
}

type ArvAssumption = { field: string; value: unknown; source: string };

function ArvDisclosure({
  arvStatus,
  arvAssumptions,
  onRequestBuildDetails,
}: {
  arvStatus: string | null;
  arvAssumptions: unknown;
  onRequestBuildDetails?: () => void;
}) {
  if (arvStatus !== "preliminary") return null;

  const list: ArvAssumption[] = Array.isArray(arvAssumptions)
    ? (arvAssumptions as ArvAssumption[]).filter(
        (a) => a && typeof a === "object" && a.source !== "user_provided",
      )
    : [];

  return (
    <div className="rounded-xl border border-accent-amber/40 bg-accent-amber/10 p-4 my-2">
      <div className="font-display font-bold text-sm text-foreground">
        Preliminary ARV — based on assumptions
      </div>
      <div className="text-xs text-muted-foreground mt-1">We estimated this value using:</div>
      {list.length > 0 ? (
        <ul className="mt-2 space-y-1 text-xs text-foreground/90">
          {list.map((a, i) => (
            <li key={`${a.field}-${i}`} className="flex gap-1.5">
              <span className="text-muted-foreground">•</span>
              <span>
                <span className="font-medium">{ARV_FIELD_LABELS[a.field] ?? a.field}:</span>{" "}
                {formatArvValue(a.value)}{" "}
                <span className="text-muted-foreground">
                  ({ARV_SOURCE_LABELS[a.source] ?? a.source})
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground italic">No assumption details recorded.</p>
      )}
      <p className="text-xs text-muted-foreground mt-3">
        For a verified ARV, enter your planned build details and re-run.
      </p>
      <div className="mt-3">
        <Button size="sm" variant="outline" onClick={() => onRequestBuildDetails?.()}>
          Enter build details
        </Button>
      </div>
    </div>
  );
}

function FeasibilityStatusBanner({
  feasibilityData,
  dealId,
  onRerun,
}: {
  feasibilityData: unknown;
  dealId: string;
  onRerun: () => void;
}) {
  const [isRerunning, setIsRerunning] = useState(false);
  if (!feasibilityData || typeof feasibilityData !== "object") return null;
  const job = (feasibilityData as { job?: { status?: string; error?: string } }).job;
  const status = job?.status;

  const handleRerun = async () => {
    setIsRerunning(true);
    try {
      await rerunFeasibility(dealId);
    } catch (err) {
      console.warn("rerunFeasibility failed:", err);
    } finally {
      setIsRerunning(false);
      onRerun();
    }
  };

  if (status === "queued" || status === "running") {
    return (
      <Alert className="border-amber-500/40 bg-amber-500/10 text-foreground flex items-center justify-between p-4 rounded-xl">
        <div className="flex items-center gap-3">
          <Loader2 className="size-5 animate-spin shrink-0 text-amber-500" />
          <div>
            <AlertTitle className="text-sm font-bold text-foreground">
              {status === "queued" ? "Feasibility queued" : "Feasibility running"}
            </AlertTitle>
            <AlertDescription className="text-xs text-muted-foreground mt-0.5">
              {status === "queued"
                ? "Feasibility analysis is queued and will start shortly…"
                : "Anthropic Claude AI is searching municipal zoning code & setback rules…"}
            </AlertDescription>
          </div>
        </div>
        <Button
          size="sm"
          onClick={handleRerun}
          disabled={isRerunning}
          className="shrink-0 font-bold bg-amber-500 text-white hover:bg-amber-600 dark:bg-amber-600 dark:hover:bg-amber-700 shadow-md ml-3"
        >
          {isRerunning ? <Loader2 className="size-3.5 animate-spin mr-1.5" /> : <RefreshCw className="size-3.5 mr-1.5" />}
          Re-run Feasibility
        </Button>
      </Alert>
    );
  }

  if (status === "error") {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="size-4" />
        <AlertTitle>Feasibility analysis failed</AlertTitle>
        <AlertDescription>
          <div className="flex items-center gap-3 mt-2">
            <Button size="sm" variant="outline" onClick={handleRerun} disabled={isRerunning}>
              {isRerunning && <Loader2 className="size-4 animate-spin mr-2" />}
              Re-run Feasibility
            </Button>
          </div>
          {job?.error && (
            <p className="mt-2 text-xs text-muted-foreground">{job.error}</p>
          )}
        </AlertDescription>
      </Alert>
    );
  }

  return null;
}

function RunFeasibilityButton({
  feasibilityData,
  dealId,
  onTriggered,
}: {
  feasibilityData: unknown;
  dealId: string;
  onTriggered: () => void;
}) {
  const [isRunning, setIsRunning] = useState(false);
  const job =
    feasibilityData && typeof feasibilityData === "object"
      ? (feasibilityData as { job?: { status?: string } }).job
      : undefined;
  const status = job?.status;

  if (status === "queued" || status === "running" || isRunning) {
    return (
      <Button size="sm" variant="outline" disabled>
        <Loader2 className="size-4 animate-spin mr-2" />
        Running...
      </Button>
    );
  }

  if (feasibilityData && status !== "error" && status !== "complete" && status !== undefined) {
    return null;
  }

  const run = async () => {
    setIsRunning(true);
    await rerunFeasibility(dealId);
    setIsRunning(false);
    onTriggered();
  };

  return (
    <Button size="sm" variant="outline" onClick={run}>
      Run Feasibility
    </Button>
  );
}

// Deterministic (non-LLM) trigger — opens /api/feasibility/stream and reads
// it to completion so the caller can invalidate its cache immediately after.
// Realtime (subscribed in DealDetail) picks up the same update independent
// of this call, so other open tabs stay in sync too.
async function rerunFeasibility(dealId: string) {
  toast.info("Feasibility analysis started", {
    description: "You will be notified when the feasibility analysis is done.",
  });
  const result = await runFeasibilityStream(dealId);
  if (result.type === "complete") {
    toast.success("Feasibility analysis complete!", {
      description: "Zoning and development standards have updated.",
    });
  } else if (result.type === "error") {
    toast.error("Feasibility failed", { description: result.error });
  }
}

