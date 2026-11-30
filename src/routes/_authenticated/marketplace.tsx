import { toast } from "sonner";
import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { TopBar } from "@/components/app-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Star, MapPin, BedDouble, Bath, Ruler, Sparkles, Compass, Mountain, Leaf, SlidersHorizontal, X, FolderOpen, CheckCircle2, Building2 } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { openForeman } from "@/components/floating-chat";
import { OrdersList } from "@/components/orders-list";
import { useIsHomeowner } from "@/hooks/use-user-type";
import { RequestDesignDialog } from "@/components/request-design-dialog";
import { OwnersRepTierDialog, type OwnersRepTier } from "@/components/owners-rep-tiers";
import { OwnersRepAgreementDialog } from "@/components/owners-rep-agreement-dialog";
import { money as ownersRepMoney } from "@/lib/owners-rep-agreement";
import { OwnersRepFolderDialog } from "@/components/owners-rep-folder-dialog";
import { getOwnersRepDocuments } from "@/lib/owners-rep-storage";



export const Route = createFileRoute("/_authenticated/marketplace")({
  head: () => ({ meta: [{ title: "Builtraa — Marketplace" }] }),
  component: MarketplaceRoute,
});


type Service = {
  id: string;
  name: string;
  category: string;
  type: "buildos" | "vendor";
  base_price: number;
  price_unit: "flat" | "per_sf";
  description: string | null;
  fulfillment: string;
  pre_dev_stage: number;
  is_conditional: boolean;
  includes_permit_ai: boolean;
};

type PlanModel = {
  id: string;
  name: string;
  beds: number;
  baths: number;
  sqft: number;
  flat_price: number;
  description: string | null;
  image_url: string | null;
};

type Vendor = {
  id: string;
  name: string;
  category: "survey" | "geotech" | "environmental" | "general";
  service_area: string | null;
  city: string | null;
  state: string | null;
  rating: number | null;
  blurb: string | null;
  is_active: boolean;
};

const money = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

function isOwnersRep(name: string) {
  const n = name.toLowerCase();
  return n.includes("owner") && n.includes("rep");
}
function servicePriceLabel(s: Service) {
  if (isOwnersRep(s.name)) return `From ${money(10000)}`;
  if (s.price_unit === "per_sf") return `From $${Number(s.base_price).toFixed(2)}/SF`;
  return money(s.base_price);
}


const VENDOR_GROUPS: { key: Vendor["category"]; label: string }[] = [
  { key: "general", label: "Trade Partners & General Contractors" },
  { key: "survey", label: "Survey" },
  { key: "geotech", label: "Geotechnical" },
  { key: "environmental", label: "Environmental" },
];

const VENDOR_CATEGORY_META: Record<
  Vendor["category"],
  { label: string; Icon: typeof Compass; badgeClass: string; logoClass: string }
> = {
  general: {
    label: "Trade Partner",
    Icon: Building2,
    badgeClass: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20",
    logoClass: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 ring-indigo-500/20",
  },
  survey: {
    label: "Survey",
    Icon: Compass,
    badgeClass: "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20",
    logoClass: "bg-sky-500/10 text-sky-700 dark:text-sky-300 ring-sky-500/20",
  },
  geotech: {
    label: "Geotechnical",
    Icon: Mountain,
    badgeClass: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20",
    logoClass: "bg-amber-500/10 text-amber-700 dark:text-amber-300 ring-amber-500/20",
  },
  environmental: {
    label: "Environmental",
    Icon: Leaf,
    badgeClass: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20",
    logoClass: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 ring-emerald-500/20",
  },
};

