import { useTaskAssignees, type TaskAssigneeOption } from "@/hooks/use-assignable-team";
import { TaskAssigneeSelect } from "@/components/task-assignee-select";
import { CustomerInvoices } from "@/components/customer-invoices";
import { AssignDealCustomer, DealCustomer } from "@/components/deal-customer";
import { BidsPanel } from "@/components/bid-workflow";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { DealDocumentVault } from "@/components/deal-document-vault";
import { PlanSetUpload } from "@/components/plan-set-upload";
import { TopBar, PrimaryButton } from "@/components/app-shell";
import { toast } from "sonner";
import { Fragment, useState, useEffect, useRef, useMemo } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { openForeman } from "@/components/floating-chat";
import { runFeasibilityStream } from "@/lib/feasibility-client";
import { OrdersList } from "@/components/orders-list";
import { DailyLogFeed, useDailyLogs } from "@/components/daily-log-feed";
import { DailyLogChat } from "@/components/daily-log-chat";
import {
  MapPin,
  Mail,
  FileSpreadsheet,
  Ruler,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Circle,
  Activity as ActivityIcon,
  ShoppingBag,
  ListChecks,
  FolderKanban,
  FolderOpen,
  TrendingUp,
  Info,
  Plus,
  Trash2,
  ClipboardList,
  SkipForward,
  Loader2,
  AlertTriangle,
  Sparkles,
  Store,
  ArrowRight,
  Calculator,
  CalendarRange,
  Download,
  ShieldCheck,
  Layers,
  Building2,
  ShieldAlert,
  Pencil,
  BarChart3,
  CircleDollarSign,
  Bot,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { usePipelineStages, isValidStageName, DEFAULT_STAGE_NAMES } from "@/hooks/use-pipeline-stages";
import { getLocalActivities } from "@/lib/activity-logger";
import { DealFinancialReport } from "@/components/deal-financial-report";
import { DealFinanceModule } from "@/components/deal-finance-module";
import { monthsBetween } from "@/lib/deal-budget";
import {
  computeUnderwriting,
  UW_DEFAULTS,
  FINANCING_TYPES,
  type UwOverrides,
  type UwSource,

} from "@/lib/underwriting-model";
import {
  exportDevelopmentBudgetPdf,
  generateDevelopmentBudgetPdf,
  exportDevelopmentBudgetExcel,
  generateDevelopmentBudgetExcel,
} from "@/lib/dev-budget-export";
import { EmailReportDialog, type ReportAttachment } from "@/components/finance/email-report-dialog";
import { OwnersRepTierDialog, type OwnersRepTier } from "@/components/owners-rep-tiers";
import { OwnersRepAgreementDialog } from "@/components/owners-rep-agreement-dialog";
import { money as fmtMoney } from "@/lib/owners-rep-agreement";
import { OwnersRepSection } from "@/components/owners-rep-section";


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
import { ForemanArvChat } from "@/components/foreman-arv-chat";
import { runArvAndDeliver, FOREMAN_FOLDER_NAME } from "@/lib/arv-run";
import { deliverFeasibilityReport } from "@/lib/feasibility-report";
import { deriveBuildableEnvelope, cleanZoningCode, cleanParcelId } from "@/lib/foreman-feasibility";
import { getDealSubdivisionRollup } from "@/lib/deal-lots.functions";
import { DesignRequestStatusCard } from "@/components/design-request-status";
import { ForemanFeasibilityView } from "@/components/foreman-feasibility-view";
import { NumericInput } from "@/components/ui/numeric-input";
import { HoldingDocumentsPanel } from "@/components/holding-documents-panel";
import { FinancingDocumentsPanel } from "@/components/financing-documents-panel";
import type { HoldingActualsRecord } from "@/lib/holding-costs.functions";
import type { FinancingActualsRecord } from "@/lib/financing-docs.functions";
import {
  useDealUnderwriting,
  STRATEGY_PRESETS,
  readOverrides,
} from "@/lib/use-deal-underwriting";



import {
  setDealLifecycle,
  ACTIVE_PROJECT_PHASES,
  DEAL_LIFECYCLE_LABELS,
  type DealLifecycle,
} from "@/lib/convert-deal";


type DealSearch = { order_id?: string; checkout?: "success" | "cancel"; tab?: string };

export const Route = createFileRoute("/_authenticated/deals/$dealId")({
  head: () => ({ meta: [{ title: "Builtraa — Deal" }] }),
  component: DealDetail,
  validateSearch: (s: Record<string, unknown>): DealSearch => ({
    order_id: typeof s.order_id === "string" ? s.order_id : undefined,
    checkout: s.checkout === "success" || s.checkout === "cancel" ? s.checkout : undefined,
    tab: typeof s.tab === "string" ? s.tab : undefined,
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

// Pipedrive-style pipeline stages for the chevron bar (customizable per company)
type PipelineStage = string;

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
    title: "Predevelopment & Bid-Out",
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

// Development phases that group the roadmap steps. Purely presentational —
// the underlying 6 stages and their checklists are unchanged.
const ROADMAP_GROUPS: { id: string; label: string; blurb: string; stages: number[] }[] = [
  {
    id: "acquisition",
    label: "Acquisition",
    blurb: "Prove the dirt works and get it under your name.",
    stages: [1, 2, 3],
  },
  {
    id: "predevelopment",
    label: "Pre-Development",
    blurb: "Draw it, get it approved, and price it before you break ground.",
    stages: [4, 5, 6],
  },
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
function isOwnersRepService(name: string) {
  const n = name.toLowerCase();
  return n.includes("owner") && n.includes("rep");
}
function servicePrice(s: ServiceRow) {
  if (isOwnersRepService(s.name)) return `From ${money(10000)}`;
  if (s.type === "vendor" && s.base_price === 0) return "Quoted";
  if (s.price_unit === "per_sf") return `From $${Number(s.base_price).toFixed(2)}/SF`;
  return money(s.base_price);
}


function DealDetail() {
  const { dealId } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const search = Route.useSearch();
  const handledOrderRef = useRef<string | null>(null);
  const isHomeowner = useIsHomeowner();

  const { data: deal, isLoading } = useQuery({
    queryKey: ["deal", dealId],
    queryFn: async () => {
      const { data, error } = await supabase.from("deals").select("*").eq("id", dealId).single();
      if (error) throw error;
      return data;
    },
  });

  const { data: subdivisionRollup } = useQuery({
    queryKey: ["deal-subdivision-rollup", dealId],
    enabled: !!dealId,
    queryFn: () => getDealSubdivisionRollup({ data: { dealId } }),
  });

  const subdivisionLot = subdivisionRollup?.lots.find((lot) => lot.id === dealId);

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
  const formRef = useRef<Record<string, unknown>>({});
  const [strategyKey, setStrategyKey] = useState<string>("build_sell");
  const [subjectPanelOpen, setSubjectPanelOpen] = useState(false);
  const [arvChatOpen, setArvChatOpen] = useState(false);
  const [ownersRepService, setOwnersRepService] = useState<ServiceRow | null>(null);
  const [ownersRepPending, setOwnersRepPending] = useState<{
    service: ServiceRow;
    tier: OwnersRepTier;
    constructionCost: number;
    summaryLine: string;
  } | null>(null);

  const handleStrategyChange = (k: string) => {
    setStrategyKey(k);
    set("strategy", k);
    void save({ strategy: k });
  };

  const [activeMainTab, setActiveMainTab] = useState<string>(search.tab || "roadmap");
  const [vaultInitialFolder, setVaultInitialFolder] = useState<string | null>(null);
  const [taskSelectionMode, setTaskSelectionMode] = useState(false);
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (search.tab) {
      setActiveMainTab(search.tab);
    }
  }, [search.tab]);

  const underwriting = useDealUnderwriting({
    dealId,
    feasibilityData: form.feasibility_data ?? deal?.feasibility_data,
    maxBuildableSf: ((form.max_buildable_sf as number | null) ?? deal?.max_buildable_sf) as number | null,
    arvEstimate: ((form.arv_estimate as number | null) ?? deal?.arv_estimate) as number | null,
    strategyKey,
    dealPurchasePrice: ((form.purchase_price as number | null) ?? (deal as Record<string, unknown>)?.purchase_price) as number | null,
  });

  const { uw: dealUw, estimateFacts: dealEstimateFacts } = underwriting;

  const currentFd = ((form.feasibility_data ?? deal?.feasibility_data ?? {}) as Record<string, unknown>) || {};
  const currentCounty = ((currentFd.county_property_data ?? {}) as Record<string, unknown>) || {};

  useEffect(() => {
    if (deal) {
      const fd = ((deal.feasibility_data ?? {}) as Record<string, unknown>) || {};
      const county = ((fd.county_property_data ?? {}) as Record<string, unknown>) || {};
      const derivedEnv = ((fd.derived_envelope ?? {}) as Record<string, unknown>) || {};
      const zoningEnv = ((fd.zoning_envelope ?? {}) as Record<string, unknown>) || {};
      const setbacks = ((fd.setbacks ?? {}) as Record<string, unknown>) || {};

      const extractedZoning =
        deal.zoning_code ??
        fd.zoning_code ??
        (zoningEnv as any)?.zoning_code ??
        (fd.jurisdiction as any)?.zoning ??
        (fd.zoning as any)?.code ??
        (fd.envelope as any)?.zoning_code ??
        (county as any)?.zoning ??
        null;

      const extractedLotSize =
        deal.lot_size_sf ??
        fd.lot_size_sf ??
        county.lot_size_sf ??
        zoningEnv.lot_size_sf ??
        (county.lot_width_ft && county.lot_depth_ft ? Number(county.lot_width_ft) * Number(county.lot_depth_ft) : null) ??
        null;

      const extractedApn =
        deal.apn ??
        fd.parcel_id ??
        fd.apn ??
        county.parcel_id ??
        county.apn ??
        null;

      const extractedFrontSetback =
        deal.setbacks_front ??
        setbacks.front ??
        fd.setbacks_front ??
        null;

      const extractedSideSetback =
        deal.setbacks_side ??
        setbacks.side ??
        fd.setbacks_side ??
        null;

      const extractedRearSetback =
        deal.setbacks_rear ??
        setbacks.rear ??
        fd.setbacks_rear ??
        null;

      const extractedHeight =
        deal.max_height_ft ??
        fd.max_height_ft ??
        zoningEnv.max_height_ft ??
        null;

      const extractedWidth =
        deal.max_width_ft ??
        derivedEnv.max_width_ft ??
        fd.max_width_ft ??
        null;

      const extractedDepth =
        deal.max_depth_ft ??
        derivedEnv.max_depth_ft ??
        fd.max_depth_ft ??
        null;

      const countyLotFallback = extractedLotSize ? Math.round(Number(extractedLotSize) * 0.45 * 2) : null;
      const extractedBuildable =
        deal.max_buildable_sf ??
        fd.max_buildable_sf ??
        derivedEnv.max_buildable_sf ??
        zoningEnv.max_buildable_sf ??
        countyLotFallback ??
        null;

      const cleanZoning = cleanZoningCode(deal.zoning_code) ?? cleanZoningCode(extractedZoning);
      const cleanApnVal = cleanParcelId(deal.apn) ?? cleanParcelId(extractedApn);

      const hydratedDeal = {
        ...deal,
        zoning_code: cleanZoning,
        apn: cleanApnVal,
        ...(deal.lot_size_sf == null && extractedLotSize ? { lot_size_sf: Number(extractedLotSize) } : {}),
        ...(deal.setbacks_front == null && extractedFrontSetback != null ? { setbacks_front: Number(extractedFrontSetback) } : {}),
        ...(deal.setbacks_side == null && extractedSideSetback != null ? { setbacks_side: Number(extractedSideSetback) } : {}),
        ...(deal.setbacks_rear == null && extractedRearSetback != null ? { setbacks_rear: Number(extractedRearSetback) } : {}),
        ...(deal.max_height_ft == null && extractedHeight != null ? { max_height_ft: Number(extractedHeight) } : {}),
        ...(deal.max_width_ft == null && extractedWidth != null ? { max_width_ft: Number(extractedWidth) } : {}),
        ...(deal.max_depth_ft == null && extractedDepth != null ? { max_depth_ft: Number(extractedDepth) } : {}),
        ...(deal.max_buildable_sf == null && extractedBuildable != null ? { max_buildable_sf: Number(extractedBuildable) } : {}),
      };

      setForm(hydratedDeal);
      formRef.current = hydratedDeal;
      if (deal.strategy) {
        setStrategyKey(deal.strategy);
      }
      if (deal.feasibility_data) {
        const fd = deal.feasibility_data as any;
        const patch: Record<string, unknown> = {};

        if (!deal.zoning_code || !cleanZoningCode(deal.zoning_code)) {
          const extractedZoning =
            fd.zoning_code ??
            fd.zoning_envelope?.zoning_code ??
            fd.jurisdiction?.zoning ??
            fd.zoning?.code ??
            fd.envelope?.zoning_code;
          const cleaned = cleanZoningCode(extractedZoning);
          if (cleaned) {
            patch.zoning_code = cleaned;
          }
        }

        const cleanDim = (v: unknown): number | null => {
          if (v === null || v === undefined || v === "") return null;
          if (typeof v === "number") return Number.isFinite(v) && v > 0 ? v : null;
          if (typeof v === "string") {
            const m = v.trim().match(/([0-9]+(?:\.[0-9]+)?)/);
            if (m) {
              const n = Number(m[1]);
              if (Number.isFinite(n) && n > 0) return n;
            }
          }
          return null;
        };

        const setbacksObj = (fd.setbacks && typeof fd.setbacks === "object" ? fd.setbacks : {}) as Record<string, unknown>;
        const envObj = (fd.zoning_envelope && typeof fd.zoning_envelope === "object" ? fd.zoning_envelope : (fd.envelope && typeof fd.envelope === "object" ? fd.envelope : {})) as Record<string, unknown>;
        const envSetbacks = (envObj.setbacks && typeof envObj.setbacks === "object" ? envObj.setbacks : {}) as Record<string, unknown>;

        if (deal.setbacks_front == null) {
          const f = cleanDim(setbacksObj.front ?? fd.setbacks_front ?? fd.setback_front ?? fd.front_setback ?? envSetbacks.front ?? envObj.setbacks_front ?? envObj.front);
          if (f !== null) patch.setbacks_front = f;
        }
        if (deal.setbacks_side == null) {
          const s = cleanDim(setbacksObj.side ?? fd.setbacks_side ?? fd.setback_side ?? fd.side_setback ?? envSetbacks.side ?? envObj.setbacks_side ?? envObj.side);
          if (s !== null) patch.setbacks_side = s;
        }
        if (deal.setbacks_rear == null) {
          const r = cleanDim(setbacksObj.rear ?? fd.setbacks_rear ?? fd.setback_rear ?? fd.rear_setback ?? envSetbacks.rear ?? envObj.setbacks_rear ?? envObj.rear);
          if (r !== null) patch.setbacks_rear = r;
        }

        if (deal.max_height_ft == null) {
          const h = cleanDim(fd.max_height_ft ?? envObj.max_height_ft);
          if (h !== null) patch.max_height_ft = h;
        }
        if (deal.max_buildable_sf == null) {
          const b = cleanDim(fd.max_buildable_sf ?? envObj.max_buildable_sf ?? fd.derived_envelope?.max_buildable_sf);
          if (b !== null) patch.max_buildable_sf = b;
        }
        if (deal.max_width_ft == null) {
          const w = cleanDim(fd.derived_envelope?.max_width_ft ?? envObj.max_width_ft);
          if (w !== null) patch.max_width_ft = w;
        }
        if (deal.max_depth_ft == null) {
          const d = cleanDim(fd.derived_envelope?.max_depth_ft ?? envObj.max_depth_ft);
          if (d !== null) patch.max_depth_ft = d;
        }
        if (deal.lot_size_sf == null) {
          const ls = cleanDim(fd.county_property_data?.lot_size_sf ?? fd.lot_size_sf);
          if (ls !== null) patch.lot_size_sf = ls;
        }
        if (!deal.apn || !cleanParcelId(deal.apn)) {
          const rawApn = (typeof fd.parcel_id === "string" && fd.parcel_id.trim()) ? fd.parcel_id.trim() : (typeof fd.apn === "string" && fd.apn.trim() ? fd.apn.trim() : null);
          const apn = cleanParcelId(rawApn);
          if (apn) patch.apn = apn;
        }
        if (!deal.zoning_summary) {
          const zs = (fd.research_outcome || fd.planner_notes || fd.zoning_description || fd.zoning_summary);
          if (zs && typeof zs === "string" && zs.trim()) patch.zoning_summary = zs.trim();
        }

        if (Object.keys(patch).length > 0) {
          setForm((prev) => ({ ...prev, ...patch }));
          void save(patch);
        }
      }
    }
  }, [deal]);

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

  // Deterministic trigger + auto-driving for queued / running jobs:
  // Drives the stream immediately on page load so background feasibility runs to completion.
  const drivingRef = useRef<string | null>(null);
  useEffect(() => {
    if (!deal) return;
    const job = (deal.feasibility_data as { job?: { status?: string } } | null)?.job;
    if (job?.status !== "queued" && job?.status !== "running") return;
    if (drivingRef.current === deal.id) return;
    drivingRef.current = deal.id;

    void runFeasibilityStream(deal.id)
      .then(async (result) => {
        if (result?.type === "complete") {
          try {
            const { data: updatedDeal } = await supabase
              .from("deals")
              .select("id, address, city, state, lot_size_sf, zoning_code, max_buildable_sf, feasibility_data")
              .eq("id", deal.id)
              .maybeSingle();

            if (updatedDeal) {
              const { fileName } = await deliverFeasibilityReport({
                dealId: deal.id,
                address: updatedDeal.address,
                city: updatedDeal.city,
                state: updatedDeal.state,
                lotSizeSf: updatedDeal.lot_size_sf,
                zoningCode: updatedDeal.zoning_code,
                maxBuildableSf: updatedDeal.max_buildable_sf,
                feasibilityData: (updatedDeal.feasibility_data as Record<string, unknown>) || {},
              });
              toast.success(`Feasibility report saved to Foreman folder as ${fileName}`);
            }
          } catch (deliverErr) {
            console.warn("Could not generate/deliver feasibility PDF report:", deliverErr);
          }
        }
      })
      .finally(() => {
        drivingRef.current = null;
        qc.invalidateQueries({ queryKey: ["deal", dealId] });
        qc.invalidateQueries({ queryKey: ["deal-documents", dealId] });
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
    enabled: Boolean(deal && dealId && dealId.trim()),
    queryFn: async () => {
      if (!dealId || !dealId.trim()) return null;
      const { data, error } = await supabase
        .from("projects")
        .select("id, name")
        .eq("source_deal_id", dealId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const { data: dealLinks } = useQuery({
    queryKey: ["deal", "links", dealId],
    enabled: Boolean(deal && dealId && dealId.trim()),
    queryFn: async () => {
      if (!dealId || !dealId.trim()) return { estimateId: null, scheduleId: null };
      const [est, sched] = await Promise.all([
        supabase.from("estimates").select("id").eq("deal_id", dealId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
        supabase.from("schedules").select("id").eq("deal_id", dealId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      ]);
      return {
        estimateId: (est.data?.id as string | undefined) ?? null,
        scheduleId: (sched.data?.id as string | undefined) ?? null,
      };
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
  type ChecklistItem = { id: string; deal_id: string; stage: number; title: string; done: boolean; position: number; assignee: string | null; due_date: string | null };
  const { data: checklist = [] } = useQuery({
    queryKey: ["deal-checklist", dealId],
    queryFn: async () => {
      const res = await supabase
        .from("deal_checklist_items")
        .select("id, deal_id, stage, title, done, position, assignee, due_date")
        .eq("deal_id", dealId)
        .order("stage")
        .order("position");
      if (res.error) {
        // Fallback for instances where assignee/due_date migration hasn't been executed yet
        if (res.error.message.includes("assignee") || res.error.message.includes("due_date")) {
          const fallbackRes = await supabase
            .from("deal_checklist_items")
            .select("id, deal_id, stage, title, done, position")
            .eq("deal_id", dealId)
            .order("stage")
            .order("position");
          if (fallbackRes.error) throw fallbackRes.error;
          return (fallbackRes.data ?? []).map((row) => ({
            ...row,
            assignee: null,
            due_date: null,
          })) as ChecklistItem[];
        }
        throw res.error;
      }
      return res.data as ChecklistItem[];
    },
  });
  const { data: teamMembers = [] } = useTaskAssignees();
  const checklistByStage = useMemo(() => {
    const m = new Map<number, ChecklistItem[]>();
    for (const it of checklist) {
      if (!m.has(it.stage)) m.set(it.stage, []);
      m.get(it.stage)!.push(it);
    }
    return m;
  }, [checklist]);

  // Manual checklist management: No auto-seeding in background.
  // User has full control. If checklist is empty, they can click "Add template tasks" button.

  const addChecklistItem = async (stage: number, title: string) => {
    if (!deal || !title.trim()) return;
    const { data: { user } } = await supabase.auth.getUser();
    const ownerId = user?.id || deal.owner_id;
    if (!ownerId) {
      toast.error("User session not found. Please log in again.");
      return;
    }
    const cleanTitle = title.trim();
    const pos = (checklistByStage.get(stage)?.length ?? 0);
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
    const tempItem: ChecklistItem = {
      id: tempId,
      deal_id: dealId,
      stage,
      title: cleanTitle,
      done: false,
      position: pos,
      assignee: null,
      due_date: null,
    };

    // Optimistically update React Query cache so the task instantly appears in the card view
    qc.setQueryData<ChecklistItem[]>(["deal-checklist", dealId], (prev) => [
      ...(prev ?? []),
      tempItem,
    ]);

    let insertRes = await supabase
      .from("deal_checklist_items")
      .insert({
        deal_id: dealId,
        owner_id: ownerId,
        stage,
        title: cleanTitle,
        position: pos,
        done: false,
      } as never)
      .select("id, deal_id, stage, title, done, position, assignee, due_date")
      .single();

    if (insertRes.error && (insertRes.error.message.includes("assignee") || insertRes.error.message.includes("due_date"))) {
      insertRes = await supabase
        .from("deal_checklist_items")
        .insert({
          deal_id: dealId,
          owner_id: ownerId,
          stage,
          title: cleanTitle,
          position: pos,
          done: false,
        } as never)
        .select("id, deal_id, stage, title, done, position")
        .single();
    }

    if (insertRes.error) {
      // Rollback optimistic update
      qc.setQueryData<ChecklistItem[]>(["deal-checklist", dealId], (prev) =>
        (prev ?? []).filter((it) => it.id !== tempId),
      );
      toast.error(insertRes.error.message);
      return;
    }

    if (insertRes.data) {
      const savedItem: ChecklistItem = {
        ...insertRes.data,
        assignee: (insertRes.data as { assignee?: string | null }).assignee ?? null,
        due_date: (insertRes.data as { due_date?: string | null }).due_date ?? null,
      };
      qc.setQueryData<ChecklistItem[]>(["deal-checklist", dealId], (prev) =>
        (prev ?? []).map((it) => (it.id === tempId ? savedItem : it)),
      );
    }
    qc.invalidateQueries({ queryKey: ["deal-checklist", dealId] });
    void qc.invalidateQueries({ queryKey: ["dash-checklist"] });
  };
  const toggleChecklistItem = async (id: string, done: boolean) => {
    qc.setQueryData<ChecklistItem[]>(["deal-checklist", dealId], (prev) =>
      (prev ?? []).map((it) => (it.id === id ? { ...it, done } : it)),
    );
    const { error } = await supabase.from("deal_checklist_items").update({ done } as never).eq("id", id);
    if (error) {
      toast.error(error.message);
      qc.invalidateQueries({ queryKey: ["deal-checklist", dealId] });
    } else {
      void qc.invalidateQueries({ queryKey: ["dash-checklist"] });
    }
  };
  const updateChecklistTitle = async (id: string, title: string) => {
    if (!title.trim()) return;
    const { error } = await supabase.from("deal_checklist_items").update({ title: title.trim() } as never).eq("id", id);
    if (error) { toast.error(error.message); return; }
    qc.invalidateQueries({ queryKey: ["deal-checklist", dealId] });
    void qc.invalidateQueries({ queryKey: ["dash-checklist"] });
  };
  const updateChecklistMeta = async (id: string, patch: { assignee?: string | null; due_date?: string | null }) => {
    qc.setQueryData<ChecklistItem[]>(["deal-checklist", dealId], (prev) =>
      (prev ?? []).map((it) => (it.id === id ? { ...it, ...patch } : it)),
    );
    const { error } = await supabase.from("deal_checklist_items").update(patch as never).eq("id", id);
    if (error) {
      toast.error(error.message);
      qc.invalidateQueries({ queryKey: ["deal-checklist", dealId] });
      return;
    }
    void qc.invalidateQueries({ queryKey: ["dash-checklist"] });
    if (patch.assignee !== undefined) {
      const name = teamMembers.find((member) => member.email === patch.assignee)?.name;
      toast.success(name ? `Assigned to ${name}` : "Owner cleared");
    }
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
  const deleteSelectedChecklistItems = async () => {
    const ids = [...selectedTaskIds].filter((id) => checklist.some((item) => item.id === id));
    if (ids.length === 0) {
      setTaskSelectionMode(false);
      return;
    }
    const ok = await confirm({
      title: `Delete ${ids.length} selected task${ids.length === 1 ? "" : "s"}?`,
      description: "This permanently removes the selected tasks from this deal.",
      confirmLabel: `Delete ${ids.length} task${ids.length === 1 ? "" : "s"}`,
      destructive: true,
    });
    if (!ok) return;

    const { error } = await supabase
      .from("deal_checklist_items")
      .delete()
      .eq("deal_id", dealId)
      .in("id", ids);
    if (error) {
      toast.error(error.message);
      return;
    }
    qc.setQueryData<ChecklistItem[]>(["deal-checklist", dealId], (prev) =>
      (prev ?? []).filter((item) => !ids.includes(item.id)),
    );
    setSelectedTaskIds(new Set());
    setTaskSelectionMode(false);
    try {
      localStorage.setItem(`deal_tasks_initialized_${dealId}`, "true");
    } catch {}
    toast.success(`Deleted ${ids.length} task${ids.length === 1 ? "" : "s"}`);
  };

  const deleteAllChecklistItems = async () => {
    if (checklist.length === 0) return;
    const ok = await confirm({
      title: `Delete all ${checklist.length} tasks?`,
      description: "This permanently removes all checklist tasks from this deal. They will not be recreated on reload.",
      confirmLabel: `Delete all (${checklist.length})`,
      destructive: true,
    });
    if (!ok) return;

    const { error } = await supabase
      .from("deal_checklist_items")
      .delete()
      .eq("deal_id", dealId);
    if (error) {
      toast.error(error.message);
      return;
    }
    try {
      localStorage.setItem(`deal_tasks_initialized_${dealId}`, "true");
    } catch {}
    qc.setQueryData<ChecklistItem[]>(["deal-checklist", dealId], []);
    setSelectedTaskIds(new Set());
    setTaskSelectionMode(false);
    void qc.invalidateQueries({ queryKey: ["dash-checklist"] });
    toast.success(`All ${checklist.length} tasks deleted permanently`);
  };

  const resetDefaultChecklistItems = async () => {
    const ok = await confirm({
      title: "Reset to default template tasks?",
      description: "This will restore the standard 29 template tasks across all stages for this deal.",
      confirmLabel: "Reset to templates",
    });
    if (!ok) return;

    const { data: { user } } = await supabase.auth.getUser();
    const ownerId = user?.id || deal?.owner_id;
    if (!ownerId) return;

    const rows = ROADMAP_STAGES.flatMap((s) =>
      s.defaultTasks.map((title, i) => ({
        deal_id: dealId,
        owner_id: ownerId,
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
      toast.error(error.message);
      return;
    }
    try {
      localStorage.setItem(`deal_tasks_initialized_${dealId}`, "true");
    } catch {}
    qc.invalidateQueries({ queryKey: ["deal-checklist", dealId] });
    void qc.invalidateQueries({ queryKey: ["dash-checklist"] });
    toast.success("Default template tasks restored");
  };
  const markStageSkipped = async (stage: number) => {
    const items = checklistByStage.get(stage) ?? [];
    for (const it of items) {
      if (!it.done) await supabase.from("deal_checklist_items").update({ done: true } as never).eq("id", it.id);
    }
    qc.invalidateQueries({ queryKey: ["deal-checklist", dealId] });
    toast.success("Step marked complete");
  };

  if (isLoading) {
    return (
      <>
        <TopBar title={isHomeowner ? "My Property" : "Deal"} />
        <div className="p-8 text-sm text-muted-foreground">Loading…</div>
      </>
    );
  }

  if (!deal) {
    return (
      <div className="flex h-[50vh] flex-col items-center justify-center gap-3">
        <p className="font-display font-bold text-lg text-foreground">Deal not found</p>
        <Link to="/deals" className="text-xs text-primary font-mono underline">
          ← Back to deals
        </Link>
      </div>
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

  const set = (k: string, v: unknown) => {
    formRef.current = { ...formRef.current, [k]: v };
    setForm((f) => ({ ...f, [k]: v }));
  };
  const num = (v: unknown) => (v === "" || v == null ? null : Number(v));

  const save = async (overrides?: Record<string, unknown>, successMessage = "Saved"): Promise<boolean> => {
    const merged = { ...formRef.current, ...(overrides ?? {}) };
    formRef.current = merged;
    setForm(merged);
    const { id: _id, created_at: _c, updated_at: _u, owner_id: _o, documents: _d, ...patch } = merged as Record<string, unknown>;
    delete (patch as any).purchase_price;
    if (overrides && "documents" in overrides) {
      (patch as any).documents = overrides.documents;
    }
    const { data: savedDeal, error } = await supabase
      .from("deals")
      .update(patch as never)
      .eq("id", dealId)
      .select("id")
      .maybeSingle();
    if (error) {
      toast.error(error.message);
      return false;
    }
    if (!savedDeal) {
      toast.error("Nothing was saved. Check that you still have access to this deal.");
      return false;
    }
    toast.success(successMessage);
    qc.invalidateQueries({ queryKey: ["deal", dealId] });
    qc.invalidateQueries({ queryKey: ["deals"] });
    return true;
  };

  const setStage = async (s: PipelineStage) => {
    if (s === currentStage) return;

    const isMovingFromActive = isDealActive && s !== "Decision";
    const ok = await confirm({
      title: isMovingFromActive ? "Move Back to Evaluation Pipeline?" : "Change Deal Stage?",
      description: isMovingFromActive
        ? `This property is currently an active project (${DEAL_LIFECYCLE_LABELS[dealLifecycle] || "Active"}). Move it back to the pipeline stage "${s}"?`
        : `Move this deal from "${currentStage}" to "${s}"?`,
      confirmLabel: `Move to ${s}`,
      cancelLabel: "Cancel",
    });
    if (!ok) return;

    const previousStatus = rawStage;
    set("status", s);
    if (isMovingFromActive) {
      try {
        await setDealLifecycle(dealId, "pipeline");
      } catch (lcErr) {
        console.warn("[deals.$dealId] Failed to set lifecycle back to pipeline:", lcErr);
      }
    }
    const saved = await save({ status: s }, `Stage updated to ${s}`);
    if (!saved) {
      set("status", previousStatus);
    }
  };
  const setDecision = async (d: "Go" | "Pass" | "Hold") => {
    const next = (form.decision as string) === d ? null : d;
    if (next) {
      const ok = await confirm({
        title: "Update Decision?",
        description: `Set decision to "${next}" for this deal?`,
        confirmLabel: `Set to ${next}`,
        cancelLabel: "Cancel",
      });
      if (!ok) return;
    }
    set("decision", next);
    await save({ decision: next });
    toast.success(next ? `Decision set to ${next}` : "Decision cleared");
  };

  const handleOrder = (s: ServiceRow) => {
    if (isOwnersRepService(s.name)) {
      setOwnersRepService(s);
      return;
    }
    openForeman({
      orderContext: {
        service_id: s.id,
        service_name: s.name,
        deal_id: dealId,
        deal_address: deal.address,
      },
    });
  };


  /** Turn this property into an active project, starting in Predevelopment. */
  const convert = async () => {
    if (
      !(await confirm({
        title: "Make this an active project?",
        description:
          "It moves out of the pipeline and into Predevelopment in your portfolio. You can move it to Permitting, Under Construction, Disposition or Completed at any time.",
        confirmLabel: "Activate",
      }))
    )
      return;

    try {
      const newProjectId = await setDealLifecycle(dealId, "preconstruction");
      toast.success("Now an active project", { description: "Phase set to Predevelopment." });
      qc.invalidateQueries({ queryKey: ["project", "by-deal", dealId] });
      qc.invalidateQueries({ queryKey: ["projects"] });
      qc.invalidateQueries({ queryKey: ["deals"] });
      qc.invalidateQueries({ queryKey: ["deal", dealId] });
      if (newProjectId) {
        navigate({ to: "/projects/$projectId", params: { projectId: newProjectId } });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't activate this property");
    }
  };

  /** Move an already-active project between its single-stage phases. */
  const changePhase = async (phase: DealLifecycle) => {
    const ok = await confirm({
      title: "Change Project Phase?",
      description: `Move project phase to "${DEAL_LIFECYCLE_LABELS[phase]}"?`,
      confirmLabel: `Move to ${DEAL_LIFECYCLE_LABELS[phase]}`,
      cancelLabel: "Cancel",
    });
    if (!ok) return;

    try {
      await setDealLifecycle(dealId, phase);
      toast.success(`Phase set to ${DEAL_LIFECYCLE_LABELS[phase]}`);
      qc.invalidateQueries({ queryKey: ["deals"] });
      qc.invalidateQueries({ queryKey: ["deal", dealId] });
      qc.invalidateQueries({ queryKey: ["projects"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't change the phase");
    }
  };


  const rawStage = ((form.status as string) ?? "New") as PipelineStage;
  const rawDecision = (form.decision as string | null) ?? null;
  const linkedProjectId = ((deal as any)?.project_id ?? existingProject?.id ?? null) as string | null;
  const rawLifecycle = ((deal as any)?.lifecycle ?? "pipeline") as DealLifecycle;
  const isDealActive = rawLifecycle !== "pipeline" || (deal as any)?.converted_to_project === true;
  const projectPhaseName = ((existingProject?.current_phase || existingProject?.phase || "").toLowerCase());
  const dealLifecycle: DealLifecycle =
    rawLifecycle !== "pipeline"
      ? rawLifecycle
      : isDealActive
      ? (projectPhaseName.includes("permit") ? "permitting" : projectPhaseName.includes("construct") ? "construction" : "preconstruction")
      : "pipeline";

  // Stage bar reflects actual deal stage unless explicitly converted to project
  const currentStage: PipelineStage = isDealActive && rawStage === "Decision" ? "Decision" : rawStage;
  const decision: string | null = rawDecision;

  if (isLoading) {
    return (
      <div className="flex h-[50vh] items-center justify-center">
        <div className="flex items-center gap-3 text-muted-foreground font-mono text-sm">
          <Loader2 className="size-5 animate-spin text-primary" />
          <span>Loading deal…</span>
        </div>
      </div>
    );
  }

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
              const d = deal as unknown as {
                converted_to_project?: boolean | null;
                project_id?: string | null;
                lifecycle?: string | null;
              };
              const phase = (d.lifecycle ?? "pipeline") as DealLifecycle;
              const isActive = phase !== "pipeline" || d.converted_to_project === true;

              if (isActive) {
                return (
                  <div className="flex items-center gap-2">
                    <select
                      value={phase === "pipeline" ? "construction" : phase}
                      onChange={(e) => changePhase(e.target.value as DealLifecycle)}
                      aria-label="Project phase"
                      className="text-xs font-display font-bold px-3 py-2 rounded-md border border-border bg-card hover:bg-accent/60 focus:outline-none focus:border-primary/50"
                    >
                      {ACTIVE_PROJECT_PHASES.map((p) => (
                        <option key={p} value={p}>
                          {DEAL_LIFECYCLE_LABELS[p]}
                        </option>
                      ))}
                    </select>
                    {linkedProjectId ? (
                      <Link
                        to="/projects/$projectId"
                        params={{ projectId: linkedProjectId }}
                        className="text-xs font-display font-bold px-4 py-2 rounded-md border border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 transition flex items-center gap-1.5 shadow-2xs"
                      >
                        View Project →
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={convert}
                        className="text-xs font-display font-bold px-4 py-2 rounded-md border border-primary/40 bg-primary text-primary-foreground hover:bg-primary/90 transition shadow-2xs"
                      >
                        Initialize Project →
                      </button>
                    )}
                  </div>
                );
              }
              if (decision === "Go") {
                return <PrimaryButton onClick={convert}>MAKE ACTIVE PROJECT</PrimaryButton>;
              }
              return null;
            })()}
          </div>
        }
      />
      <div className="space-y-3 px-6 pt-3"><DealCustomer dealId={dealId} /><AssignDealCustomer dealId={dealId} customerId={deal.customer_id} /><CustomerInvoices dealId={dealId} /></div>

      <div className="p-6 lg:p-8 max-w-[1400px] mx-auto space-y-6">
        {/* breadcrumb */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Link to="/deals" className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground hover:text-primary">
              ← Back to {isHomeowner ? "my property" : "deals"}
            </Link>
            {linkedProjectId && (
              <>
                <span className="text-muted-foreground/40 text-xs">·</span>
                <Link
                  to="/projects/$projectId"
                  params={{ projectId: linkedProjectId }}
                  className="text-[11px] font-mono uppercase tracking-widest text-primary hover:underline"
                >
                  View Project Execution →
                </Link>
              </>
            )}
          </div>
          <p className="text-[11px] font-mono text-muted-foreground">
            Created {new Date(deal.created_at).toLocaleDateString("en-US", { dateStyle: "medium" })} by {ownerProfile?.display_name ?? "—"}
          </p>
        </div>

        {/* Subline: child breadcrumb if this deal is part of a parent subdivision */}
        {subdivisionRollup && !subdivisionRollup.isParent && subdivisionRollup.parentDealId && subdivisionRollup.parentDealId !== dealId && (
          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-600 dark:text-amber-400 text-xs">
            <Layers className="size-4 shrink-0" />
            <span>
              This lot is part of{" "}
              <Link to="/deals/$dealId" params={{ dealId: subdivisionRollup.parentDealId }} className="font-semibold underline underline-offset-2 hover:text-amber-700">
                {subdivisionRollup.parentName}
              </Link>
              {subdivisionLot && subdivisionRollup.allocationReady && ` · Allocated Sitework: ${money(subdivisionLot.allocated_shared_cost)}`}
              {subdivisionLot?.permit && ` · Permit: ${subdivisionLot.permit.status}`}
            </span>
          </div>
        )}

        {/* hero: address / project name (editable) + location subline */}
        <div className="group">
          {deal.model_name && (
            <div className="mb-1 flex items-center gap-2">
              <span className="text-xs font-mono font-bold tracking-wider uppercase text-primary bg-primary/10 px-2 py-0.5 rounded border border-primary/20">
                Custom Deal
              </span>
              <span className="text-sm font-semibold text-foreground">
                {deal.model_name}
              </span>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 group/title">
              <h1
                className="font-display text-3xl lg:text-4xl font-bold tracking-tight text-foreground flex items-center gap-2"
                title="Click to edit property address"
              >
                <EditableInput
                  value={form.address || deal.address}
                  onChange={(v) => {
                    set("address", v);
                  }}
                  onBlur={async (v) => {
                    const finalVal = v ?? (formRef.current.address as string) ?? deal.address;
                    await save({ address: finalVal });
                    // If linked project exists and its name was synced with deal address, update project name as well
                    if (linkedProjectId) {
                      await supabase.from("projects").update({ name: finalVal } as never).eq("id", linkedProjectId);
                      qc.invalidateQueries({ queryKey: ["project", linkedProjectId] });
                      qc.invalidateQueries({ queryKey: ["projects"] });
                    }
                  }}
                  placeholder="Enter property address"
                  className="!text-left !text-3xl lg:!text-4xl !font-display !font-bold !tracking-tight !p-0 !border-b-2 !border-transparent hover:!border-border focus:!border-primary !tabular-nums-normal cursor-pointer"
                />
              </h1>
              <span className="opacity-0 group-hover/title:opacity-100 transition-opacity text-xs font-mono text-muted-foreground bg-muted/60 px-2 py-0.5 rounded border border-border select-none pointer-events-none">
                Click to edit
              </span>
            </div>
            {(form.lot_number || form.model_name || (deal as any)?.lot_number || (deal as any)?.model_name) && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-mono font-semibold tracking-wide uppercase bg-muted/60 text-foreground border border-border/80 shadow-2xs self-center">
                <span className="size-1.5 rounded-full bg-primary" />
                {[form.model_name || (deal as any)?.model_name, form.lot_number || (deal as any)?.lot_number].filter(Boolean).join(" · ")}
              </span>
            )}
          </div>
          <div className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
            <MapPin className="size-4 shrink-0" />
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

        {/* quick shortcuts to generated estimate / schedule / project card */}
        <div className="flex flex-wrap items-center gap-2">
          {linkedProjectId ? (
            <Link
              to="/projects/$projectId"
              params={{ projectId: linkedProjectId }}
              className="inline-flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-display font-bold uppercase tracking-wide text-primary shadow-sm hover:bg-primary/20 transition"
            >
              <FolderKanban className="size-4" /> Project Card
            </Link>
          ) : (
            <button
              type="button"
              onClick={convert}
              title="Activate this deal to open its Project Card"
              className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs font-display font-bold uppercase tracking-wide text-foreground shadow-sm hover:bg-accent/60 transition"
            >
              <FolderKanban className="size-4 text-muted-foreground" /> Project Card
            </button>
          )}
          {dealLinks?.estimateId ? (
            <Link
              to="/estimates/$estimateId"
              params={{ estimateId: dealLinks.estimateId }}
              className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs font-display font-bold uppercase tracking-wide text-foreground shadow-sm hover:bg-accent/60"
            >
              <Calculator className="size-4" /> View Estimate
            </Link>
          ) : (
            <span
              title="Available once an estimate has been generated for this deal"
              className="inline-flex cursor-not-allowed items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs font-display font-bold uppercase tracking-wide text-muted-foreground/60"
            >
              <Calculator className="size-4" /> View Estimate
            </span>
          )}
          {dealLinks?.scheduleId ? (
            <Link
              to="/schedules/$scheduleId"
              params={{ scheduleId: dealLinks.scheduleId }}
              className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs font-display font-bold uppercase tracking-wide text-foreground shadow-sm hover:bg-accent/60"
            >
              <CalendarRange className="size-4" /> View Schedule
            </Link>
          ) : (
            <span
              title="Available once a schedule has been generated for this deal"
              className="inline-flex cursor-not-allowed items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs font-display font-bold uppercase tracking-wide text-muted-foreground/60"
            >
              <CalendarRange className="size-4" /> View Schedule
            </span>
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
                    <EditableInput value={form.apn ?? currentFd.parcel_id ?? currentFd.apn ?? currentCounty.parcel_id ?? ""} onChange={(v) => set("apn", v)} onBlur={() => save()} />
                  } />
                  <DetailRow label="Lot Size" value={
                    <EditableInput value={form.lot_size_sf ?? currentCounty.lot_size_sf ?? currentFd.lot_size_sf ?? ""} onChange={(v) => set("lot_size_sf", num(v))} onBlur={() => save()} type="number" suffix="SF" />
                  } />
                </DetailPanel>
                <ZoningEnvelopePanel deal={deal as Record<string, unknown>} form={form} set={set} save={save} num={num} />
                <UnderwritingPanel
                  deal={deal}
                  underwriting={underwriting}
                  form={form}
                  set={set}
                  save={save}
                  num={num}
                  strategyKey={strategyKey}
                  setStrategyKey={handleStrategyChange}
                  isHomeowner={isHomeowner}
                  onRequestBuildDetails={() => setArvChatOpen(true)}
                />
                <SubjectProgramPanel
                  deal={deal}
                  dealId={dealId}
                  forceOpen={subjectPanelOpen}
                  onClose={() => setSubjectPanelOpen(false)}
                  onOpenChat={() => setArvChatOpen(true)}
                />
                <ForemanArvChat
                  open={arvChatOpen}
                  onOpenChange={setArvChatOpen}
                  dealId={dealId}
                  deal={deal as Record<string, unknown>}
                  onOpenDocuments={() => {
                    setActiveMainTab("documents");
                    setVaultInitialFolder(FOREMAN_FOLDER_NAME);
                  }}
                />
              </div>
            )}
          />
        ) : null}


        {/* Subdivision Parent Rollup Overview */}
        {subdivisionRollup?.isParent && subdivisionRollup.parentDealId === dealId && (
          <section className="bg-card border border-amber-500/30 rounded-2xl p-5 shadow-sm space-y-4">
            <header className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="p-1.5 rounded-lg bg-amber-500/15 text-amber-600 border border-amber-500/30">
                  <Layers className="size-4" />
                </span>
                <div>
                  <h3 className="font-display font-bold text-base text-foreground">
                    Master Subdivision Overview ({subdivisionRollup.lots.length} Lots)
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {subdivisionRollup.allocationBasis === "sf_pro_rata"
                      ? subdivisionRollup.allocationReady
                        ? `Shared sitework of ${money(subdivisionRollup.totalSharedCost)} allocated by Living SF across lots.`
                        : "Living SF is missing for one or more lots. Sitework allocation is unavailable."
                      : `Shared civil & site infrastructure allocated evenly across children.`}
                  </p>
                </div>
              </div>
              <span className="text-xs font-mono font-semibold px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-600 border border-amber-500/20">
                Shared Sitework: {money(subdivisionRollup.totalSharedCost)} ({subdivisionRollup.allocationBasis === "sf_pro_rata" ? "SF Pro-Rata" : `${money(subdivisionRollup.costPerLot)} / lot`})
              </span>
            </header>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {subdivisionRollup.lots.map((lot: any) => (
                <Link
                  key={lot.id}
                  to="/deals/$dealId"
                  params={{ dealId: lot.id }}
                  className="p-3.5 rounded-xl border border-border bg-muted/20 hover:bg-muted/50 hover:border-primary/40 transition group"
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-mono font-bold text-primary px-2 py-0.5 rounded bg-primary/10 border border-primary/20">
                      {lot.lot_number}
                    </span>
                    <span className="text-[11px] font-mono text-muted-foreground">
                      {lot.living_sf ? `${lot.living_sf.toLocaleString()} SF (${lot.sf_percentage}%)` : lot.status}
                    </span>
                  </div>
                  <h4 className="font-display font-semibold text-xs text-foreground group-hover:text-primary transition truncate">
                    {lot.address}
                  </h4>
                  {lot.model_name && lot.model_name !== "Unassigned" && (
                    <p className="text-[10px] text-muted-foreground font-mono truncate mt-0.5">
                      Model: {lot.model_name}
                    </p>
                  )}
                  <div className="mt-2 pt-2 border-t border-border/60 flex items-center justify-between text-[11px] font-mono">
                    <span className="text-muted-foreground">ARV: {lot.arv > 0 ? money(lot.arv) : "TBD"}</span>
                    <span className="text-amber-600 font-semibold">Site: {subdivisionRollup.allocationReady ? `+${money(lot.allocated_shared_cost)}` : "Unallocated"}</span>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* STAGE PROGRESS BAR + actions — developers/investors only; landowners get the warm journey above */}
        {!isHomeowner && (
          <div className="bg-card border border-border rounded-2xl p-4 lg:p-5 shadow-sm flex flex-col lg:flex-row lg:items-center gap-4">
            <StageChevronBar current={currentStage} onChange={setStage} isHomeowner={isHomeowner} />
            <div className="flex flex-wrap items-center gap-2 lg:ml-auto shrink-0">
              {isDealActive && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-display font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                  <span className="size-2 rounded-full bg-emerald-500 animate-pulse" />
                  Active: {DEAL_LIFECYCLE_LABELS[dealLifecycle] ?? "Active Project"}
                </span>
              )}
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
                <div>
                  <EditableInput
                    value={form.address}
                    onChange={(v) => set("address", v)}
                    onBlur={() => save()}
                    placeholder="Physical street address"
                  />
                  <p className="text-[11px] text-muted-foreground mt-0.5 font-mono">Used for GIS &amp; Foreman feasibility</p>
                </div>
              } />
              <DetailRow label="Lot #" value={
                <EditableInput
                  value={form.lot_number ?? ""}
                  onChange={(v) => set("lot_number", v)}
                  onBlur={() => save()}
                  placeholder="e.g. Lot 3"
                />
              } />
              <DetailRow label="Model / Plan" value={
                <EditableInput
                  value={form.model_name ?? ""}
                  onChange={(v) => set("model_name", v)}
                  onBlur={() => save()}
                  placeholder="e.g. Kent 14"
                />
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
                  <EditableInput value={form.apn ?? currentFd.parcel_id ?? currentFd.apn ?? currentCounty.parcel_id ?? ""} onChange={(v) => set("apn", v)} onBlur={() => save()} />
                  {!form.apn && !currentFd.parcel_id && !currentFd.apn && !currentCounty.parcel_id && <p className="text-xs text-muted-foreground mt-1">Will be auto-filled after running feasibility, or enter manually</p>}
                </div>
              } />
              <DetailRow label="Lot Size" value={
                <EditableInput
                  value={form.lot_size_sf ?? currentCounty.lot_size_sf ?? currentFd.lot_size_sf ?? ""}
                  onChange={(v) => set("lot_size_sf", num(v))}
                  onBlur={() => save()}
                  type="number"
                  suffix="SF"
                />
              } />
            </DetailPanel>

            <ZoningEnvelopePanel deal={deal as Record<string, unknown>} form={form} set={set} save={save} num={num} />




            <SubjectProgramPanel
              deal={deal}
              dealId={dealId}
              forceOpen={subjectPanelOpen}
              onClose={() => setSubjectPanelOpen(false)}
              onOpenChat={() => setArvChatOpen(true)}
            />

            <ForemanArvChat
              open={arvChatOpen}
              onOpenChange={setArvChatOpen}
              dealId={dealId}
              deal={deal as Record<string, unknown>}
              onOpenDocuments={() => {
                setActiveMainTab("documents");
                setVaultInitialFolder(FOREMAN_FOLDER_NAME);
              }}
            />

            <OwnersRepTierDialog
              open={!!ownersRepService}
              onOpenChange={(v) => !v && setOwnersRepService(null)}
              defaultConstructionCost={dealUw.constructionTotal || null}
              costSourceLabel={
                dealEstimateFacts?.name
                  ? `From estimate "${dealEstimateFacts.name}" (projected final cost)`
                  : "this deal's modeled construction cost"
              }
              onSelect={({ tier, constructionCost, summaryLine }) => {
                const s = ownersRepService;
                setOwnersRepService(null);
                if (!s) return;
                setOwnersRepPending({ service: s, tier, constructionCost, summaryLine });
              }}
            />

            <OwnersRepAgreementDialog
              open={!!ownersRepPending}
              onOpenChange={(v) => !v && setOwnersRepPending(null)}
              tier={ownersRepPending?.tier ?? null}
              constructionCost={ownersRepPending?.constructionCost ?? 0}
              dealId={dealId}
              serviceId={ownersRepPending?.service.id ?? null}
              propertyAddress={deal.address}
              clientName={ownerProfile?.display_name ?? null}
              onSigned={(agreement) => {
                qc.invalidateQueries({ queryKey: ["owners-rep-signed-agreement", dealId] });
                qc.invalidateQueries({ queryKey: ["owners-rep-documents", dealId] });
                qc.invalidateQueries({ queryKey: ["owners-rep-signed-agreement-module"] });
                qc.invalidateQueries({ queryKey: ["owners-rep-module-documents"] });
                qc.invalidateQueries({ queryKey: ["deal-documents", dealId] });
                qc.invalidateQueries({ queryKey: ["deal", dealId] });
                setOwnersRepPending(null);
              }}
            />

          </aside>


          {/* RIGHT TABS */}
          <main className="min-w-0 flex-1">
            <Tabs value={activeMainTab} onValueChange={setActiveMainTab} className="w-full min-w-0">
              <TabsList className="flex flex-wrap justify-start bg-card border border-border rounded-xl p-1 h-auto gap-1">
                <TabsTrigger value="roadmap" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-3.5 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5 inline-flex items-center leading-none">
                  <ListChecks className="size-3.5" /> Roadmap
                </TabsTrigger>
                <TabsTrigger value="estimate" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-3.5 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5 inline-flex items-center leading-none">
                  <Calculator className="size-3.5" /> Estimate
                </TabsTrigger>
                <TabsTrigger value="schedule" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-3.5 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5 inline-flex items-center leading-none">
                  <CalendarRange className="size-3.5" /> Project Schedule
                </TabsTrigger>
                <TabsTrigger value="underwriting" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-3.5 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5 inline-flex items-center leading-none">
                  <TrendingUp className="size-3.5" /> Underwriting
                </TabsTrigger>
                <TabsTrigger value="financials" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-3.5 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5 inline-flex items-center leading-none">
                  <BarChart3 className="size-3.5" /> Project P&amp;L
                </TabsTrigger>
                <TabsTrigger value="finance" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-3.5 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5 inline-flex items-center leading-none">
                  <CircleDollarSign className="size-3.5" /> Finance
                </TabsTrigger>
                <TabsTrigger value="services" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-3.5 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5 inline-flex items-center leading-none">
                  <ShoppingBag className="size-3.5" /> Services & Orders
                </TabsTrigger>
                <TabsTrigger value="bids">Bids</TabsTrigger>
                <TabsTrigger value="documents" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-3.5 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5 inline-flex items-center leading-none">
                  <FolderOpen className="size-3.5" /> Documents
                </TabsTrigger>
                <TabsTrigger value="foreman-vault" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-3.5 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5 inline-flex items-center leading-none">
                  <Bot className="size-3.5" /> Foreman
                </TabsTrigger>
                <TabsTrigger value="activity" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-3.5 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5 inline-flex items-center leading-none">
                  <ActivityIcon className="size-3.5" /> Activity
                </TabsTrigger>
                <TabsTrigger value="daily-logs" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-3.5 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5 inline-flex items-center leading-none">
                  <ClipboardList className="size-3.5" /> Daily Logs
                </TabsTrigger>
              </TabsList>


              {/* ROADMAP */}
              <TabsContent value="bids" className="mt-5"><BidsPanel source={{ dealId }} /></TabsContent>
              <TabsContent value="roadmap" className="mt-5 space-y-4">
                <BuildOSServicesPanel
                  services={services}
                  orderedServiceIds={orderedServiceIds}
                  onOrder={handleOrder}
                />
                <div className="bg-card border border-border rounded-3xl p-6 lg:p-8 shadow-sm">
                  <div className="mb-7 flex flex-wrap items-start justify-between gap-3">
                    <div className="max-w-2xl">
                    <h2 className="font-display font-bold text-xl">
                      {isHomeowner ? "Your Step-by-Step Plan" : "Your Build Roadmap"}
                    </h2>
                    <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed">
                      {isHomeowner
                        ? "Think of this as your honest guide — six clear steps from \"I have a piece of land\" to \"we're breaking ground.\" Tap any step for a plain-English explainer, check tasks off as you go, and add your own."
                        : "Seven steps from \"I have a piece of land\" to \"we're breaking ground.\" Tap any step for a plain-English explainer, check tasks off as you go, and add your own."}
                    </p>
                    </div>
                    {!isHomeowner && (
                      <div className="flex flex-wrap items-center gap-2">
                        {taskSelectionMode ? (
                          <>
                            <span className="text-xs text-muted-foreground">{selectedTaskIds.size} selected</span>
                            <Button size="sm" variant="outline" onClick={() => setSelectedTaskIds(new Set(checklist.map((item) => item.id)))}>
                              Select all
                            </Button>
                            <Button size="sm" variant="destructive" onClick={() => void deleteSelectedChecklistItems()} disabled={selectedTaskIds.size === 0}>
                              Delete selected
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => { setTaskSelectionMode(false); setSelectedTaskIds(new Set()); }}>
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <>
                            {checklist.length > 0 ? (
                              <>
                                <Button size="sm" variant="outline" onClick={() => setTaskSelectionMode(true)}>
                                  Select tasks
                                </Button>
                                <Button size="sm" variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => void deleteAllChecklistItems()}>
                                  Delete all ({checklist.length})
                                </Button>
                              </>
                            ) : (
                              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => void resetDefaultChecklistItems()}>
                                <Sparkles className="size-3.5" /> Load template tasks
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                  {(() => {
                    // Harmonize roadmap active stage with deal lifecycle phase and pipeline stage
                    // Roadmap indices (0-based):
                    // 0: Feasibility, 1: Underwriting & Strategy, 2: Acquisition, 3: Design & Engineering, 4: Permitting, 5: Construction & Financing
                    let activeRoadmapIdx = 0;
                    if (dealLifecycle === "completed" || dealLifecycle === "disposition") {
                      activeRoadmapIdx = 6; // all completed
                    } else if (dealLifecycle === "construction") {
                      activeRoadmapIdx = 5; // Step 6: Construction active
                    } else if (dealLifecycle === "permitting") {
                      activeRoadmapIdx = 4; // Step 5: Permitting active
                    } else if (dealLifecycle === "preconstruction") {
                      activeRoadmapIdx = 3; // Step 4: Design & Engineering active
                    } else if (currentStage === "Decision" || decision === "Go") {
                      activeRoadmapIdx = 2; // Step 3: Acquisition / Decision active
                    } else if (currentStage === "Underwriting" || currentStage === "Strategy") {
                      activeRoadmapIdx = 1; // Step 2: Underwriting & Strategy active
                    } else {
                      activeRoadmapIdx = 0; // Step 1: Feasibility active
                    }

                    const completion = ROADMAP_STAGES.map((s, idx) => {
                      const t = checklistByStage.get(s.n) ?? [];
                      const tasksAllDone = t.length > 0 && t.every((x) => x.done);
                      // Stage is complete if all its checklist tasks are done OR if project has moved past it
                      return tasksAllDone || idx < activeRoadmapIdx;
                    });

                    const stageState = (idx: number): "upcoming" | "active" | "complete" => {
                      if (completion[idx]) return "complete";
                      if (idx === activeRoadmapIdx) return "active";
                      if (idx < activeRoadmapIdx) return "complete";
                      return "upcoming";
                    };
                    return (
                  <>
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
                      const group = ROADMAP_GROUPS.find((g) => g.stages[0] === stage.n);
                      const groupDone = group
                        ? group.stages.every((n) => completion[n - 1])
                        : false;
                      return (
                      <Fragment key={stage.n}>
                      {group ? (
                        <li className="relative pl-14 pb-3 list-none">
                          <div className="flex items-baseline gap-3 flex-wrap">
                            <span className={`font-display font-bold text-[11px] uppercase tracking-[0.18em] ${groupDone ? "text-emerald-600 dark:text-emerald-400" : "text-primary"}`}>
                              {group.label}
                            </span>
                            <span className="text-[11px] text-muted-foreground">{group.blurb}</span>
                            <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground/70 ml-auto">
                              {group.stages.filter((n) => completion[n - 1]).length}/{group.stages.length} done
                            </span>
                          </div>
                          <div className="mt-2 h-px bg-border" />
                        </li>
                      ) : null}
                      <RoadmapPhase
                        stage={displayStage}
                        stageState={stageState(idx)}
                        isLast={idx === ROADMAP_STAGES.length - 1}
                        services={servicesForStage(stage.n)}
                        orderedServiceIds={orderedServiceIds}
                        onOrder={handleOrder}
                        tasks={checklistByStage.get(stage.n) ?? []}
                        selectionMode={taskSelectionMode}
                        selectedTaskIds={selectedTaskIds}
                        onSelectTask={(id, selected) => setSelectedTaskIds((current) => {
                          const next = new Set(current);
                          if (selected) next.add(id); else next.delete(id);
                          return next;
                        })}
                        onAddTask={(title) => addChecklistItem(stage.n, title)}
                        onToggleTask={toggleChecklistItem}
                        onRenameTask={updateChecklistTitle}
                        onDeleteTask={deleteChecklistItem}
                        onUpdateTaskMeta={updateChecklistMeta}
                        team={teamMembers}
                        onSkip={() => markStageSkipped(stage.n)}
                        defaultOpen={false}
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
                              max_buildable_sf: deal.max_buildable_sf ?? null,
                              subject_program: (deal as { subject_program?: unknown }).subject_program ?? null,
                              feasibility_data: (deal as { feasibility_data?: unknown }).feasibility_data ?? null,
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
                        {stage.n === 4 && deal ? (
                          <PlanSetUpload
                            dealId={deal.id}
                            onBidDraftSaved={() => setActiveMainTab("bids")}
                            onNavigateToDocumentsFolder={(folderName) => {
                              setVaultInitialFolder(folderName);
                              setActiveMainTab("documents");
                            }}
                          />
                        ) : null}
                        {stage.n === 6 && deal ? (
                          <div className="mt-4">
                            <OwnersRepSection
                              dealId={deal.id}
                              dealAddress={deal.address}
                              onOpenAgreementDialog={() => {
                                const s = services.find((x) => isOwnersRepService(x.name));
                                if (s) setOwnersRepService(s);
                              }}
                              onNavigateToDocumentsFolder={(folderName) => {
                                setVaultInitialFolder(folderName);
                                setActiveMainTab("documents");
                              }}
                            />
                          </div>
                        ) : null}

                      </RoadmapPhase>
                      </Fragment>
                      );
                    })}
                  </ol>

                  <div className="mt-2 pl-14">
                    <div className="h-px bg-border" />
                    <div className="mt-3 flex flex-wrap items-baseline gap-3">
                      <span className="font-display font-bold text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
                        Construction
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        Breaking ground — tracked on the Build Schedule once this deal becomes an active project.
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-baseline gap-3">
                      <span className="font-display font-bold text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
                        Disposition
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        Sell, refinance, or lease up once the certificate of occupancy is in hand.
                      </span>
                    </div>
                  </div>
                  </>
                    );

                  })()}

                </div>

                <PermitAICard
                  deal={deal}
                  dealId={dealId}
                  onSaved={() => qc.invalidateQueries({ queryKey: ["deal", dealId] })}
                />
              </TabsContent>

              {/* ESTIMATE */}
              <TabsContent value="estimate" className="mt-5 space-y-4">
                <AttachedEstimates dealId={dealId} projectId={existingProject?.id ?? null} />
              </TabsContent>

              {/* PROJECT SCHEDULE */}
              <TabsContent value="schedule" className="mt-5 space-y-4">
                {dealLinks?.scheduleId && (
                  <div className="flex justify-end">
                    <Link
                      to="/schedules/$scheduleId"
                      params={{ scheduleId: dealLinks.scheduleId }}
                      className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs font-display font-bold uppercase tracking-wide text-foreground shadow-sm hover:bg-accent/60"
                    >
                      <CalendarRange className="size-4" /> Open full schedule
                    </Link>
                  </div>
                )}
                <AttachedSchedule dealId={dealId} projectId={existingProject?.id ?? null} />
              </TabsContent>

              {/* UNDERWRITING */}
              <TabsContent value="underwriting" className="mt-5 space-y-4">
                <UnderwritingPanel
                  deal={deal}
                  underwriting={underwriting}
                  form={form}
                  set={set}
                  save={save}
                  num={num}
                  strategyKey={strategyKey}
                  setStrategyKey={handleStrategyChange}
                  isHomeowner={isHomeowner}
                  onRequestBuildDetails={() => setArvChatOpen(true)}
                />
              </TabsContent>

              {/* DEAL FINANCIALS / PROJECT P&L */}
              <TabsContent value="financials" className="mt-5 space-y-4">
                <DealFinancialReport
                  dealId={dealId}
                  feasibilityData={form.feasibility_data ?? deal.feasibility_data}
                  maxBuildableSf={(form.max_buildable_sf as number | null) ?? deal.max_buildable_sf}
                  arvEstimate={(form.arv_estimate as number | null) ?? deal.arv_estimate}
                  strategyKey={strategyKey}
                  underwriting={dealUw}
                />
              </TabsContent>

              {/* FINANCE MODULE (SPRINT 4 TASK R15) */}
              <TabsContent value="finance" className="mt-5 space-y-4">
                <DealFinanceModule
                  deal={deal}
                  dealId={dealId}
                  feasibilityData={form.feasibility_data ?? deal.feasibility_data}
                  maxBuildableSf={(form.max_buildable_sf as number | null) ?? deal.max_buildable_sf}
                  arvEstimate={(form.arv_estimate as number | null) ?? deal.arv_estimate}
                  strategyKey={strategyKey}
                  onSelectStrategy={handleStrategyChange}
                  underwriting={dealUw}
                  estimateFacts={dealEstimateFacts}
                />
              </TabsContent>


              {/* SERVICES / ORDERS */}
              <TabsContent value="services" className="mt-5 space-y-6">
                <OwnersRepSection
                  dealId={deal.id}
                  dealAddress={deal.address}
                  onOpenAgreementDialog={() => {
                    const s = services.find((x) => isOwnersRepService(x.name));
                    if (s) setOwnersRepService(s);
                  }}
                  onNavigateToDocumentsFolder={(folderName) => {
                    setVaultInitialFolder(folderName);
                    setActiveMainTab("documents");
                  }}
                />
                <div className="bg-card border border-border rounded-2xl p-6 shadow-sm">
                  <h2 className="font-display font-bold text-lg mb-1">Orders</h2>
                  <p className="text-sm text-muted-foreground mb-5">
                    Services you've ordered for this deal and their current status.
                  </p>
                  <OrdersList dealId={dealId} />
                </div>
              </TabsContent>

              {/* DOCUMENTS */}
              <TabsContent value="documents" className="mt-5">
                <DealDocumentVault
                  dealId={dealId}
                  legacyDocuments={deal.documents}
                  initialFolderName={vaultInitialFolder}
                />
              </TabsContent>

              {/* FOREMAN FOLDER & FEASIBILITY DOCUMENTS */}
              <TabsContent value="foreman-vault" className="mt-5">
                <ForemanFeasibilityView
                  deal={deal}
                  onRerun={() => rerunFeasibility(dealId)}
                />
              </TabsContent>


              {/* ACTIVITY */}
              <TabsContent value="activity" className="mt-5">
                <ActivityTimeline dealId={dealId} deal={deal} ownerName={ownerProfile?.display_name ?? null} />
              </TabsContent>

              {/* DAILY LOGS */}
              <TabsContent value="daily-logs" className="mt-5">
                <DealDailyLogsTab dealId={dealId} dealAddress={deal.address} />
              </TabsContent>
            </Tabs>
          </main>
        </div>
        )}

        {isHomeowner && (
          <div className="bg-card border border-border rounded-2xl p-6 shadow-sm">
            <Tabs defaultValue="documents" className="w-full">
              <TabsList className="bg-background border border-border rounded-xl p-1 h-auto gap-1">
                <TabsTrigger value="documents" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-3.5 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5 inline-flex items-center leading-none">
                  <FolderOpen className="size-3.5" /> Documents
                </TabsTrigger>
                <TabsTrigger value="orders" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-3.5 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5 inline-flex items-center leading-none">
                  <ShoppingBag className="size-3.5" /> Orders
                </TabsTrigger>
                <TabsTrigger value="activity" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground rounded-lg px-3.5 py-2 text-xs font-display font-bold uppercase tracking-wider gap-1.5 inline-flex items-center leading-none">
                  <ActivityIcon className="size-3.5" /> Activity
                </TabsTrigger>
              </TabsList>
              <TabsContent value="documents" className="mt-5">
                <DealDocumentVault
                  dealId={dealId}
                  legacyDocuments={deal.documents}
                  initialFolderName={vaultInitialFolder}
                />
              </TabsContent>
              <TabsContent value="orders" className="mt-5">
                <OrdersList dealId={dealId} />
              </TabsContent>
              <TabsContent value="activity" className="mt-5">
                <ActivityTimeline dealId={dealId} deal={deal} ownerName={ownerProfile?.display_name ?? null} />
              </TabsContent>
              <TabsContent value="daily-logs" className="mt-5">
                <DealDailyLogsTab dealId={dealId} dealAddress={deal.address} />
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

  // Friendly cost numbers driven by the same single source of truth used in the underwriting panel
  const { uw } = useDealUnderwriting({
    dealId: deal.id,
    feasibilityData: deal.feasibility_data,
    maxBuildableSf: deal.max_buildable_sf ?? null,
    arvEstimate: deal.arv_estimate ?? null,
    strategyKey,
    dealPurchasePrice: (deal as Record<string, unknown>).purchase_price as number | null,
  });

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
          totalCost={uw.totalCost}
          hardCost={uw.hard}
          softCost={uw.soft}
          contingency={uw.contingency}
          acquisition={uw.land}
          arv={uw.arv}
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
                        estCost={uw.totalCost}
                      />
                    )}
                    {(isActive || isDone) && step.n === 2 && (
                      <YourCostEstimateSummary
                        totalCost={uw.totalCost}
                        hardCost={uw.hard}
                        softCost={uw.soft}
                        contingency={uw.contingency}
                        acquisition={uw.land}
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
  const STAGE_LABELS_LANDOWNER: Record<string, string> = {
    New: "New",
    Feasibility: "What You Can Build",
    Strategy: "Cost & Budget",
    Underwriting: "Cost & Budget",
    Decision: "Is this worth doing?",
  };
  const { names } = usePipelineStages();
  const validStages = names.filter(isValidStageName);
  const stages = validStages.length > 0 ? validStages : [...DEFAULT_STAGE_NAMES];
  const activeStage = stages.includes(current) ? current : stages[0];
  const currentIdx = stages.indexOf(activeStage);
  return (
    <div className="flex items-stretch w-full overflow-x-auto rounded-lg border border-border bg-background">
      {stages.map((stage, i) => {
        const done = i < currentIdx;
        const active = i === currentIdx;
        return (
          <button
            key={`${stage}-${i}`}
            onClick={() => onChange(stage)}
            className={`relative flex-1 min-w-[110px] px-4 py-2.5 text-xs font-display font-bold uppercase tracking-wider transition
              ${active ? "bg-primary text-primary-foreground" : done ? "bg-primary/10 text-primary" : "bg-transparent text-muted-foreground hover:bg-accent/40"}
              ${i === 0 ? "" : "pl-7"}
              ${i === stages.length - 1 ? "" : "pr-7"}
            `}
            style={{
              clipPath:
                i === 0
                  ? "polygon(0 0, calc(100% - 14px) 0, 100% 50%, calc(100% - 14px) 100%, 0 100%)"
                  : i === stages.length - 1
                  ? "polygon(0 0, 100% 0, 100% 100%, 0 100%, 14px 50%)"
                  : "polygon(0 0, calc(100% - 14px) 0, 100% 50%, calc(100% - 14px) 100%, 0 100%, 14px 50%)",
            }}
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              {done && <CheckCircle2 className="size-3.5 shrink-0" />}
              <span className="truncate">{isHomeowner ? STAGE_LABELS_LANDOWNER[stage] ?? stage : stage}</span>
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

/* ======================= ZONING & ENVELOPE (editable) ======================= */

/**
 * Every zoning/envelope field Foreman fills is user-overridable. Editing a
 * setback, lot dimension, or coverage cap re-derives max width/depth/buildable
 * with the SAME deterministic math the feasibility pass uses
 * (deriveBuildableEnvelope), so a corrected input flows straight through to the
 * envelope — and the underwriting budget that reads off it.
 */
function ZoningEnvelopePanel({
  deal,
  form,
  set,
  save,
  num,
}: {
  deal: Record<string, unknown>;
  form: Record<string, unknown>;
  set: (k: string, v: unknown) => void;
  save: (overrides?: Record<string, unknown>) => Promise<boolean>;
  num: (v: string) => number | null;
}) {
  const fd = (form.feasibility_data ?? deal.feasibility_data ?? {}) as Record<string, unknown>;
  const county = (fd.county_property_data ?? {}) as Record<string, unknown>;
  const derivedEnv = (fd.derived_envelope ?? {}) as Record<string, unknown>;
  const zoningEnv = (fd.zoning_envelope ?? {}) as Record<string, unknown>;
  const setbacks = (fd.setbacks ?? {}) as Record<string, unknown>;

  const currentZoningCode = (form.zoning_code as string) || (deal.zoning_code as string) || ((fd as any).zoning_district as string) || ((fd as any).zoning_code as string) || null;

  const lotWidth = county.lot_width_ft ?? fd.lot_width_ft ?? form.lot_width_ft ?? (deal as any).lot_width_ft ?? null;
  const lotDepth = county.lot_depth_ft ?? fd.lot_depth_ft ?? form.lot_depth_ft ?? (deal as any).lot_depth_ft ?? null;
  const coverage = fd.max_lot_coverage_pct ?? (zoningEnv as any)?.max_lot_coverage_pct ?? (deal as any).max_lot_coverage_pct ?? null;

  const frontVal = form.setbacks_front ?? setbacks.front ?? fd.setbacks_front ?? null;
  const sideVal = form.setbacks_side ?? setbacks.side ?? fd.setbacks_side ?? null;
  const rearVal = form.setbacks_rear ?? setbacks.rear ?? fd.setbacks_rear ?? null;
  const heightVal = form.max_height_ft ?? fd.max_height_ft ?? (zoningEnv as any)?.max_height_ft ?? null;
  const widthVal = form.max_width_ft ?? derivedEnv.max_width_ft ?? fd.max_width_ft ?? null;
  const depthVal = form.max_depth_ft ?? derivedEnv.max_depth_ft ?? fd.max_depth_ft ?? null;
  const lotSizeFallback = (Number(form.lot_size_sf) || Number(county.lot_size_sf) || Number(fd.lot_size_sf) || (lotWidth && lotDepth ? Number(lotWidth) * Number(lotDepth) : 0)) * 0.45 * 2;
  const buildableVal = form.max_buildable_sf ?? fd.max_buildable_sf ?? derivedEnv.max_buildable_sf ?? zoningEnv.max_buildable_sf ?? (lotSizeFallback > 0 ? Math.round(lotSizeFallback) : null);

  const n = (v: unknown): number | null => {
    if (v === null || v === undefined || v === "") return null;
    const x = Number(v);
    return Number.isFinite(x) ? x : null;
  };

  /** Re-derive the envelope from current inputs + any explicit updates, and save to DB. */
  const recalc = async (explicitChanges?: Record<string, unknown>) => {
    const currentForm = { ...form, ...(explicitChanges ?? {}) };
    const currentFd = ((currentForm.feasibility_data ?? deal.feasibility_data ?? {}) as Record<string, unknown>);
    const currentCounty = ((currentFd.county_property_data ?? {}) as Record<string, unknown>);

    const frontN = n(currentForm.setbacks_front ?? frontVal);
    const sideN = n(currentForm.setbacks_side ?? sideVal);
    const rearN = n(currentForm.setbacks_rear ?? rearVal);
    const lotWidthVal = n(currentCounty.lot_width_ft ?? lotWidth);
    const lotDepthVal = n(currentCounty.lot_depth_ft ?? lotDepth);
    const coverageVal = n(currentFd.max_lot_coverage_pct ?? coverage);
    const lotSizeVal = n(currentForm.lot_size_sf) ?? (lotWidthVal != null && lotDepthVal != null ? lotWidthVal * lotDepthVal : null);

    const env = deriveBuildableEnvelope({
      lotWidth: lotWidthVal,
      lotDepth: lotDepthVal,
      lotSize: lotSizeVal,
      front: frontN,
      side: sideN,
      rear: rearN,
      coveragePct: coverageVal,
    });

    const stampedFd: Record<string, unknown> = {
      ...currentFd,
      envelope_recalc: {
        ...env.debug,
        source: "user_override",
        recalculated_at: new Date().toISOString(),
      },
    };

    const patch: Record<string, unknown> = {
      ...(explicitChanges ?? {}),
      feasibility_data: stampedFd,
    };

    if (env.max_width_ft !== null) {
      set("max_width_ft", env.max_width_ft);
      patch.max_width_ft = env.max_width_ft;
    }
    if (env.max_depth_ft !== null) {
      set("max_depth_ft", env.max_depth_ft);
      patch.max_depth_ft = env.max_depth_ft;
    }
    if (env.max_buildable_sf !== null) {
      set("max_buildable_sf", env.max_buildable_sf);
      patch.max_buildable_sf = env.max_buildable_sf;
    }

    set("feasibility_data", stampedFd);
    await save(patch);

    if (env.max_width_ft !== null && env.max_depth_ft !== null) {
      toast.success("Envelope recalculated from your inputs.");
    } else if (!explicitChanges) {
      toast.info("Add lot width, depth, and setbacks to calculate the buildable envelope.");
    }
  };

  return (
    <DetailPanel title="Zoning & Envelope" icon={<Ruler className="size-3.5" />}>
      <div className="flex items-center justify-between gap-3 pb-3 border-b border-border/60">
        <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Zoning</span>
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-2.5 py-1 rounded-md bg-primary/10 text-primary text-xs font-display font-bold shrink-0">
            {currentZoningCode || "—"}
          </span>
          <EditableInput
            value={currentZoningCode}
            onChange={(v) => {
              set("zoning_code", v);
              void save({ zoning_code: v });
            }}
            compact
          />
        </div>
      </div>

      {(deal.zoning_summary as string | null) && (
        <p className="text-xs text-muted-foreground leading-relaxed py-2">{deal.zoning_summary as string}</p>
      )}

      <SetbackDiagram
        front={Number(frontVal) || 0}
        side={Number(sideVal) || 0}
        rear={Number(rearVal) || 0}
      />

      <DetailRow label="Front Setback" value={
        <EditableInput
          value={frontVal}
          placeholder="Not found in code — enter"
          onChange={(v) => {
            const val = num(v);
            set("setbacks_front", val);
            void recalc({ setbacks_front: val });
          }}
          type="number"
          suffix="ft"
        />
      } />
      <DetailRow label="Side Setback" value={
        <EditableInput
          value={sideVal}
          placeholder="Not found in code — enter"
          onChange={(v) => {
            const val = num(v);
            set("setbacks_side", val);
            void recalc({ setbacks_side: val });
          }}
          type="number"
          suffix="ft"
        />
      } />
      <DetailRow label="Rear Setback" value={
        <EditableInput
          value={rearVal}
          placeholder="Not found in code — enter"
          onChange={(v) => {
            const val = num(v);
            set("setbacks_rear", val);
            void recalc({ setbacks_rear: val });
          }}
          type="number"
          suffix="ft"
        />
      } />

      <div className="pt-1 border-t border-border/60" />

      <DetailRow label="Lot Width × Depth" value={
        <div className="flex items-center gap-1.5 justify-end">
          <EditableInput
            value={lotWidth}
            placeholder="Width"
            onChange={(v) => {
              const val = num(v);
              const nextCounty = { ...county, lot_width_ft: val };
              const nextFd = { ...fd, county_property_data: nextCounty };
              set("feasibility_data", nextFd);
              void recalc({ feasibility_data: nextFd });
            }}
            type="number"
            compact
          />
          <span className="text-muted-foreground">×</span>
          <EditableInput
            value={lotDepth}
            placeholder="Depth"
            onChange={(v) => {
              const val = num(v);
              const nextCounty = { ...county, lot_depth_ft: val };
              const nextFd = { ...fd, county_property_data: nextCounty };
              set("feasibility_data", nextFd);
              void recalc({ feasibility_data: nextFd });
            }}
            type="number"
            compact
            suffix="ft"
          />
        </div>
      } />
      <DetailRow label="Max Lot Coverage" value={
        <EditableInput
          value={coverage}
          placeholder="Not found in code"
          onChange={(v) => {
            const val = num(v);
            const nextFd = { ...fd, max_lot_coverage_pct: val };
            set("feasibility_data", nextFd);
            void recalc({ feasibility_data: nextFd });
          }}
          type="number"
          suffix="%"
        />
      } />
      <DetailRow label="Max Height" value={
        <EditableInput
          value={heightVal}
          placeholder="Not found in code"
          onChange={(v) => {
            const val = num(v);
            set("max_height_ft", val);
            void save({ max_height_ft: val });
          }}
          type="number"
          suffix="ft"
        />
      } />
      <DetailRow label="Max Width × Depth" value={
        <div className="flex items-center gap-1.5 justify-end">
          <EditableInput
            value={widthVal}
            onChange={(v) => {
              const val = num(v);
              set("max_width_ft", val);
              void save({ max_width_ft: val });
            }}
            type="number"
            compact
          />
          <span className="text-muted-foreground">×</span>
          <EditableInput
            value={depthVal}
            onChange={(v) => {
              const val = num(v);
              set("max_depth_ft", val);
              void save({ max_depth_ft: val });
            }}
            type="number"
            compact
            suffix="ft"
          />
        </div>
      } />
      <DetailRow label="Max Buildable" value={
        <EditableInput
          value={buildableVal}
          onChange={(v) => {
            const val = num(v);
            set("max_buildable_sf", val);
            void save({ max_buildable_sf: val });
          }}
          type="number"
          suffix="SF"
        />
      } />

      <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/60">
        <span className="text-[10px] text-muted-foreground leading-tight">
          Edit any input and the envelope re-derives automatically.
        </span>
        <button
          type="button"
          onClick={() => void recalc()}
          className="shrink-0 text-[10px] font-mono uppercase tracking-widest text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
        >
          Recalculate
        </button>
      </div>
    </DetailPanel>
  );
}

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
  placeholder,
  className,
  align = "right",
}: {
  value: unknown;
  onChange: (v: string) => void;
  onBlur?: (v?: string) => void;
  type?: string;
  suffix?: string;
  compact?: boolean;
  placeholder?: string;
  className?: string;
  align?: "left" | "right" | "center";
}) {
  const alignCls = align === "left" ? "text-left justify-start" : align === "center" ? "text-center justify-center" : "text-right justify-end";
  const defaultCls = `${compact ? "w-14" : "w-full"} bg-transparent border-0 border-b border-transparent hover:border-border focus:border-primary focus:outline-none px-1 py-0.5 text-sm font-medium ${align === "left" ? "text-left" : "text-right"} tabular-nums text-foreground`;
  const cls = className ? `${className}` : defaultCls;
  return (
    <span className={`inline-flex items-center gap-1 w-full ${alignCls}`}>
      {type === "number" ? (
        <NumericInput
          value={(value as string | number | null | undefined) ?? ""}
          placeholder={placeholder}
          onCommit={(plain: string) => {
            onChange(plain);
            if (onBlur) onBlur(plain);
          }}
          className={cls}
        />
      ) : (
        <input
          type={type}
          value={(value as string | number | null | undefined) ?? ""}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
          onBlur={(e) => onBlur?.(e.target.value)}
          className={cls}
        />
      )}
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




function SourceChip({ source }: { source: "override" | "verified" | "assumed" }) {
  const map = {
    verified: {
      label: "Verified · ALTA",
      cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700",
      Icon: ShieldCheck,
    },
    override: { label: "Manual entry", cls: "border-border bg-muted text-muted-foreground", Icon: Pencil },
    assumed: {
      label: "Assumption",
      cls: "border-accent-amber/40 bg-accent-amber/10 text-accent-amber",
      Icon: ShieldAlert,
    },
  } as const;
  const { label, cls, Icon } = map[source];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-mono uppercase tracking-wider ${cls}`}
    >
      <Icon className="size-2.5" />
      {label}
    </span>
  );
}

/** Budget-table status: is this line backed by a document yet, or still modeled? */
function VerificationChip({ source }: { source: UwSource }) {
  const map = {
    verified: {
      label: "Verified",
      cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700",
      Icon: ShieldCheck,
    },
    override: { label: "Entered", cls: "border-border bg-muted text-muted-foreground", Icon: Pencil },
    assumed: {
      label: "Pending",
      cls: "border-accent-amber/40 bg-accent-amber/10 text-accent-amber",
      Icon: ShieldAlert,
    },
  } as const;
  const { label, cls, Icon } = map[source];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-mono uppercase tracking-wider ${cls}`}
      title={
        source === "verified"
          ? "Backed by an uploaded document Foreman read."
          : source === "override"
            ? "You entered this number by hand — no document backing it yet."
            : "Modeled assumption. Pending verification against a real document."
      }
    >
      <Icon className="size-2.5" />
      {label}
    </span>
  );
}

function UwLine({

  label,
  hint,
  source,
  children,
}: {
  label: string;
  hint?: string;
  source?: "override" | "verified" | "assumed";
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5">
      <div className="min-w-0">
        <div className="text-sm text-muted-foreground flex items-center gap-2 flex-wrap">
          {label}
          {source ? <SourceChip source={source} /> : null}
        </div>
        {hint ? <div className="text-[11px] text-muted-foreground/80 leading-snug mt-0.5">{hint}</div> : null}
      </div>
      <div className="shrink-0 text-right">{children}</div>
    </div>
  );
}

function UnderwritingPanel({
  deal,
  underwriting,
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
    address?: string;
    city?: string | null;
    state?: string | null;
    max_buildable_sf: number | null;
    arv_estimate: number | null;
    feasibility_data: unknown;
    arv_status?: string | null;
    arv_assumptions?: unknown;
  };
  underwriting: ReturnType<typeof useDealUnderwriting>;
  form: Record<string, unknown>;
  set: (k: string, v: unknown) => void;
  save: (overrides?: Record<string, unknown>) => Promise<boolean>;
  num: (v: unknown) => number | null;
  strategyKey: string;
  setStrategyKey: (k: string) => void;
  isHomeowner?: boolean;
  onRequestBuildDetails?: () => void;
}) {
  const qc = useQueryClient();
  const feasibilityData = (form.feasibility_data ?? deal.feasibility_data) as unknown;
  const overrides = readOverrides(feasibilityData);
  const preset = STRATEGY_PRESETS.find((p) => p.id === strategyKey) ?? STRATEGY_PRESETS[0];
  const [exporting, setExporting] = useState(false);
  const [budgetEmailOpen, setBudgetEmailOpen] = useState(false);

  const applyOverride = (key: keyof UwOverrides, raw: string, persist: boolean) => {
    const value = raw === "" ? null : Number(raw);
    const fdObj = (feasibilityData ?? {}) as Record<string, unknown>;
    const nextFd = {
      ...fdObj,
      underwriting_overrides: {
        ...readOverrides(feasibilityData),
        [key]: Number.isFinite(value as number) ? value : null,
      },
    };
    set("feasibility_data", nextFd);
    if (key === "land_cost") {
      set("purchase_price", Number.isFinite(value as number) ? value : null);
    }
    if (persist) {
      void save({
        feasibility_data: nextFd,
        ...(key === "land_cost" ? { purchase_price: Number.isFinite(value as number) ? value : null } : {}),
      });
    }
  };

  const applyRawOverride = (key: keyof UwOverrides, value: string | null) => {
    const fdObj = (feasibilityData ?? {}) as Record<string, unknown>;
    const nextFd = {
      ...fdObj,
      underwriting_overrides: { ...readOverrides(feasibilityData), [key]: value },
    };
    set("feasibility_data", nextFd);
    void save({ feasibility_data: nextFd });
  };

  const dealLand = Number((form.purchase_price as number | null) ?? (deal as Record<string, unknown>).purchase_price) || null;
  const initialLand = overrides.land_cost ?? dealLand ?? null;

  const [localAcq, setLocalAcq] = useState<number | "" | null>(
    initialLand != null ? Number(initialLand) : ""
  );


  const {
    acquisition,
    estimateFacts,
    scheduleMonths,
    envelopeSf,
    arv,
    landFromDb,
    actuals,
    settlementVerified,
    settlementRequired,
    holdingRecord,
    financingRecord,
    uw,
  } = underwriting;

  useEffect(() => {
    if (acquisition?.purchase_price != null && Number(acquisition.purchase_price) > 0) {
      setLocalAcq(Number(acquisition.purchase_price));
    } else if (actuals?.land != null && Number(actuals.land) > 0) {
      setLocalAcq(Number(actuals.land));
    } else if (overrides.land_cost != null && Number(overrides.land_cost) > 0) {
      setLocalAcq(Number(overrides.land_cost));
    } else if (form.purchase_price != null && Number(form.purchase_price) > 0) {
      setLocalAcq(Number(form.purchase_price));
    } else if (uw?.land != null && Number(uw.land) > 0) {
      setLocalAcq(Number(uw.land));
    }
  }, [acquisition?.purchase_price, actuals?.land, uw?.land, overrides.land_cost, form.purchase_price]);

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
    if (error) {
      console.warn("Could not save to deal_acquisition:", error.message);
      return;
    }
    set("purchase_price", next);
    qc.invalidateQueries({ queryKey: ["deal_acquisition", deal.id] });
    toast.success("Land cost saved");
  };


  const hasOverrides = Object.values(overrides ?? {}).some((v) => v !== null && v !== undefined && v !== "");
  const propertyLine = [deal.address, [deal.city, deal.state].filter(Boolean).join(", ")]
    .filter(Boolean)
    .join(" · ");

  return (
    <section className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
      <header className="px-5 py-3 border-b border-border/60 flex items-center justify-between gap-3 bg-muted/30">
        <div className="flex items-center gap-2">
          <TrendingUp className="size-3.5 text-muted-foreground" />
          <h3 className="font-display font-bold text-[11px] uppercase tracking-widest text-foreground/70">
            {isHomeowner ? "Cost & Budget" : "Underwriting Calculator"}
          </h3>
        </div>
        {!isHomeowner && (
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              disabled={exporting}
              onClick={async (e) => {
                e.preventDefault();
                e.stopPropagation();
                setExporting(true);
                try {
                  await exportDevelopmentBudgetPdf(uw, {
                    propertyLine: propertyLine || (deal.address ?? "Development Budget"),
                    strategyLabel: preset.label,
                    estimateName: estimateFacts?.name ?? null,
                  });
                  toast.success("Development budget PDF downloaded");
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Could not create the PDF");
                } finally {
                  setExporting(false);
                }
              }}
            >
              {exporting ? <Loader2 className="size-3.5 mr-1.5 animate-spin" /> : <Download className="size-3.5 mr-1.5" />}
              PDF
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                try {
                  exportDevelopmentBudgetExcel(uw, {
                    propertyLine: propertyLine || (deal.address ?? "Development Budget"),
                    strategyLabel: preset.label,
                    estimateName: estimateFacts?.name ?? null,
                  });
                  toast.success("Development budget Excel downloaded");
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Could not create Excel");
                }
              }}
            >
              <FileSpreadsheet className="size-3.5 mr-1.5" />
              Excel
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setBudgetEmailOpen(true);
              }}
            >
              <Mail className="size-3.5 mr-1.5" />
              Email
            </Button>
          </div>
        )}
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

      <div className="p-5 space-y-5">
        {/* ---------- Verification banner ---------- */}
        <div
          className={`rounded-xl border p-3 flex items-start gap-2 text-xs ${
            settlementVerified
              ? "border-emerald-500/40 bg-emerald-500/5 text-emerald-700"
              : settlementRequired
              ? "border-red-500/40 bg-red-500/5 text-red-700"
              : "border-accent-amber/40 bg-accent-amber/5 text-accent-amber"
          }`}
        >
          {settlementVerified ? (
            <ShieldCheck className="size-4 mt-0.5 shrink-0" />
          ) : (
            <ShieldAlert className="size-4 mt-0.5 shrink-0" />
          )}
          <div>
            <div className="font-display font-bold text-[11px] uppercase tracking-wider">
              {settlementVerified
                ? "Verified development budget"
                : settlementRequired
                ? "Unverified — final closing statement missing"
                : "Working off assumptions"}
            </div>
            <div className="mt-0.5 leading-snug">
              {settlementVerified
                ? `Acquisition costs come from the recorded ${(acquisition?.settlement_doc_type ?? "ALTA").toUpperCase()} closing statement${
                    acquisition?.settlement_file_name ? ` (${acquisition.settlement_file_name})` : ""
                  }. Every other line is still modeled.`
                : settlementRequired
                ? "This property has closed but no final ALTA or HUD has been uploaded, so acquisition costs here are estimates. Upload it in the Acquisition step to verify this budget."
                : "No closing statement yet — acquisition costs are modeled. They become verified once the final ALTA or HUD is uploaded at closing."}
            </div>
          </div>
        </div>

        {/* ---------- Program ---------- */}
        <div className="rounded-xl border border-border bg-background p-4">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">Program</div>
          <UwLine
            label={isHomeowner ? "What zoning allows" : "Buildable SF (zoning envelope)"}
            hint="Maximum footprint allowed by the setbacks, height and coverage on this parcel."
          >
            <EditableInput
              value={overrides.buildable_sf ?? (envelopeSf || "")}
              placeholder={envelopeSf > 0 ? String(envelopeSf) : undefined}
              onChange={(v) => applyOverride("buildable_sf", v, true)}
              type="number"
              suffix="SF"
            />
          </UwLine>
          <UwLine
            label={isHomeowner ? "Home size you're building" : "SF being built (per estimate)"}
            hint={
              estimateFacts?.livingSf
                ? `Living SF from "${estimateFacts.name}"${
                    estimateFacts.lanai || estimateFacts.porch
                      ? ` · plus ${(estimateFacts.lanai + estimateFacts.porch).toLocaleString("en-US")} SF lanai & porch`
                      : ""
                  }. This is what the project cost is built from.`
                : "No estimate yet — modeled from zoning envelope or standard build, or enter it here."
            }
          >
            <EditableInput
              value={overrides.built_sf ?? (estimateFacts?.livingSf || uw.builtSf || "")}
              placeholder={uw.builtSf > 0 ? String(uw.builtSf) : ""}
              onChange={(v) => applyOverride("built_sf", v, true)}
              type="number"
              suffix="SF"
            />
          </UwLine>
        </div>

        {/* ---------- Acquisition ---------- */}
        <div className="rounded-xl border border-border bg-background p-4">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">Acquisition</div>
          <UwLine
            label={isHomeowner ? "What you paid for the land" : "Acquisition cost of land only"}
            hint="Purchase price of the dirt. Nothing else."
            source={uw.sources.land}
          >
            <EditableInput
              value={localAcq !== "" && localAcq != null ? localAcq : (overrides.land_cost ?? (uw.land > 0 ? uw.land : ""))}
              placeholder={uw.land > 0 ? String(uw.land) : undefined}
              onChange={(v) => {
                const numVal = v === "" ? "" : Number(v);
                setLocalAcq(numVal);
                applyOverride("land_cost", v, true);
              }}
              onBlur={saveAcq}
              type="number"
              suffix="$"
            />
          </UwLine>
          <UwLine
            label="Acquisition costs (closing)"
            source={uw.sources.acqFee}
            hint={`Title, survey, legal, recording and diligence paid at closing — costs you incur, not a fee you charge. Defaults to ${UW_DEFAULTS.acqFeePct}% of the land price.`}

          >
            <EditableInput
              value={overrides.acq_fee ?? uw.acqFee}
              onChange={(v) => applyOverride("acq_fee", v, true)}
              type="number"
              suffix="$"
            />
          </UwLine>
          <div className="flex items-center justify-between border-t border-border/60 pt-2 mt-1 text-sm font-semibold">
            <span>Total acquisition</span>
            <span className="font-mono tabular-nums">{money(uw.acquisitionTotal)}</span>
          </div>
        </div>

        {/* ---------- Construction ---------- */}
        <div className="rounded-xl border border-border bg-background p-4">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">Construction</div>
          <UwLine label="Cost per SF" hint="Only used when there's no estimate to price from.">
            <EditableInput
              value={overrides.hard_per_sf ?? uw.hardPerSf}
              onChange={(v) => applyOverride("hard_per_sf", v, true)}
              type="number"
              suffix="$/SF"
            />
          </UwLine>
          <UwLine
            label="Hard cost"
            hint={
              uw.hardFromEstimate
                ? `Pulled from "${estimateFacts?.name}" — the estimate you generated.`
                : "Modeled from SF × cost per SF until an estimate exists."
            }
          >
            {estimateFacts?.hasPricedItems ? money(uw.hard) : (
              <EditableInput
                value={overrides.hard_cost ?? uw.hard}
                onChange={(v) => applyOverride("hard_cost", v, true)}
                type="number"
                suffix="$"
              />
            )}
          </UwLine>
          <UwLine label="Soft cost" hint="Design, engineering, permits, impact fees, insurance during the build.">
            {estimateFacts?.hasPricedItems ? money(uw.soft) : (
              <EditableInput
                value={overrides.soft_cost ?? uw.soft}
                onChange={(v) => applyOverride("soft_cost", v, true)}
                type="number"
                suffix="$"
              />
            )}
          </UwLine>
          <UwLine label={`Contingency (${uw.contingencyPct}%)`} hint="Buffer on hard + soft cost for the unknowns.">
            <div className="flex items-center gap-2 justify-end">
              <EditableInput
                value={overrides.contingency_pct ?? uw.contingencyPct}
                onChange={(v) => applyOverride("contingency_pct", v, true)}
                type="number"
                suffix="%"
              />
              <EditableInput
                value={overrides.contingency ?? uw.contingency}
                onChange={(v) => applyOverride("contingency", v, true)}
                type="number"
                suffix="$"
              />
            </div>
          </UwLine>
          <div className="flex items-center justify-between border-t border-border/60 pt-2 mt-1 text-sm font-semibold">
            <span>Total construction</span>
            <span className="font-mono tabular-nums">{uw.constructionTotal.toLocaleString("en-US", { style: "currency", currency: "USD" })}</span>
          </div>
        </div>

        {/* ---------- Carry ---------- */}
        {!isHomeowner && (
          <div className="rounded-xl border border-border bg-background p-4">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
              Holding &amp; Financing
            </div>
            <UwLine
              label="Project duration"
              source={overrides.months != null && overrides.months !== ("" as never) ? "override" : undefined}
              hint={
                overrides.months != null && overrides.months !== ("" as never)
                  ? "Your duration — every carry cost below is recalculated across it. Clear the field to go back to the schedule."
                  : scheduleMonths
                  ? "Taken from the project schedule. Type a different number to override it."
                  : `No schedule yet — assuming ${UW_DEFAULTS.months} months.`
              }
            >
              <EditableInput
                value={overrides.months ?? Number(uw.months.toFixed(1))}
                onChange={(v) => applyOverride("months", v, true)}
                type="number"
                suffix="mo"
              />
            </UwLine>

            {/* Carry drivers — assumptions until a document backs them */}
            <UwLine
              label="Property taxes (annual)"
              source={uw.sources.taxes}
              hint={`${money(Math.round(uw.taxesAnnual / 12))}/mo × ${uw.months.toFixed(1)} mo = ${money(
                uw.holdingBreakdown.taxes,
              )} carried.`}
            >
              <EditableInput
                value={overrides.property_tax_annual ?? Math.round(uw.taxesAnnual)}
                onChange={(v) => applyOverride("property_tax_annual", v, true)}
                type="number"
                suffix="$/yr"
              />
            </UwLine>
            <UwLine
              label="Utilities (monthly)"
              source={uw.sources.utilities}
              hint={`${money(uw.holdingBreakdown.utilities)} across the hold.`}
            >
              <EditableInput
                value={overrides.utilities_monthly ?? Math.round(uw.utilitiesMonthly)}
                onChange={(v) => applyOverride("utilities_monthly", v, true)}
                type="number"
                suffix="$/mo"
              />
            </UwLine>
            <UwLine
              label="Property insurance (monthly)"
              source={uw.sources.insurance}
              hint={`${money(uw.holdingBreakdown.insurance)} across the hold.`}
            >
              <EditableInput
                value={overrides.insurance_monthly ?? Math.round(uw.insuranceMonthly)}
                onChange={(v) => applyOverride("insurance_monthly", v, true)}
                type="number"
                suffix="$/mo"
              />
            </UwLine>
            <UwLine
              label="Builder's risk"
              source={uw.sources.buildersRisk}
              hint={
                uw.buildersRiskInEstimate > 0
                  ? `${money(uw.buildersRiskInEstimate)} is already carried in the construction estimate, so it is not added again here. Enter a premium only if you carry it outside the build budget.`
                  : "One-time premium for the policy term. Upload the policy below and Foreman fills this in."
              }
            >
              <EditableInput
                value={overrides.builders_risk ?? uw.buildersRisk}
                onChange={(v) => applyOverride("builders_risk", v, true)}
                type="number"
                suffix="$"
              />
            </UwLine>
            {uw.holdingBreakdown.closingTaxProration > 0 && (
              <UwLine label="Tax proration at closing" source="verified" hint="From the recorded closing statement.">
                <span className="text-sm font-medium font-mono tabular-nums">
                  {money(uw.holdingBreakdown.closingTaxProration)}
                </span>
              </UwLine>
            )}
            <UwLine
              label="Total holding cost"
              source={uw.sources.holding}
              hint={
                overrides.holding_cost != null && overrides.holding_cost !== ("" as never)
                  ? "Fixed by you — clear this field to let it recalculate from the drivers above."
                  : `Taxes, utilities, insurance and builder's risk across ${uw.months.toFixed(1)} months.`
              }
            >
              <EditableInput
                value={overrides.holding_cost ?? uw.holding}
                onChange={(v) => applyOverride("holding_cost", v, true)}
                type="number"
                suffix="$"
              />
            </UwLine>

            <HoldingDocumentsPanel
              dealId={deal.id}
              record={holdingRecord}
              onUpdated={(nextActuals) => {
                const fdObj = (feasibilityData ?? {}) as Record<string, unknown>;
                const ovObj = { ...((fdObj.underwriting_overrides ?? {}) as Record<string, unknown>) };
                delete ovObj.holding_cost;
                if (nextActuals.builders_risk != null) delete ovObj.builders_risk;
                if (nextActuals.taxes_annual != null) delete ovObj.property_tax_annual;
                if (nextActuals.utilities_monthly != null) delete ovObj.utilities_monthly;
                if (nextActuals.insurance_monthly != null) delete ovObj.insurance_monthly;

                const nextFd = {
                  ...fdObj,
                  holding_actuals: nextActuals,
                  underwriting_overrides: ovObj,
                };
                set("feasibility_data", nextFd);
              }}
            />


            <div className="py-2">
              <div className="text-sm text-muted-foreground mb-1.5">How is this project financed?</div>
              <select
                value={uw.financingType}
                onChange={(e) => applyRawOverride("financing_type", e.target.value)}
                className="w-full h-9 rounded-md border border-input bg-transparent px-3 text-sm"
              >
                {FINANCING_TYPES.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-4 gap-2">
              <div>
                <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">Loan Amt</div>
                <EditableInput
                  value={overrides.loan_amount ?? ""}
                  onChange={(v) => applyOverride("loan_amount", v, true)}
                  type="number"
                  suffix="$"
                  placeholder={money(uw.loan)}
                />
              </div>
              <div>
                <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">LTC</div>
                <EditableInput
                  value={overrides.ltc_pct ?? uw.ltcPct}
                  onChange={(v) => applyOverride("ltc_pct", v, true)}
                  type="number"
                  suffix="%"
                />
              </div>
              <div>
                <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">Rate</div>
                <EditableInput
                  value={overrides.rate_pct ?? uw.ratePct}
                  onChange={(v) => applyOverride("rate_pct", v, true)}
                  type="number"
                  suffix="%"
                />
              </div>
              <div>
                <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">Points</div>
                <EditableInput
                  value={overrides.points_pct ?? uw.pointsPct}
                  onChange={(v) => applyOverride("points_pct", v, true)}
                  type="number"
                  suffix="%"
                />
              </div>
            </div>

            {/* Did the loan buy the land too? Interest then runs from day one. */}
            <label className="mt-3 flex items-start gap-2 rounded-lg border border-border/70 bg-muted/20 p-2.5 cursor-pointer">
              <Checkbox
                checked={uw.landFinanced}
                onCheckedChange={(c) => applyRawOverride("land_financed", c === true ? "1" : "0")}
                className="mt-0.5"
              />
              <span className="min-w-0">
                <span className="text-sm font-medium block">The loan also paid for the land</span>
                <span className="text-[11px] text-muted-foreground leading-snug block">
                  {uw.landFinanced
                    ? `${money(uw.landLoan)} drawn at closing and carried the full ${uw.months.toFixed(
                        1,
                      )} months — ${money(uw.financingBreakdown.landInterest)} of interest before a single draw.`
                    : "Off: only construction draws accrue interest, ramping to the average balance below."}
                </span>
              </span>
            </label>

            {uw.landFinanced && (
              <div className="grid grid-cols-2 gap-2 mt-2">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">
                    Land funded
                  </div>
                  <EditableInput
                    value={overrides.land_ltv_pct ?? uw.landLtvPct}
                    onChange={(v) => applyOverride("land_ltv_pct", v, true)}
                    type="number"
                    suffix="%"
                  />
                </div>
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">
                    Avg draw balance
                  </div>
                  <EditableInput
                    value={overrides.avg_outstanding_pct ?? uw.avgOutstandingPct}
                    onChange={(v) => applyOverride("avg_outstanding_pct", v, true)}
                    type="number"
                    suffix="%"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 mt-2">
              <div>
                <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">
                  Loan term
                </div>
                <EditableInput
                  value={overrides.loan_term_months ?? Number(uw.termMonths.toFixed(1))}
                  onChange={(v) => applyOverride("loan_term_months", v, true)}
                  type="number"
                  suffix="mo"
                />
              </div>
              <div>
                <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">
                  Default rate
                </div>
                <EditableInput
                  value={overrides.default_rate_pct ?? uw.defaultRatePct}
                  onChange={(v) => applyOverride("default_rate_pct", v, true)}
                  type="number"
                  suffix="%"
                />
              </div>
            </div>

            {uw.overageMonths > 0 ? (
              <p className="mt-1.5 text-[11px] text-amber-600 dark:text-amber-500 leading-snug">
                The {uw.months.toFixed(1)}-month hold runs {uw.overageMonths.toFixed(1)} months past the{" "}
                {uw.termMonths.toFixed(1)}-month term — {money(uw.financingBreakdown.defaultInterest)} of default
                interest at {uw.defaultRatePct}% is included below.
              </p>
            ) : (
              <p className="mt-1.5 text-[11px] text-muted-foreground leading-snug">
                The hold fits inside the term, so no default interest is charged. Shorten the term or lengthen the
                schedule to see the exposure.
              </p>
            )}

            <div className="grid grid-cols-3 gap-2 mt-2">
              <div>
                <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">
                  Ext. fee
                </div>
                <EditableInput
                  value={overrides.extension_fee_pct ?? uw.extensionFeePct}
                  onChange={(v) => applyOverride("extension_fee_pct", v, true)}
                  type="number"
                  suffix="%"
                />
              </div>
              <div>
                <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">
                  Extensions
                </div>
                <EditableInput
                  value={overrides.extension_count ?? uw.extensionCount}
                  onChange={(v) => applyOverride("extension_count", v, true)}
                  type="number"
                />
              </div>
              <div>
                <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1">
                  Other fees
                </div>
                <EditableInput
                  value={overrides.other_lender_fees ?? uw.otherLenderFees}
                  onChange={(v) => applyOverride("other_lender_fees", v, true)}
                  type="number"
                  suffix="$"
                />
              </div>
            </div>

            <div className="mt-3 rounded-lg border border-border/70 bg-muted/20 p-3 space-y-1 text-[11px]">
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1.5">
                {money(uw.loan)} total debt
              </div>
              {[
                ["Land interest", uw.financingBreakdown.landInterest],
                ["Construction interest", uw.financingBreakdown.constructionInterest],
                ["Default interest", uw.financingBreakdown.defaultInterest],
                [`Origination (${uw.pointsPct} pts)`, uw.financingBreakdown.originationFees],
                ["Extension fees", uw.financingBreakdown.extensionFees],
                ["Other lender fees", uw.financingBreakdown.otherLenderFees],
                ["Lender fees at closing", uw.financingBreakdown.verifiedLenderFees],
              ]
                .filter(([, v]) => Number(v) > 0)
                .map(([label, v]) => (
                  <div key={String(label)} className="flex justify-between text-muted-foreground">
                    <span>{label}</span>
                    <span className="font-mono tabular-nums">{money(Number(v))}</span>
                  </div>
                ))}
            </div>

            <UwLine
              label="Financing cost"
              source={uw.sources.financing}
              hint={
                overrides.financing_cost != null && overrides.financing_cost !== ("" as never)
                  ? "Fixed by you — clear this field to let it recalculate from the loan terms above."
                  : `${money(uw.loan)} of debt across ${uw.months.toFixed(1)} months at ${uw.ratePct}%.`
              }
            >
              <EditableInput
                value={overrides.financing_cost ?? uw.financing}
                onChange={(v) => applyOverride("financing_cost", v, true)}
                type="number"
                suffix="$"
              />
            </UwLine>

            <FinancingDocumentsPanel dealId={deal.id} record={financingRecord} />

          </div>
        )}

        {/* ---------- Disposition ---------- */}
        {!isHomeowner && (
          <div className="rounded-xl border border-border bg-background p-4">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">Disposition</div>
            <UwLine
              label={`Sales cost (${uw.salesPct}% of ARV)`}
              hint="Broker commission and seller-side closing costs at the sale."
            >
              <div className="flex items-center gap-2 justify-end">
                <EditableInput
                  value={overrides.sales_pct ?? uw.salesPct}
                  onChange={(v) => applyOverride("sales_pct", v, true)}
                  type="number"
                  suffix="%"
                />
                <EditableInput
                  value={overrides.sales_cost ?? uw.sales}
                  onChange={(v) => applyOverride("sales_cost", v, true)}
                  type="number"
                  suffix="$"
                />
              </div>
            </UwLine>
          </div>
        )}

        {hasOverrides && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                const fdObj = (feasibilityData ?? {}) as Record<string, unknown>;
                const nextFd = { ...fdObj, underwriting_overrides: {} };
                set("feasibility_data", nextFd);
                void save({ feasibility_data: nextFd });
              }}
              className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
            >
              Reset to calculated
            </button>
          </div>
        )}

        {/* ---------- Development budget ---------- */}
        {(() => {
          const rows: [string, number, UwSource][] = [
            ["Land (land only)", uw.land, uw.sources.land],
            ["Acquisition costs (closing)", uw.acqFee, uw.sources.acqFee],
            ["Hard cost", uw.hard, uw.sources.hard],
            ["Soft cost", uw.soft, uw.sources.soft],
            ["Contingency", uw.contingency, uw.sources.contingency],
            ...(!isHomeowner
              ? ([
                  ["Holding cost", uw.holding, uw.sources.holding],
                  ["Financing cost", uw.financing, uw.sources.financing],
                  ["Sales cost", uw.sales, uw.sources.sales],
                ] as [string, number, UwSource][])
              : []),
          ];
          const verified = rows.filter(([, , s]) => s === "verified").length;

          return (
            <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-3 mb-1">
                <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                  Development Budget
                </div>
                <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                  {verified} of {rows.length} verified
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground/90 leading-snug pb-1">
                Every line starts as an assumption and turns verified once a real document backs it — the closing
                statement, loan agreement, tax and utility bills, insurance policies. When they all read verified, this
                is the project P&L.
              </p>
              <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 gap-y-1.5 items-center">
                <div className="text-[9px] font-mono uppercase tracking-wider text-muted-foreground/70">Line item</div>
                <div className="text-[9px] font-mono uppercase tracking-wider text-muted-foreground/70 text-right">
                  Amount
                </div>
                <div className="text-[9px] font-mono uppercase tracking-wider text-muted-foreground/70 text-right">
                  Status
                </div>
                {rows.map(([label, value, source]) => (
                  <Fragment key={label}>
                    <span className="text-sm text-muted-foreground">{label}</span>
                    <span className="text-sm font-mono tabular-nums text-right">{money(Number(value))}</span>
                    <span className="text-right">
                      <VerificationChip source={source} />
                    </span>
                  </Fragment>
                ))}
                <span className="col-span-3 border-t border-border/60 pt-0.5" />
                <span className="text-sm font-bold">
                  {isHomeowner ? "Total cost to build" : "Total development cost"}
                </span>
                <span className="text-sm font-bold font-mono tabular-nums text-right">{uw.totalCost.toLocaleString("en-US", { style: "currency", currency: "USD" })}</span>
                <span />
              </div>
              {uw.builtSf > 0 && (
                <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1">
                  <span>Hard $/SF · all-in $/SF</span>
                  <span className="font-mono tabular-nums">
                    {money(Math.round(uw.hardPerSfActual))} · {money(Math.round(uw.allInPerSf))}
                  </span>
                </div>
              )}
            </div>
          );
        })()}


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
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => onRequestBuildDetails?.()}
                  >
                    Re-run ARV
                  </Button>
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
              <span className={`font-display font-bold text-4xl ${uw.roi >= 15 ? "text-emerald-600" : uw.roi >= 0 ? "text-accent-amber" : "text-red-500"}`}>
                {uw.roi.toFixed(1)}%
              </span>
              <span className="text-xs font-mono text-muted-foreground">
                {uw.profit >= 0 ? "+" : ""}{money(uw.profit)}
              </span>
            </div>
            <div className="mt-1 text-[11px] text-muted-foreground">
              Margin on ARV {uw.margin.toFixed(1)}% · ARV {money(uw.arv)}
            </div>
          </div>
        )}
      </div>

      <EmailReportDialog
        open={budgetEmailOpen}
        onOpenChange={setBudgetEmailOpen}
        reportTitle={`Development Budget — ${propertyLine || deal.address || "Project"}`}
        companyName="Builtraa"
        onGenerateAttachments={async (formats) => {
          const atts: ReportAttachment[] = [];
          const opts = {
            propertyLine: propertyLine || (deal.address ?? "Development Budget"),
            strategyLabel: preset.label,
            estimateName: estimateFacts?.name ?? null,
          };
          if (formats.includes("pdf")) {
            const { base64, filename } = await generateDevelopmentBudgetPdf(uw, opts);
            atts.push({ filename, content: base64, format: "pdf" });
          }
          if (formats.includes("xlsx")) {
            const { base64, filename } = generateDevelopmentBudgetExcel(uw, opts);
            atts.push({ filename, content: base64, format: "xlsx" });
          }
          return atts;
        }}
      />
    </section>
  );
}


/* ============================== ROADMAP PHASE ============================== */

type ChecklistTask = { id: string; title: string; done: boolean; assignee: string | null; due_date: string | null };

function RoadmapPhase({
  stage,
  stageState = "upcoming",
  isLast,
  services,
  orderedServiceIds,
  onOrder,
  tasks,
  selectionMode,
  selectedTaskIds,
  onSelectTask,
  onAddTask,
  onToggleTask,
  onRenameTask,
  onDeleteTask,
  onUpdateTaskMeta,
  team,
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
  selectionMode: boolean;
  selectedTaskIds: Set<string>;
  onSelectTask: (id: string, selected: boolean) => void;
  onAddTask: (title: string) => void | Promise<void>;
  onToggleTask: (id: string, done: boolean) => void | Promise<void>;
  onRenameTask: (id: string, title: string) => void | Promise<void>;
  onDeleteTask: (id: string) => void | Promise<void>;
  onUpdateTaskMeta: (id: string, patch: { assignee?: string | null; due_date?: string | null }) => void | Promise<void>;
  team: TaskAssigneeOption[];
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
          <div className="w-full flex items-center gap-3 p-3 text-left">
            <CollapsibleTrigger asChild>
              <button type="button" className="flex-1 min-w-0 text-left focus:outline-none">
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
                  {stage.skippable && (
                    <span className="text-[9px] font-display font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-accent-amber/15 text-accent-amber-deep border border-accent-amber/30">
                      Skippable
                    </span>
                  )}
                </div>
                <div className="text-[13px] text-muted-foreground mt-0.5 leading-snug">{stage.subtitle}</div>
              </button>
            </CollapsibleTrigger>

            <div className="flex items-center gap-2.5 shrink-0">
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="size-5 inline-flex items-center justify-center rounded-full text-muted-foreground hover:text-primary hover:bg-primary/10 transition"
                    aria-label={`What is ${stage.title}?`}
                  >
                    <Info className="size-3.5" />
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  side="top"
                  align="start"
                  className="max-w-xs text-sm leading-relaxed bg-card border-border"
                >
                  <div className="font-display font-bold text-xs uppercase tracking-wider text-primary mb-1.5">
                    {stage.title}
                  </div>
                  <p className="text-foreground/80">{stage.explainer}</p>
                </PopoverContent>
              </Popover>

              <CollapsibleTrigger asChild>
                <button type="button" className="flex items-center gap-2 text-muted-foreground hover:text-foreground focus:outline-none">
                  {tasks.length > 0 && (
                    <span className="text-[11px] font-mono text-muted-foreground">
                      {doneCount}/{tasks.length}
                    </span>
                  )}
                  {open ? <ChevronUp className="size-4 text-muted-foreground" /> : <ChevronDown className="size-4 text-muted-foreground" />}
                </button>
              </CollapsibleTrigger>
            </div>
          </div>

          <CollapsibleContent>
            <div className="px-4 pb-5 pt-1 space-y-5">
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
                      selectionMode={selectionMode}
                      selected={selectedTaskIds.has(t.id)}
                      onSelect={(selected) => onSelectTask(t.id, selected)}
                      onToggle={(done) => onToggleTask(t.id, done)}
                      onRename={(title) => onRenameTask(t.id, title)}
                      onDelete={() => onDeleteTask(t.id)}
                      onUpdateMeta={(patch) => onUpdateTaskMeta(t.id, patch)}
                      team={team}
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

              <div className="pt-1 text-xs text-muted-foreground">
                Need something else?{" "}
                <Link
                  to="/marketplace"
                  className="inline-flex items-center gap-1 font-display font-bold uppercase tracking-wider text-[11px] text-primary hover:underline"
                >
                  Browse the Marketplace <ArrowRight className="size-3.5" />
                </Link>
              </div>
            </div>
          </CollapsibleContent>
        </div>
      </Collapsible>
    </li>
  );
}

/** All Builtraa first-party services — compact bar + slide-over with the full set. */
function BuildOSServicesPanel({
  services,
  orderedServiceIds,
  onOrder,
}: {
  services: ServiceRow[];
  orderedServiceIds: Set<string>;
  onOrder: (s: ServiceRow) => void;
}) {
  const [open, setOpen] = useState(false);
  const buildos = services.filter((s) => s.type === "buildos");
  if (!buildos.length) return null;

  const orderedCount = buildos.filter((s) => orderedServiceIds.has(s.id)).length;
  const sorted = [...buildos].sort(
    (a, b) => Number(orderedServiceIds.has(b.id)) - Number(orderedServiceIds.has(a.id)),
  );

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="w-full bg-card border border-border rounded-2xl px-4 py-3 shadow-sm hover:border-primary/40 transition grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 text-left"
      >
        <span className="size-8 shrink-0 rounded-xl bg-primary/10 text-primary flex items-center justify-center ring-1 ring-primary/20">
          <Sparkles className="size-4" />
        </span>
        <span className="min-w-0">
          <span className="block font-display font-bold text-sm text-foreground">Builtraa Services</span>
          <span className="block truncate text-xs text-muted-foreground">
            {buildos.map((s) => s.name).join(" · ")}
          </span>
        </span>
        <span className="flex items-center gap-2 shrink-0">
          {orderedCount > 0 && (
            <span className="hidden sm:inline text-[10px] font-display font-bold uppercase tracking-wider px-2 py-1 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
              {orderedCount} ordered
            </span>
          )}
          <span className="inline-flex items-center gap-1 text-[11px] font-display font-bold uppercase tracking-wider text-primary">
            View all <ArrowRight className="size-3.5" />
          </span>
        </span>
      </button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full sm:max-w-md flex flex-col gap-0 p-0">
          <SheetHeader className="p-6 pb-4 border-b border-border">
            <SheetTitle className="font-display font-bold text-lg">Order a Builtraa service</SheetTitle>
            <SheetDescription className="text-sm leading-relaxed">
              Order any of these for this property — Foreman walks you through it right here, no marketplace trip required.
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto p-5 space-y-3">
            {sorted.map((s) => {
              const ordered = orderedServiceIds.has(s.id);
              return (
                <div
                  key={s.id}
                  className={`rounded-2xl border p-4 flex flex-col gap-2 ${
                    ordered ? "bg-emerald-500/5 border-emerald-500/30" : "bg-background border-border"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-display font-bold text-sm text-foreground leading-tight">{s.name}</span>
                    <span className="text-xs font-mono font-semibold text-foreground shrink-0">{servicePrice(s)}</span>
                  </div>
                  {s.description && (
                    <p className="text-xs text-muted-foreground leading-relaxed">{s.description}</p>
                  )}
                  {ordered ? (
                    <span className="inline-flex w-fit items-center gap-1.5 text-[10px] font-display font-bold uppercase tracking-wider px-2 py-1 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="size-3" /> Ordered
                    </span>
                  ) : (
                    <button
                      onClick={() => {
                        setOpen(false);
                        onOrder(s);
                      }}
                      className="w-full text-[10px] font-display font-bold uppercase tracking-wider px-3 py-2 rounded-md bg-primary text-primary-foreground hover:opacity-90"
                    >
                      Order with Foreman
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <div className="border-t border-border p-5">
            <Link
              to="/marketplace"
              className="inline-flex items-center gap-1 text-[11px] font-display font-bold uppercase tracking-wider text-primary hover:underline"
            >
              Browse Marketplace <ArrowRight className="size-3.5" />
            </Link>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}




function TaskRow({
  task,
  selectionMode,
  selected,
  onSelect,
  onToggle,
  onRename,
  onDelete,
  onUpdateMeta,
  team,
}: {
  task: ChecklistTask;
  selectionMode: boolean;
  selected: boolean;
  onSelect: (selected: boolean) => void;
  onToggle: (done: boolean) => void | Promise<void>;
  onRename: (title: string) => void | Promise<void>;
  onDelete: () => void | Promise<void>;
  onUpdateMeta: (patch: { assignee?: string | null; due_date?: string | null }) => void | Promise<void>;
  team: TaskAssigneeOption[];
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
      {selectionMode && <Checkbox checked={selected} onCheckedChange={(checked) => onSelect(checked === true)} aria-label={`Select task ${task.title}`} />}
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
      <TaskAssigneeSelect value={task.assignee} onChange={(assignee) => void onUpdateMeta({ assignee })}
        options={team} className="h-7 w-[150px] text-xs shrink-0" />
      <input
        type="date"
        value={task.due_date ?? ""}
        onChange={(e) => void onUpdateMeta({ due_date: e.target.value || null })}
        className="h-7 shrink-0 rounded-md border border-border bg-background px-2 text-xs text-muted-foreground tabular-nums"
        aria-label="Due date"
      />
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

/* ============================== ACTIVITY TIMELINE ============================== */

function ActivityTimeline({
  dealId: propsDealId,
  deal,
  ownerName,
}: {
  dealId?: string;
  deal: { id?: string; created_at: string; updated_at: string; status: string; decision: string | null; documents?: any };
  ownerName: string | null;
}) {
  const dealId = propsDealId || deal.id || "";

  const { data: dbActivities = [], isError: activityLoadFailed, refetch: reloadActivities } = useQuery({
    queryKey: ["deal-activities", dealId],
    enabled: !!dealId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deal_activities" as any)
        .select("*")
        .eq("deal_id", dealId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data as any[]) || [];
    },
  });

  // Query linked estimate bills and items for this deal to surface posted bills in activity feed
  const { data: linkedBills = [] } = useQuery({
    queryKey: ["deal-activity-estimate-bills", dealId],
    enabled: !!dealId,
    queryFn: async () => {
      try {
        // Find estimates belonging directly to this deal, or linked via projects where source_deal_id = dealId
        const { data: directEsts } = await supabase
          .from("estimates")
          .select("id, name")
          .eq("deal_id", dealId);

        let allEstIds = (directEsts || []).map((e) => e.id);

        // Also check if any project has deal_id or source_deal_id matching this deal
        const { data: linkedProjects } = await supabase
          .from("projects")
          .select("id, estimate_id")
          .or(`deal_id.eq.${dealId},source_deal_id.eq.${dealId}`);

        if (linkedProjects && linkedProjects.length > 0) {
          const projectIds = linkedProjects.map((p) => p.id);
          allEstIds = Array.from(new Set([...allEstIds, ...linkedProjects.flatMap((project) => project.estimate_id ? [project.estimate_id] : [])]));
          const { data: projEsts } = await supabase
            .from("estimates")
            .select("id, name")
            .in("project_id", projectIds);
          if (projEsts) {
            allEstIds = Array.from(new Set([...allEstIds, ...projEsts.map((e) => e.id)]));
          }
        }

        if (allEstIds.length === 0) return [];

        const billsList: Array<{
          id: string;
          estimate_id: string;
          item_id?: string | null;
          vendor_name?: string | null;
          amount?: number;
          document_name?: string | null;
          document_url?: string | null;
          storage_path?: string | null;
          created_at?: string;
          item_description?: string;
        }> = [];

        for (const estId of allEstIds) {
          const [{ data: currentBills, error }, { data: legacyBills }, { data: items }] = await Promise.all([
            supabase.from("estimate_item_bills")
              .select("id, estimate_id, item_id, vendor_name, amount, notes, created_at")
              .eq("estimate_id", estId),
            (supabase as any).from("app_settings").select("value").eq("key", `estimate_bills:${estId}`).maybeSingle(),
            supabase.from("estimate_items").select("id, description").eq("estimate_id", estId),
          ]);
          if (error) console.warn("[ActivityTimeline] could not load current bills:", error);
          const descriptionById = new Map(items?.map((item) => [item.id, item.description]));
          const byId = new Map<string, (typeof billsList)[number]>();
          try {
            const raw = legacyBills?.value;
            const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
            if (Array.isArray(parsed)) {
              for (const bill of parsed) {
                if (!bill.id || !bill.item_id) continue;
                byId.set(bill.id, { ...bill, item_description: descriptionById.get(bill.item_id) });
              }
            }
          } catch {
            // An invalid legacy record must not hide current postings.
          }
          for (const bill of currentBills ?? []) {
            if (!bill.item_id) continue;
            let source: Pick<(typeof billsList)[number], "document_name" | "document_url" | "storage_path"> = {};
            try {
              const notes = bill.notes ? JSON.parse(bill.notes) : null;
              source = {
                document_name: notes?.document_name,
                document_url: notes?.document_url,
                storage_path: notes?.storage_path,
              };
            } catch {
              // Older bills may have plain text notes.
            }
            const legacy = byId.get(bill.id);
            byId.set(bill.id, {
              ...bill,
              document_name: source.document_name ?? legacy?.document_name,
              document_url: source.document_url ?? legacy?.document_url,
              storage_path: source.storage_path ?? legacy?.storage_path,
              item_description: descriptionById.get(bill.item_id),
            });
          }
          billsList.push(...byId.values());
        }

        return billsList;
      } catch (err) {
        console.warn("[ActivityTimeline] error fetching linked bills:", err);
        return [];
      }
    },
  });

  const events = useMemo(() => {
    const list: Array<{
      id?: string;
      ts?: string | null;
      title: string;
      detail: string;
      actor?: string;
      fileName?: string | null;
      fileUrl?: string | null;
      storagePath?: string | null;
      tone: "primary" | "amber" | "emerald" | "blue";
    }> = [
      { ts: deal.created_at, title: "Deal created", detail: `Added by ${ownerName ?? "—"}`, actor: ownerName || "User", tone: "primary" },
    ];

    // Add local fallback activities
    if (dealId) {
      const local = getLocalActivities(dealId);
      for (const act of local) {
        list.push({
          id: act.id,
          ts: act.created_at,
          title: act.title,
          detail: act.description || "",
          actor: act.actor || "Foreman AI",
          fileName: act.file_name,
          fileUrl: act.file_url,
          storagePath: act.storage_path,
          tone: act.activity_type === "bill_posted" ? "emerald" : "blue",
        });
      }
    }

    // Add database activities
    for (const act of dbActivities) {
      list.push({
        id: act.id,
        ts: act.created_at,
        title: act.title,
        detail: act.description || "",
        actor: act.actor || "Foreman AI",
        fileName: act.file_name,
        fileUrl: act.file_url,
        storagePath: act.storage_path,
        tone: act.activity_type === "bill_posted" ? "emerald" : "blue",
      });
    }

    // Add estimate bills linked to deal/estimates
    for (const bill of linkedBills) {
      const amtStr = bill.amount != null ? Number(bill.amount).toLocaleString("en-US", { style: "currency", currency: "USD" }) : "";
      const vendor = bill.vendor_name || "Vendor";
      list.push({
        id: bill.id,
        ts: bill.created_at,
        title: `Posted bill "${bill.document_name || vendor}" (${amtStr})`,
        detail: `Posted to estimate line: "${bill.item_description || bill.item_id}" (Vendor: ${vendor})`,
        fileName: bill.document_name,
        fileUrl: bill.document_url,
        storagePath: bill.storage_path,
        tone: "emerald",
      });
    }

    // Add document upload activities from deal_documents_vault_ localStorage
    if (dealId) {
      try {
        const rawVault = typeof window !== "undefined" ? localStorage.getItem(`deal_documents_vault_${dealId}`) : null;
        if (rawVault) {
          const vaultDocs = JSON.parse(rawVault);
          if (Array.isArray(vaultDocs)) {
            for (const d of vaultDocs) {
              if (d.name && (d.kind === "file" || d.storage_path)) {
                const isInvoice = /bill|invoice|receipt/i.test(d.name);
                const isFeasibility = /feasibility|zoning/i.test(d.name);
                const isArv = /arv|valuation/i.test(d.name);
                const isForemanDoc = isFeasibility || isArv || /foreman/i.test(d.folder || "") || /foreman/i.test(d.name);

                // Client requirement: Foreman documents MUST ALWAYS be organized into "Foreman Deliverables"
                let folderLabel = isForemanDoc ? "Foreman Deliverables" : (d.folder || d.category || "Document Vault");

                list.push({
                  ts: d.created_at || d.added_at,
                  title: isInvoice
                    ? `Categorized invoice "${d.name}"`
                    : isFeasibility
                      ? `Foreman generated Feasibility Report "${d.name}"`
                      : isArv
                        ? `Foreman generated ARV Report "${d.name}"`
                        : `Document uploaded "${d.name}"`,
                  detail: isInvoice
                    ? "Categorized as an invoice."
                    : `Organized into "${folderLabel}".`,
                  actor: isForemanDoc ? "Foreman AI" : "Document Vault",
                  fileName: d.name,
                  fileUrl: d.url,
                  storagePath: d.storage_path,
                  tone: isInvoice ? "emerald" : "blue",
                });
              }
            }
          }
        }
      } catch {}
    }

    // Add document upload activities from deal.documents array
    const docs = Array.isArray(deal.documents) ? deal.documents : [];
    for (const d of docs) {
      if (d.added_at || d.name) {
        const isInvoice = /bill|invoice|receipt/i.test(d.name || "");
        const isFeasibility = /feasibility|zoning/i.test(d.name || "") || /feasibility/i.test(d.category || "");
        const isArv = /arv|valuation/i.test(d.name || "") || /arv/i.test(d.category || "");
        const isForeman = /foreman/i.test(d.folder || "") || /foreman/i.test(d.name || "") || isFeasibility || isArv;

        // Client requirement: Foreman documents MUST ALWAYS be organized into "Foreman Deliverables"
        let folderLabel = isForeman || isFeasibility || isArv ? "Foreman Deliverables" : (d.folder || d.category || "General Documents");

        list.push({
          ts: d.added_at || deal.updated_at,
          title: isInvoice
            ? `Foreman categorized invoice "${d.name}"`
            : isFeasibility
              ? `Foreman generated Feasibility Report "${d.name}"`
              : isArv
                ? `Foreman generated ARV Report "${d.name}"`
                : isForeman
                  ? `Foreman categorized "${d.name}"`
                  : `Document uploaded "${d.name}"`,
          detail: `Organized into "${folderLabel}"`,
          actor: isForeman ? "Foreman AI" : "Document Vault",
          fileName: d.name,
          fileUrl: d.url,
          storagePath: d.storage_path,
          tone: isForeman ? "emerald" : "blue",
        });
      }
    }

    // Deduplicate by fileName or title + ts
    const unique: typeof list = [];
    const seenKeys = new Set<string>();
    for (const item of list.sort((a, b) => (b.ts ? Date.parse(b.ts) : 0) - (a.ts ? Date.parse(a.ts) : 0))) {
      const key = item.id ?? `${item.fileName ?? ""}_${item.title}_${item.ts ?? ""}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        unique.push(item);
      }
    }
    return unique;
  }, [deal, ownerName, dbActivities, dealId, linkedBills]);

  const openDoc = async (doc: { storagePath?: string | null; fileUrl?: string | null; fileName?: string | null }) => {
    if (doc.fileUrl) {
      window.open(doc.fileUrl, "_blank", "noopener,noreferrer");
      return;
    }
    if (doc.storagePath) {
      try {
        const { data, error } = await supabase.storage.from("deal-files").createSignedUrl(doc.storagePath, 3600);
        if (!error && data?.signedUrl) {
          window.open(data.signedUrl, "_blank", "noopener,noreferrer");
          return;
        }
      } catch {/* noop */}
    }
    toast.error(`Could not open document "${doc.fileName || "File"}"`);
  };

  return (
    <div className="bg-card border border-border rounded-2xl p-6 shadow-sm">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="font-display font-bold text-lg mb-1 flex items-center gap-2">
            <ActivityIcon className="size-5 text-primary" /> Activity Feed
          </h2>
          <p className="text-xs text-muted-foreground">Document uploads, estimate postings, and line corrections.</p>
        </div>
      </div>

      {activityLoadFailed && (
        <div role="alert" className="mb-4 flex items-center gap-3 text-sm">
          <span>Could not load saved activity.</span>
          <button type="button" className="font-medium text-primary underline" onClick={() => void reloadActivities()}>
            Try again
          </button>
        </div>
      )}
      <ol className="space-y-5">
        {events.map((e, i) => (
          <li key={e.id ?? `${e.title}_${e.ts ?? ""}_${e.fileName ?? ""}`} className="flex gap-4">
            <div className="flex flex-col items-center">
              <div
                className={`size-3 rounded-full mt-1 flex items-center justify-center ${
                  e.actor?.includes("Foreman")
                    ? "bg-emerald-500 ring-4 ring-emerald-500/20 text-white"
                    : e.tone === "primary"
                    ? "bg-primary ring-4 ring-primary/20"
                    : "bg-amber-500 ring-4 ring-amber-500/20"
                }`}
              />
              {i < events.length - 1 && <div className="w-px flex-1 bg-border mt-1.5" />}
            </div>
            <div className="flex-1 pb-2 rounded-xl border border-border/60 bg-muted/20 p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-bold text-foreground flex items-center gap-2">
                  <span>{e.title}</span>
                  {e.actor && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                        e.actor.includes("Foreman")
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30"
                          : "bg-muted text-muted-foreground border border-border"
                      }`}
                    >
                      {e.actor}
                    </span>
                  )}
                </div>
                <div className="text-[10px] font-mono text-muted-foreground shrink-0">
                  {e.ts ? new Date(e.ts).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "medium" }) : "Time unavailable"}
                </div>
              </div>

              {e.detail && <div className="text-xs text-muted-foreground mt-1 whitespace-pre-line">{e.detail}</div>}

              {e.fileName && (
                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void openDoc({ fileName: e.fileName, fileUrl: e.fileUrl, storagePath: e.storagePath })}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-background border border-border px-2.5 py-1 text-xs font-mono font-semibold text-primary hover:bg-accent transition"
                  >
                    <FolderOpen className="size-3.5 text-primary" />
                    <span>{e.fileName}</span>
                  </button>
                </div>
              )}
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
  onOpenChat,
}: {
  deal: Record<string, unknown>;
  dealId: string;
  forceOpen?: boolean;
  onClose?: () => void;
  onOpenChat?: () => void;
}) {
  const qc = useQueryClient();
  const arvStatus = (deal.arv_status as string | null | undefined) ?? null;
  const [dismissed, setDismissed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [isEditing, setIsEditing] = useState(false);

  const sp = (deal.subject_program as Record<string, { value?: unknown }> | null) ?? {};

  const [productType, setProductType] = useState<ProductTypeOpt | "">(
    (sp.product_type?.value as ProductTypeOpt) || "single_family",
  );
  const [livingSf, setLivingSf] = useState<string>(
    sp.finished_living_sf?.value != null ? String(sp.finished_living_sf.value) : "",
  );
  const [bedrooms, setBedrooms] = useState<string>(
    sp.bedrooms?.value != null ? String(sp.bedrooms.value) : "3",
  );
  const [bathrooms, setBathrooms] = useState<string>(
    sp.bathrooms?.value != null ? String(sp.bathrooms.value) : "2.5",
  );
  const [stories, setStories] = useState<string>(
    sp.stories?.value != null ? String(sp.stories.value) : "1",
  );
  const [hasPool, setHasPool] = useState<boolean>(
    Boolean(sp.has_pool?.value),
  );
  const [finishLevel, setFinishLevel] = useState<FinishLevelOpt | "">(
    (sp.finish_level?.value as FinishLevelOpt) || "builder_standard",
  );
  const [grossSf, setGrossSf] = useState<string>(
    sp.gross_construction_sf?.value != null ? String(sp.gross_construction_sf.value) : "",
  );

  useEffect(() => {
    const p = (deal.subject_program as Record<string, { value?: unknown }> | null) ?? {};
    if (p.product_type?.value) setProductType(p.product_type.value as ProductTypeOpt);
    if (p.finished_living_sf?.value != null) setLivingSf(String(p.finished_living_sf.value));
    if (p.bedrooms?.value != null) setBedrooms(String(p.bedrooms.value));
    if (p.bathrooms?.value != null) setBathrooms(String(p.bathrooms.value));
    if (p.stories?.value != null) setStories(String(p.stories.value));
    if (p.has_pool?.value != null) setHasPool(Boolean(p.has_pool.value));
    if (p.finish_level?.value) setFinishLevel(p.finish_level.value as FinishLevelOpt);
    if (p.gross_construction_sf?.value != null) setGrossSf(String(p.gross_construction_sf.value));
  }, [deal.subject_program]);

  if (dismissed && !forceOpen && !isEditing) return null;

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

      qc.invalidateQueries({ queryKey: ["deal", dealId] });

      toast.info("Foreman is analyzing comparable sales and generating report…");
      const { result, fileName, deliveryError } = await runArvAndDeliver(dealId);
      qc.invalidateQueries({ queryKey: ["deal", dealId] });
      qc.invalidateQueries({ queryKey: ["deal-documents", dealId] });
      
      if (fileName) {
        toast.success(
          `ARV updated to $${result.arv_estimate.toLocaleString("en-US")} — report delivered to "${FOREMAN_FOLDER_NAME}".`,
        );
      } else {
        toast.success(`ARV updated to $${result.arv_estimate.toLocaleString("en-US")}.`);
        if (deliveryError) console.warn("ARV report filing info:", deliveryError);
      }
      setIsEditing(false);
      onClose?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not run the ARV pass");
    } finally {
      setSubmitting(false);
    }
  };

  const isVerified = arvStatus === "verified" || (deal.arv_estimate != null && Number(deal.arv_estimate) > 0);
  const arvFigure = deal.arv_estimate ? Number(deal.arv_estimate) : 0;
  const showSummaryCard = isVerified && !forceOpen && !isEditing;

  if (showSummaryCard) {
    const selectedProd = PRODUCT_TYPE_OPTIONS.find((o) => o.value === productType)?.label || "Single Family Home";
    const selectedFinish = FINISH_LEVEL_OPTIONS.find((o) => o.value === finishLevel)?.label || "Standard";

    return (
      <section className="bg-card border border-border hover:border-primary/40 rounded-2xl shadow-sm overflow-hidden transition">
        <header className="px-4 py-3 border-b border-border/60 bg-muted/20 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="size-2 rounded-full bg-emerald-500" />
            <h3 className="font-display font-bold text-xs uppercase tracking-wider text-foreground truncate">
              Build Program &amp; ARV
            </h3>
          </div>
          <span className="text-[10px] font-display font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 shrink-0">
            Verified
          </span>
        </header>

        <div className="p-4 space-y-3.5 text-xs">
          {/* Prominent ARV Metric Display */}
          <div className="rounded-xl bg-primary/5 border border-primary/20 p-3 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                Estimated ARV
              </span>
              <span className="text-xl font-display font-extrabold text-foreground">
                {arvFigure > 0 ? money(arvFigure) : "—"}
              </span>
            </div>
            {toNum(livingSf) && arvFigure > 0 && (
              <span className="text-[11px] font-mono text-muted-foreground">
                ${Math.round(arvFigure / Number(livingSf)).toLocaleString()}/SF
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="bg-muted/30 p-2 rounded-lg border border-border/50">
              <span className="text-muted-foreground block text-[10px] uppercase font-mono">Product</span>
              <span className="font-semibold text-foreground truncate block">{selectedProd}</span>
            </div>
            <div className="bg-muted/30 p-2 rounded-lg border border-border/50">
              <span className="text-muted-foreground block text-[10px] uppercase font-mono">Living Area</span>
              <span className="font-semibold text-foreground">{livingSf ? `${Number(livingSf).toLocaleString("en-US")} SF` : "—"}</span>
            </div>
            <div className="bg-muted/30 p-2 rounded-lg border border-border/50">
              <span className="text-muted-foreground block text-[10px] uppercase font-mono">Bed / Bath</span>
              <span className="font-semibold text-foreground">{bedrooms} bd · {bathrooms} ba</span>
            </div>
            <div className="bg-muted/30 p-2 rounded-lg border border-border/50">
              <span className="text-muted-foreground block text-[10px] uppercase font-mono">Finish Spec</span>
              <span className="font-semibold text-foreground truncate block">{selectedFinish}</span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <Button
              variant="outline"
              size="sm"
              className="text-xs h-7.5 gap-1.5 flex-1"
              onClick={() => setIsEditing(true)}
            >
              <Pencil className="size-3" /> Calculator / Edit
            </Button>
            {onOpenChat ? (
              <Button
                size="sm"
                className="text-xs h-7.5 gap-1.5 flex-1"
                onClick={onOpenChat}
              >
                <Sparkles className="size-3" /> Re-run with Foreman
              </Button>
            ) : (
              <Button
                size="sm"
                className="text-xs h-7.5 gap-1.5 flex-1"
                onClick={handleSave}
                disabled={submitting}
              >
                <Sparkles className="size-3" /> {submitting ? "Analyzing…" : "Re-run ARV"}
              </Button>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="bg-card border border-primary/30 rounded-2xl shadow-sm overflow-hidden">
      <header className="px-5 py-3 border-b border-border/60 bg-primary/5 flex items-center justify-between gap-2">
        <div>
          <h3 className="font-display font-bold text-sm text-foreground">
            {isVerified ? "Edit Build Program & ARV Parameters" : "Enter build details for an accurate ARV"}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {isVerified ? "Update your planned specs and recalculate ARV." : "Tell us what you plan to build to ground your ARV."}
          </p>
        </div>
        {isVerified && (
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => { setIsEditing(false); onClose?.(); }}>
            Cancel
          </Button>
        )}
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
            <Input id="sp-living-sf" type="number" inputMode="numeric" value={livingSf} onChange={(e) => setLivingSf(e.target.value)} placeholder="e.g. 2400" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sp-gross-sf">Gross Construction SF</Label>
            <Input id="sp-gross-sf" type="number" inputMode="numeric" value={grossSf} onChange={(e) => setGrossSf(e.target.value)} placeholder="Optional" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sp-beds">Bedrooms</Label>
            <Input id="sp-beds" type="number" inputMode="numeric" value={bedrooms} onChange={(e) => setBedrooms(e.target.value)} placeholder="3" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sp-baths">Bathrooms</Label>
            <Input id="sp-baths" type="number" inputMode="decimal" step="0.5" value={bathrooms} onChange={(e) => setBathrooms(e.target.value)} placeholder="2.5" />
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

        <div className="pt-3 border-t border-border/60 space-y-2">
          <Button
            type="button"
            size="sm"
            className="w-full text-xs h-8 gap-1.5 font-display font-semibold"
            onClick={handleSave}
            disabled={!canSave || submitting}
          >
            {submitting ? (
              <>
                <Loader2 className="size-3.5 animate-spin" /> Analyzing & Filing Report…
              </>
            ) : isVerified ? (
              <>
                <Sparkles className="size-3.5" /> Update & Re-run ARV
              </>
            ) : (
              <>
                <Sparkles className="size-3.5" /> Save & Run ARV
              </>
            )}
          </Button>

          <div className="flex items-center justify-between gap-2">
            {onOpenChat ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onOpenChat}
                className="text-xs h-7.5 px-2.5 gap-1.5 text-muted-foreground hover:text-foreground"
              >
                <Sparkles className="size-3 text-primary" /> Value via Chat
              </Button>
            ) : <div />}

            {!isVerified && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-xs h-7.5 px-2.5 text-muted-foreground hover:text-foreground"
                onClick={() => { setDismissed(true); onClose?.(); }}
                disabled={submitting}
              >
                Skip for now
              </Button>
            )}
            {isVerified && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-xs h-7.5 px-2.5 text-muted-foreground hover:text-foreground"
                onClick={() => { setIsEditing(false); onClose?.(); }}
                disabled={submitting}
              >
                Cancel
              </Button>
            )}
          </div>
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
  if (typeof v === "number") return v.toLocaleString("en-US");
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

  if (status === "queued" || status === "running") {
    const handleRestart = async () => {
      setIsRerunning(true);
      toast.info("Feasibility restarted in background", {
        description: "Feel free to browse other pages. We will notify you when the report is ready.",
      });
      await rerunFeasibility(dealId);
      setIsRerunning(false);
      onRerun();
    };

    return (
      <Alert className="border-sky-500/40 bg-sky-500/10 text-sky-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <Loader2 className="size-4 animate-spin text-sky-400 mt-0.5 shrink-0" />
          <div>
            <AlertTitle className="text-sky-200 flex items-center gap-2">
              <span>{status === "queued" ? "Feasibility queued" : "Feasibility running in background"}</span>
              <span className="text-[11px] font-normal px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-200 border border-sky-500/30">
                Safe to navigate away
              </span>
            </AlertTitle>
            <AlertDescription className="text-sky-100/80 text-xs mt-1">
              {status === "queued"
                ? "Feasibility analysis is queued and will start shortly…"
                : "Builtraa is researching municipal zoning codes, setbacks, and calculating the buildable envelope in the background. You can safely navigate away — your report will finish and be saved automatically."}
            </AlertDescription>
          </div>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={handleRestart}
          disabled={isRerunning}
          className="shrink-0 text-xs border-sky-500/30 text-sky-200 hover:bg-sky-500/20 hover:text-white"
        >
          {isRerunning && <Loader2 className="size-3.5 animate-spin mr-1.5" />}
          Restart Analysis
        </Button>
      </Alert>
    );
  }

  if (status === "error") {
    const handleRerun = async () => {
      setIsRerunning(true);
      toast.info("Feasibility started in background", {
        description: "Feel free to browse other pages. We will notify you when the report is ready.",
      });
      await rerunFeasibility(dealId);
      setIsRerunning(false);
      onRerun();
    };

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
      <Button size="sm" variant="outline" disabled className="gap-2">
        <Loader2 className="size-4 animate-spin" />
        Running in background...
      </Button>
    );
  }

  if (status === "complete") {
    return null;
  }

  if (feasibilityData && status !== "error" && status !== undefined) {
    return null;
  }

  const run = async () => {
    setIsRunning(true);
    toast.info("Feasibility started in background", {
      description: "Feel free to navigate anywhere in Builtraa. We will notify you as soon as the report is ready.",
      duration: 5000,
    });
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
  const result = await runFeasibilityStream(dealId);
  if (result.type === "error") {
    toast.error("Feasibility failed", { description: result.error });
  } else if (result.type === "complete") {
    try {
      const { data: updatedDeal } = await supabase
        .from("deals")
        .select("id, address, city, state, lot_size_sf, zoning_code, max_buildable_sf, feasibility_data")
        .eq("id", dealId)
        .maybeSingle();

      if (updatedDeal) {
        const { fileName } = await deliverFeasibilityReport({
          dealId,
          address: updatedDeal.address,
          city: updatedDeal.city,
          state: updatedDeal.state,
          lotSizeSf: updatedDeal.lot_size_sf,
          zoningCode: updatedDeal.zoning_code,
          maxBuildableSf: updatedDeal.max_buildable_sf,
          feasibilityData: (updatedDeal.feasibility_data as Record<string, unknown>) || {},
        });
        toast.success(`Feasibility report delivered to "${FOREMAN_FOLDER_NAME}" as ${fileName}`);
      }
    } catch (deliverErr) {
      console.warn("Could not generate/deliver feasibility PDF report:", deliverErr);
    }
  }
}

function DealDailyLogsTab({ dealId, dealAddress }: { dealId: string; dealAddress: string }) {
  const [open, setOpen] = useState(false);
  const { data: logs = [], isLoading } = useDailyLogs({ dealId, limit: 20 });

  return (
    <div className="space-y-4 mt-5">
      <div className="bg-card border border-border rounded-2xl p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display font-bold text-lg flex items-center gap-2">
              <ClipboardList className="size-5 text-primary" /> Daily Logs
            </h2>
            <p className="text-xs text-muted-foreground">
              Daily site logs, design decisions, permitting updates, and progress notes for this deal.
            </p>
          </div>
          <Button size="sm" onClick={() => setOpen(true)} className="gap-1.5">
            <Plus className="size-4" /> New Daily Log
          </Button>
        </div>

        <DailyLogFeed
          logs={logs}
          isLoading={isLoading}
          emptyTitle="No daily logs for this deal yet"
          emptyBody="Click 'New Daily Log' to capture field work, photo logs, permitting updates, or design notes with Foreman."
        />

        <DailyLogChat
          open={open}
          onOpenChange={setOpen}
          presetJob={{ kind: "deal", id: dealId, label: dealAddress }}
        />
      </div>
    </div>
  );
}