function vendorMonogram(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

// Presentation-only copy overrides for Builtraa first-party services.
// Matched by lowercased service name substring. Does not change data or pricing.
const BUILDOS_SERVICE_COPY: { match: string; blurb: string; turnaround: string }[] = [
  {
    match: "full feasibility",
    blurb:
      "Zoning & entitlement path, buildable envelope, ARV & comps, preliminary cost framing, and a risk assessment with a HOLD/GO recommendation.",
    turnaround: "Delivered within 48 hours, pending municipal cooperation.",
  },
  {
    match: "architectural",
    blurb:
      "Full construction plan set tailored to your project jurisdiction: architectural, structural, all MEPs, energy calculations, site plan, and drainage plan — sealed and permit-ready for local building departments.",
    turnaround: "Priced at $4.00/SF of conditioned area. Tailored for your project location.",
  },
  {
    match: "design service",
    blurb:
      "Project management of the design phase — coordinating your architect and engineers, driving the design set to completion, and keeping every consultant on schedule.",
    turnaround: "$2,500 flat. Kickoff within 5 business days.",
  },

  {
    match: "permit runner",
    blurb:
      "Hands-on submittal and follow-through with the AHJ — corrections, resubmittals, and status tracked to issuance.",
    turnaround: "Submittal prepared within 5 business days; issuance timing set by the jurisdiction.",
  },
  {
    match: "bid-out",
    blurb:
      "Structured multi-GC bid package sent to qualified builders, with normalized bids returned side-by-side for apples-to-apples review.",
    turnaround: "Bids returned within 2–3 weeks.",
  },
  {
    match: "owner's rep",
    blurb:
      "A Builtraa owner's representative runs the build on your behalf. Three tiers — Oversight (1.5%), Owner's Rep (2.0%), Full Delivery (3.0%) — priced off your project cost, with a $10,000 per-project minimum.",
    turnaround: "Pick a tier to see your quote. Engagement begins within 7 business days of order.",
  },

];

function getBuildosCopy(name: string) {
  const key = name.toLowerCase();
  return BUILDOS_SERVICE_COPY.find((c) => key.includes(c.match));
}


function DisabledButton({ label, tip }: { label: string; tip: string }) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span tabIndex={0} className="inline-block">
            <Button size="sm" variant="outline" disabled className="pointer-events-none">
              {label}
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent>{tip}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function MarketplaceRoute() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return pathname.replace(/\/$/, "") === "/marketplace" ? <MarketplacePage /> : <Outlet />;
}

function MarketplacePage() {
  const [addingVendor, setAddingVendor] = useState<string | null>(null);
  const qc = useQueryClient();
  async function addToDirectory(vendorId: string) {
    setAddingVendor(vendorId);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Sign in to add this vendor.");
      const response = await fetch("/api/vendor-save", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ action: "marketplace_add_to_directory", id: vendorId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Vendor could not be added.");
      await qc.invalidateQueries({ queryKey: ["company-vendors"] });
      toast.success("Vendor is available in your directory and bid requests.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Vendor could not be added.");
    } finally { setAddingVendor(null); }
  }

  const isHomeowner = useIsHomeowner();
  const [designOpen, setDesignOpen] = useState(false);
  const [ownersRepFolderOpen, setOwnersRepFolderOpen] = useState(false);
  const [ownersRepService, setOwnersRepService] = useState<Service | null>(null);
  const [ownersRepPending, setOwnersRepPending] = useState<{
    service: Service;
    tier: OwnersRepTier;
    constructionCost: number;
    summaryLine: string;
  } | null>(null);

  const { data: ownersRepModuleData } = useQuery({
    queryKey: ["owners-rep-module-documents"],
    queryFn: () => getOwnersRepDocuments(null),
  });
  const ownersRepCount = ownersRepModuleData?.documents?.length ?? 0;

  const { data: services = [], isLoading: servicesLoading } = useQuery({
    queryKey: ["marketplace", "services"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("services")
        .select("*")
        .order("pre_dev_stage", { ascending: true });
      if (error) throw error;
      return data as Service[];
    },
  });

  const { data: planModels = [], isLoading: plansLoading } = useQuery({
    queryKey: ["marketplace", "plan_models"],
    queryFn: async () => {
      const { data, error } = await supabase.from("plan_models").select("*").order("sqft");
      if (error) throw error;
      return data as PlanModel[];
    },
  });

  const { data: vendors = [], isLoading: vendorsLoading } = useQuery({
    queryKey: ["marketplace", "vendors"],
    queryFn: async () => {
      // Fetch active vendors and ensure private/test vendors are strictly excluded
      let query = supabase
        .from("vendors")
        .select("*")
        .eq("is_active", true)
        .order("rating", { ascending: false });

      const { data, error } = await query;
      if (error) throw error;

      // Also read app_settings overrides for marketplace_listed and is_vetted_partner if stored in compliance/settings
      const { data: settingsData } = await supabase
        .from("app_settings")
        .select("key, value")
        .like("key", "vendor_compliance:%");

      const complianceMap: Record<string, any> = {};
      if (settingsData && Array.isArray(settingsData)) {
        for (const row of settingsData) {
          const vId = row.key.replace("vendor_compliance:", "");
          try {
            complianceMap[vId] = JSON.parse(row.value);
          } catch {}
        }
      }

      // Strictly filter: is_active === true && marketplace_listed === true && is_vetted_partner === true
      // Exclude any test, demo, or sample vendors
      const filtered = (data || []).filter((v: any) => {
        const comp = complianceMap[v.id] || {};
        const isListed = comp.marketplace_listed ?? v.marketplace_listed ?? false;
        const isVetted = comp.is_vetted_partner ?? v.is_vetted_partner ?? false;
        const name = (v.name || comp.name || "").toLowerCase().trim();

        // Must be actively listed and vetted
        if (!isListed || !isVetted) return false;

        // Exclude test / sample / demo vendors
        if (
          name.includes("test") ||
          name.includes("demo") ||
          name.includes("sample") ||
          name.startsWith("test ") ||
          name.endsWith(" test")
        ) {
          return false;
        }

        return true;
      });

      return filtered as Vendor[];
    },
  });

  const buildosServices = services.filter((s) => {
    if (s.type !== "buildos") return false;
    const n = s.name.trim().toLowerCase();
    if (n === "new service" || n === "new service for 0" || n === "new service for $0") return false;
    if (s.base_price === 0 && n.includes("new service")) return false;
    return true;
  });

  // Vendor browse & filter controls (UI-only; filters the loaded vendor set)
  const [categoryFilter, setCategoryFilter] = useState<"all" | Vendor["category"]>("all");
  const [areaFilter, setAreaFilter] = useState<string>("all");

  const vendorAreaOf = (v: Vendor): string =>
    (v.service_area && v.service_area.trim()) ||
    [v.city, v.state].filter(Boolean).join(", ") ||
    "";

  const areaOptions = useMemo(() => {
    const set = new Set<string>();
    for (const v of vendors) {
      const a = vendorAreaOf(v);
      if (a) set.add(a);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [vendors]);

  const filteredVendors = useMemo(() => {
    return vendors.filter((v) => {
      if (categoryFilter !== "all" && v.category !== categoryFilter) return false;
      if (areaFilter !== "all" && vendorAreaOf(v) !== areaFilter) return false;
      return true;
    });
  }, [vendors, categoryFilter, areaFilter]);

  const filtersActive = categoryFilter !== "all" || areaFilter !== "all";
  const clearFilters = () => {
    setCategoryFilter("all");
    setAreaFilter("all");
  };

  return (
    <>
      <TopBar title={isHomeowner ? "Services" : "Marketplace"} />
      <div className="w-full p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto min-w-0">
        <Tabs defaultValue="catalog" className="space-y-8">
          <TabsList>
            <TabsTrigger value="catalog">Catalog</TabsTrigger>
            <TabsTrigger value="orders">Orders</TabsTrigger>
          </TabsList>

          <TabsContent value="catalog" className="space-y-12">
            {/* Builtraa Services */}
            <section className="space-y-4">
              <div>
                <h2 className="font-display text-2xl font-bold">Builtraa Services</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  Fulfilled by the Builtraa team — billed flat, delivered in-platform.
                </p>
              </div>
              <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                {servicesLoading && buildosServices.length === 0
                  ? Array.from({ length: 3 }).map((_, i) => <ServiceCardSkeleton key={i} />)
                  : buildosServices.map((s) => (
                  <Card key={s.id} className="flex flex-col">
                    <CardHeader>
                      <div className="flex items-start justify-between gap-3">
                        <CardTitle className="text-base font-display">{s.name}</CardTitle>
                        {s.includes_permit_ai && (
                          <Badge variant="secondary" className="shrink-0">
                            Permit AI
                          </Badge>
                        )}
                      </div>
                      <div className="text-2xl font-display font-bold text-primary mt-2">
                        {servicePriceLabel(s)}
                      </div>
                    </CardHeader>
                    <CardContent className="flex-1 flex flex-col justify-between gap-4">
                      {(() => {
                        const copy = getBuildosCopy(s.name);
                        return (
                          <div className="space-y-2">
                            <p className="text-sm text-muted-foreground leading-relaxed">
                              {copy?.blurb ?? s.description ?? "Delivered by the Builtraa team."}
                            </p>
                            {copy?.turnaround && (
                              <p className="text-xs font-medium text-foreground/80">
                                {copy.turnaround}
                              </p>
                            )}
                          </div>
                        );
                      })()}

                      {s.name.toLowerCase().includes("architectural") ? (
                        <Button
                          size="sm"
                          onClick={() => setDesignOpen(true)}
                          className="gap-1.5"
                        >
                          <Sparkles className="size-3.5" />
                          Request a Plan Set
                        </Button>
                      ) : isOwnersRep(s.name) ? (
                        <div className="flex flex-col gap-2 w-full">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Button size="sm" onClick={() => setOwnersRepService(s)}>
                              View Tiers &amp; Quote
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setOwnersRepFolderOpen(true)}
                              className="gap-1.5 border-primary/30 text-primary hover:bg-primary/5 text-xs"
                            >
                              <FolderOpen className="size-3.5" />
                              Contracts Folder {ownersRepCount > 0 ? `(${ownersRepCount})` : ""}
                            </Button>
                          </div>
                          {ownersRepCount > 0 && (
                            <p className="text-[11px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1 font-medium">
                              <CheckCircle2 className="size-3" />
                              {ownersRepCount} stored {ownersRepCount === 1 ? "contract" : "contracts"} in this module folder
                            </p>
                          )}
                        </div>
                      ) : (

                        <Button
                          size="sm"
                          onClick={() => openForeman({ orderContext: { service_id: s.id, service_name: s.name } })}
                        >
                          Order
                        </Button>
                      )}

                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>

            {/* Design Models */}
            {(plansLoading || planModels.length > 0) && (
              <section className="space-y-4">
                <div>
                  <h2 className="font-display text-2xl font-bold">Design Models</h2>
                  <p className="text-sm text-muted-foreground mt-1">
                    Pre-stamped plan sets — fast path to permit-ready drawings.
                  </p>
                </div>
                <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                  {plansLoading && planModels.length === 0
                    ? Array.from({ length: 3 }).map((_, i) => <PlanModelCardSkeleton key={i} />)
                    : planModels.map((m) => (
                    <Card key={m.id} className="flex flex-col overflow-hidden">
                      {m.image_url && (
                        <div className="aspect-[4/3] bg-muted">
                          <img src={m.image_url} alt={m.name} className="w-full h-full object-cover" />
                        </div>
                      )}
                      <CardHeader>
                        <CardTitle className="text-base font-display">{m.name}</CardTitle>
                        <div className="flex items-center gap-4 text-sm text-muted-foreground mt-1">
                          <span className="flex items-center gap-1">
                            <BedDouble className="size-4" />
                            {m.beds}
                          </span>
                          <span className="flex items-center gap-1">
                            <Bath className="size-4" />
                            {m.baths}
                          </span>
                          <span className="flex items-center gap-1">
                            <Ruler className="size-4" />
                            {m.sqft.toLocaleString()} SF
                          </span>
                        </div>
                        <div className="text-2xl font-display font-bold text-primary mt-2">
                          {money(m.flat_price)}
                        </div>
                      </CardHeader>
                      <CardContent className="flex-1 flex flex-col justify-between gap-4">
                        {m.description && (
                          <p className="text-sm text-muted-foreground leading-relaxed">{m.description}</p>
                        )}
                        <DisabledButton label="Use this model" tip="Select from a deal" />
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </section>
            )}

            {/* Vendor Marketplace */}
            <section className="space-y-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h2 className="font-display text-2xl font-bold">{isHomeowner ? "Trusted Pros" : "Vendor Marketplace"}</h2>
                  <p className="text-sm text-muted-foreground mt-1">
                    Vetted third parties for survey, geotech, and environmental work.{" "}
                    <Link to="/marketplace/onboard" className="font-medium text-primary hover:underline">
                      List your business →
                    </Link>
                  </p>
                </div>
                {!vendorsLoading && vendors.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="hidden sm:flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-widest text-muted-foreground">
                      <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                      Filter
                    </span>
                    <Select
                      value={categoryFilter}
                      onValueChange={(v) => setCategoryFilter(v as typeof categoryFilter)}
                    >
                      <SelectTrigger className="h-9 w-[160px] text-sm" aria-label="Filter by category">
                        <SelectValue placeholder="All categories" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All categories</SelectItem>
                        {VENDOR_GROUPS.map((g) => (
                          <SelectItem key={g.key} value={g.key}>
                            {g.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={areaFilter} onValueChange={setAreaFilter}>
                      <SelectTrigger className="h-9 w-[200px] text-sm" aria-label="Filter by service area">
                        <SelectValue placeholder="All service areas" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All service areas</SelectItem>
                        {areaOptions.map((a) => (
                          <SelectItem key={a} value={a}>
                            {a}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {filtersActive && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={clearFilters}
                        className="h-9 gap-1 text-xs text-muted-foreground hover:text-foreground"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                        Clear
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {!vendorsLoading && filtersActive && (
                <div className="text-xs text-muted-foreground">
                  Showing <span className="font-mono font-semibold text-foreground">{filteredVendors.length}</span> of {vendors.length} vendors
                </div>
              )}

              {vendorsLoading && vendors.length === 0 ? (
                <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                  {Array.from({ length: 6 }).map((_, i) => <VendorCardSkeleton key={i} />)}
                </div>
              ) : filteredVendors.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border bg-muted/20 px-6 py-10 text-center">
                  <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
                    <SlidersHorizontal className="size-4" />
                  </div>
                  <div className="font-display font-semibold text-sm text-foreground">No vendors match those filters</div>
                  <p className="mt-1 text-xs text-muted-foreground">Try a different category or service area.</p>
                  {filtersActive && (
                    <Button variant="outline" size="sm" onClick={clearFilters} className="mt-4 gap-1">
                      <X className="size-3.5" aria-hidden="true" />
                      Clear filters
                    </Button>
                  )}
                </div>
              ) : (
              <>{VENDOR_GROUPS.map((group) => {
                const items = filteredVendors.filter((v) => v.category === group.key);
                if (!items.length) return null;
                const meta = VENDOR_CATEGORY_META[group.key];
                const GroupIcon = meta.Icon;
                return (
                  <div key={group.key} className="space-y-3">
                    <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      <GroupIcon className="size-3.5" aria-hidden="true" />
                      {group.label}
                    </h3>
                    <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                      {items.map((v) => {
                        const cat = VENDOR_CATEGORY_META[v.category];
                        const CatIcon = cat.Icon;
                        return (
                          <Card
                            key={v.id}
                            className="flex flex-col overflow-hidden transition-shadow hover:shadow-md"
                          >
                            <CardHeader className="pb-3">
                              <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3">
                                {/* Logo (monogram) */}
                                <div
                                  className={
                                    "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl font-display text-sm font-bold ring-1 " +
                                    cat.logoClass
                                  }
                                  aria-hidden="true"
                                >
                                  {vendorMonogram(v.name) || <CatIcon className="size-5" />}
                                </div>

                                {/* Name + category */}
                                <div className="min-w-0 space-y-1">
                                  <CardTitle className="truncate text-base font-display leading-tight">
                                    {v.name}
                                  </CardTitle>
                                  <Badge
                                    variant="outline"
                                    className={"gap-1 border text-[10px] font-medium uppercase tracking-wide " + cat.badgeClass}
                                  >
                                    <CatIcon className="size-3" aria-hidden="true" />
                                    {cat.label}
                                  </Badge>
                                </div>

                                {/* Rating */}
                                {v.rating != null ? (
                                  <span
                                    className="flex shrink-0 items-center gap-1 rounded-md bg-amber-500/10 px-2 py-1 text-xs font-semibold text-amber-600 dark:text-amber-400"
                                    aria-label={`Rated ${v.rating.toFixed(1)} out of 5`}
                                  >
                                    <Star className="size-3.5 fill-current" aria-hidden="true" />
                                    {v.rating.toFixed(1)}
                                  </span>
                                ) : (
                                  <span className="text-[10px] uppercase tracking-wide text-muted-foreground shrink-0">
                                    New
                                  </span>
                                )}
                              </div>
                            </CardHeader>

                            <CardContent className="flex flex-1 flex-col gap-4 pt-0">
                              {/* Service area */}
                              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                                <span className="truncate">
                                  {v.service_area ??
                                    [v.city, v.state].filter(Boolean).join(", ") ??
                                    "Service area on request"}
                                </span>
                              </div>

                              {/* Blurb */}
                              <p className="line-clamp-3 min-h-[3.75rem] text-sm leading-relaxed text-muted-foreground">
                                {v.blurb ?? (v.rating ? "Verified trade partner." : "Independent trade partner.")}
                              </p>

                              {/* CTA */}
                              <Button
                                size="sm"
                                variant="outline"
                                className="mt-auto w-full"
                                onClick={() =>
                                  openForeman({
                                    prefill: `I'd like to order a ${v.category} service from ${v.name}.`,
                                  })
                                }
                              >
                                Request quote
                              </Button>
                              <Button type="button" size="sm" variant="outline" disabled={!!addingVendor} onClick={() => void addToDirectory(v.id)}>Add to vendor directory</Button>
                            </CardContent>
                          </Card>
                        );
                      })}
                    </div>
                  </div>
                );
              })}</>
              )}
            </section>
          </TabsContent>

          <TabsContent value="orders">
            <OrdersList />
          </TabsContent>
        </Tabs>
      </div>
      <RequestDesignDialog open={designOpen} onOpenChange={setDesignOpen} allowPropertyPicker />
      <OwnersRepTierDialog
        open={!!ownersRepService}
        onOpenChange={(v) => !v && setOwnersRepService(null)}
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
        serviceId={ownersRepPending?.service.id ?? null}
        onSigned={(agreement) => {
          setOwnersRepPending(null);
          qc.invalidateQueries({ queryKey: ["owners-rep-module-documents"] });
          qc.invalidateQueries({ queryKey: ["owners-rep-signed-agreement-module"] });
          // Open the Owner's Representative folder right here in this module
          setOwnersRepFolderOpen(true);
        }}
      />

      <OwnersRepFolderDialog
        open={ownersRepFolderOpen}
        onOpenChange={setOwnersRepFolderOpen}
        onOpenSignAgreement={() => {
          const s = services.find((x) => isOwnersRep(x.name));
          if (s) setOwnersRepService(s);
        }}
      />


    </>
  );
}

/* ---------------- Skeletons ---------------- */

function ServiceCardSkeleton() {
  return (
    <Card className="flex flex-col" aria-hidden="true">
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-5 w-16 rounded-md" />
        </div>
        <Skeleton className="mt-3 h-7 w-24" />
      </CardHeader>
      <CardContent className="flex-1 flex flex-col justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-11/12" />
          <Skeleton className="h-3 w-3/4" />
        </div>
        <Skeleton className="h-8 w-24 rounded-md" />
      </CardContent>
    </Card>
  );
}

function PlanModelCardSkeleton() {
  return (
    <Card className="flex flex-col overflow-hidden" aria-hidden="true">
      <Skeleton className="aspect-[4/3] w-full rounded-none" />
      <CardHeader>
        <Skeleton className="h-4 w-40" />
        <div className="mt-2 flex items-center gap-4">
          <Skeleton className="h-3 w-10" />
          <Skeleton className="h-3 w-10" />
          <Skeleton className="h-3 w-16" />
        </div>
        <Skeleton className="mt-3 h-7 w-24" />
      </CardHeader>
      <CardContent className="flex-1 flex flex-col justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-3/4" />
        </div>
        <Skeleton className="h-8 w-32 rounded-md" />
      </CardContent>
    </Card>
  );
}

function VendorCardSkeleton() {
  return (
    <Card className="flex flex-col overflow-hidden" aria-hidden="true">
      <CardHeader className="pb-3">
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3">
          <Skeleton className="h-12 w-12 rounded-xl" />
          <div className="min-w-0 space-y-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-4 w-20 rounded-md" />
          </div>
          <Skeleton className="h-6 w-12 rounded-md" />
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4 pt-0">
        <Skeleton className="h-3 w-40" />
        <div className="space-y-2">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-11/12" />
          <Skeleton className="h-3 w-2/3" />
        </div>
        <Skeleton className="h-9 w-full rounded-md" />
      </CardContent>
    </Card>
  );
}
