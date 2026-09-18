import { useState } from "react";
import {
  Home,
  BedDouble,
  DollarSign,
  TrendingUp,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  ShieldCheck,
  BookOpen,
  Video,
  Sparkles,
  MapPin,
  Ruler,
  Wallet,
} from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

function money(n: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(n);
}

type SubjectField<T> = { value: T | null; source?: string } | null | undefined;
type SubjectProgram = {
  finished_living_sf?: SubjectField<number>;
  bedrooms?: SubjectField<number>;
  bathrooms?: SubjectField<number>;
} | null | undefined;

export function WhatYouCanBuildSummary({
  deal,
  estCost,
}: {
  deal: {
    max_buildable_sf: number | null;
    arv_estimate: number | null;
    subject_program?: unknown;
    feasibility_data?: unknown;
  };
  estCost: number;
}) {
  const [open, setOpen] = useState(false);
  const sp = (deal.subject_program ?? {}) as SubjectProgram;
  const fd = (deal.feasibility_data ?? {}) as Record<string, unknown>;
  const envelope = (fd?.max_buildable_envelope ?? {}) as Record<string, unknown>;

  const livingSf =
    Number(sp?.finished_living_sf?.value) ||
    Number(deal.max_buildable_sf) ||
    Number(envelope.max_buildable_sf) ||
    0;
  const beds = Number(sp?.bedrooms?.value) || 0;
  const baths = Number(sp?.bathrooms?.value) || 0;
  const arv = Number(deal.arv_estimate) || 0;

  const bedsBaths =
    beds || baths ? `${beds || "—"} bd / ${baths || "—"} ba` : "We'll size this with you";

  return (
    <div className="mt-5 rounded-2xl border border-amber-200/60 dark:border-amber-800/40 bg-gradient-to-br from-amber-50/60 via-card to-card dark:from-amber-950/10 overflow-hidden">
      <div className="px-5 pt-5 pb-3 flex items-center gap-2">
        <Sparkles className="size-4 text-amber-600 dark:text-amber-400" />
        <h4 className="font-display font-bold text-sm text-foreground">
          Here's what your lot can support
        </h4>
      </div>
      <div className="px-5 pb-5 grid grid-cols-2 lg:grid-cols-4 gap-3">
        <SummaryCard
          icon={<Home className="size-4" />}
          label="Home size"
          value={livingSf > 0 ? `${livingSf.toLocaleString()} sf` : "TBD"}
          hint="finished living area"
        />
        <SummaryCard
          icon={<BedDouble className="size-4" />}
          label="Beds / baths possible"
          value={bedsBaths}
          hint="based on your program"
        />
        <SummaryCard
          icon={<DollarSign className="size-4" />}
          label="Estimated cost"
          value={estCost > 0 ? money(estCost) : "TBD"}
          hint="all-in to build"
        />
        <SummaryCard
          icon={<TrendingUp className="size-4" />}
          label="Estimated home value when done"
          value={arv > 0 ? money(arv) : "TBD"}
          hint="comparable finished homes"
          accent
        />
      </div>

      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="w-full px-5 py-3 border-t border-amber-200/50 dark:border-amber-800/30 flex items-center justify-between text-left hover:bg-amber-50/40 dark:hover:bg-amber-950/10 transition"
          >
            <span className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground">
              {open ? "Hide" : "See"} the details
            </span>
            {open ? (
              <ChevronUp className="size-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="size-4 text-muted-foreground" />
            )}
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="px-5 py-4 border-t border-amber-200/40 dark:border-amber-800/30 bg-background/40">
            <table className="w-full text-xs">
              <tbody className="divide-y divide-border/60">
                <DetailLine
                  label="Max buildable envelope"
                  value={
                    Number(envelope.max_buildable_sf || deal.max_buildable_sf || 0).toLocaleString() +
                    " sf"
                  }
                />
                <DetailLine
                  label="Finished living area"
                  value={livingSf > 0 ? livingSf.toLocaleString() + " sf" : "—"}
                />
                <DetailLine label="Bedrooms" value={beds ? String(beds) : "—"} />
                <DetailLine label="Bathrooms" value={baths ? String(baths) : "—"} />
                <DetailLine
                  label="Estimated all-in cost to build"
                  value={estCost > 0 ? money(estCost) : "—"}
                />
                <DetailLine
                  label="Estimated home value when done"
                  value={arv > 0 ? money(arv) : "—"}
                />
              </tbody>
            </table>
            <p className="mt-3 text-[11px] text-muted-foreground italic">
              Numbers are early estimates — they get sharper as we learn more about your lot and finishes.
            </p>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

export function YourCostEstimateSummary({
  totalCost,
  hardCost,
  softCost,
  contingency,
  acquisition,
}: {
  totalCost: number;
  hardCost: number;
  softCost: number;
  contingency: number;
  acquisition: number;
}) {
  const [open, setOpen] = useState(false);
  const low = Math.round(totalCost * 0.92);
  const high = Math.round(totalCost * 1.08);

  // 16-category breakdown of HARD cost using typical residential allocations.
  const HARD_CATEGORIES: { name: string; pct: number }[] = [
    { name: "Site work & grading", pct: 0.05 },
    { name: "Foundation", pct: 0.08 },
    { name: "Framing & structure", pct: 0.13 },
    { name: "Roofing", pct: 0.05 },
    { name: "Exterior siding & masonry", pct: 0.07 },
    { name: "Windows & doors", pct: 0.06 },
    { name: "Insulation & drywall", pct: 0.06 },
    { name: "Interior trim & millwork", pct: 0.05 },
    { name: "Cabinets & countertops", pct: 0.07 },
    { name: "Flooring", pct: 0.06 },
    { name: "Paint & finishes", pct: 0.04 },
    { name: "Plumbing", pct: 0.07 },
    { name: "Electrical", pct: 0.06 },
    { name: "HVAC", pct: 0.06 },
    { name: "Appliances & fixtures", pct: 0.04 },
    { name: "Landscaping & exterior", pct: 0.05 },
  ];

  return (
    <div className="mt-5 rounded-2xl border border-amber-200/60 dark:border-amber-800/40 bg-gradient-to-br from-amber-50/60 via-card to-card dark:from-amber-950/10 overflow-hidden">
      <div className="px-5 pt-5 pb-3 flex items-center gap-2">
        <DollarSign className="size-4 text-amber-600 dark:text-amber-400" />
        <h4 className="font-display font-bold text-sm text-foreground">Your cost estimate</h4>
      </div>

      <div className="px-5 pb-5">
        <div className="rounded-xl bg-background/60 border border-border/60 px-4 py-4">
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            Estimated cost range
          </div>
          <div className="mt-1 flex items-baseline gap-2 flex-wrap">
            <span className="font-display font-bold text-2xl lg:text-3xl text-foreground">
              {money(low)}
            </span>
            <span className="text-muted-foreground">–</span>
            <span className="font-display font-bold text-2xl lg:text-3xl text-foreground">
              {money(high)}
            </span>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Midpoint <span className="font-mono">{money(totalCost)}</span>. Most projects land within this range — we'll tighten it as drawings and bids come in.
          </p>
        </div>

        <div className="mt-4">
          <div className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
            What's included
          </div>
          <ul className="space-y-1.5 text-sm text-foreground/85">
            <IncludedItem>Site prep, foundation, framing & roof</IncludedItem>
            <IncludedItem>All trades: plumbing, electrical, HVAC</IncludedItem>
            <IncludedItem>Interior finishes, cabinets, flooring & paint</IncludedItem>
            <IncludedItem>Design, engineering & permit fees</IncludedItem>
            <IncludedItem>A 5% contingency cushion for surprises</IncludedItem>
          </ul>
        </div>
      </div>

      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="w-full px-5 py-3 border-t border-amber-200/50 dark:border-amber-800/30 flex items-center justify-between text-left hover:bg-amber-50/40 dark:hover:bg-amber-950/10 transition"
          >
            <span className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground">
              {open ? "Hide" : "See"} full breakdown
            </span>
            {open ? (
              <ChevronUp className="size-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="size-4 text-muted-foreground" />
            )}
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="px-5 py-4 border-t border-amber-200/40 dark:border-amber-800/30 bg-background/40 space-y-4">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
                Totals
              </div>
              <table className="w-full text-xs">
                <tbody className="divide-y divide-border/60">
                  {acquisition > 0 && (
                    <DetailLine label="Land / acquisition" value={money(acquisition)} />
                  )}
                  <DetailLine label="Hard construction" value={money(hardCost)} />
                  <DetailLine
                    label="Soft costs (design, permits, fees)"
                    value={money(softCost)}
                  />
                  <DetailLine label="Contingency (5%)" value={money(contingency)} />
                  <tr>
                    <td className="py-2 font-display font-bold text-foreground">Total</td>
                    <td className="py-2 text-right font-mono font-bold">{money(totalCost)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div>
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2">
                Hard construction — 16 categories
              </div>
              <table className="w-full text-xs">
                <tbody className="divide-y divide-border/60">
                  {HARD_CATEGORIES.map((c) => (
                    <DetailLine
                      key={c.name}
                      label={c.name}
                      value={money(Math.round(hardCost * c.pct))}
                      sub={`${Math.round(c.pct * 100)}%`}
                    />
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-[11px] text-muted-foreground italic">
                Category allocations use typical residential percentages. Real numbers come from competitive builder bids.
              </p>
            </div>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

export function ReassuranceCards() {
  const items = [
    {
      icon: <ShieldCheck className="size-4" />,
      title: "Flat, transparent fees",
      body: "One clear fee. No markups on materials, no hidden change-order games.",
    },
    {
      icon: <BookOpen className="size-4" />,
      title: "Open-book financials",
      body: "Every invoice, every payment, every dollar — yours to see, any time.",
    },
    {
      icon: <Video className="size-4" />,
      title: "24/7 site cameras",
      body: "Live cameras on site so you can check in on your build whenever you want.",
    },
  ];
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      {items.map((it) => (
        <div
          key={it.title}
          className="rounded-2xl border border-border bg-card px-4 py-4 shadow-sm flex gap-3 items-start"
        >
          <div className="size-8 rounded-lg bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
            {it.icon}
          </div>
          <div className="min-w-0">
            <div className="font-display font-bold text-sm text-foreground">{it.title}</div>
            <p className="mt-1 text-xs text-muted-foreground leading-relaxed">{it.body}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

function SummaryCard({
  icon,
  label,
  value,
  hint,
  accent,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
  accent?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border px-4 py-3 ${
        accent
          ? "bg-amber-100/60 dark:bg-amber-500/10 border-amber-300/70 dark:border-amber-700/50"
          : "bg-background/70 border-border/70"
      }`}
    >
      <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
        <span className="text-amber-700 dark:text-amber-400">{icon}</span>
        {label}
      </div>
      <div className="mt-1 font-display font-bold text-lg text-foreground leading-tight">
        {value}
      </div>
      {hint && <div className="mt-0.5 text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

function IncludedItem({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
      <span>{children}</span>
    </li>
  );
}

function DetailLine({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <tr>
      <td className="py-2 text-muted-foreground">
        {label}
        {sub && <span className="ml-2 text-[10px] font-mono text-muted-foreground/70">{sub}</span>}
      </td>
      <td className="py-2 text-right font-mono text-foreground">{value}</td>
    </tr>
  );
}

/* -------------------- PLAIN-LANGUAGE SUMMARY CARDS -------------------- */

type FeasibilityBlob = {
  zoning_code?: string;
  zoning_description?: string;
  permitted_property_types?: unknown;
  max_buildable_envelope?: { max_buildable_sf?: number | null } | null;
  county_property_data?: {
    lot_size_sf?: number | null;
    lot_width_ft?: number | null;
    lot_depth_ft?: number | null;
    existing_structure?: {
      sqft?: number | null;
      year_built?: number | null;
      beds?: number | null;
      baths?: number | null;
    } | null;
  } | null;
} | null | undefined;

function friendlyZoning(code: string | null | undefined): string {
  if (!code) return "your neighborhood";
  const c = code.toUpperCase();
  if (c.startsWith("R-1") || c === "R1" || c.startsWith("RSF") || c.startsWith("SFR") || c === "SF") return "a single-family neighborhood";
  if (c.startsWith("R-2") || c === "R2") return "a two-family / duplex zone";
  if (c.startsWith("R-3") || c === "R3") return "a small multifamily zone";
  if (c.startsWith("R-4") || c === "R4") return "a multifamily zone";
  if (c.startsWith("MU") || c.includes("MIX")) return "a mixed-use zone";
  if (c.startsWith("C")) return "a commercial-friendly zone";
  return `a ${code} zone`;
}

function joinList(items: string[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

export function PlainLanguageFeasibilityCard({
  deal,
}: {
  deal: {
    max_buildable_sf: number | null;
    subject_program?: unknown;
    feasibility_data?: unknown;
  };
}) {
  const fd = (deal.feasibility_data ?? {}) as FeasibilityBlob;
  const sp = (deal.subject_program ?? {}) as SubjectProgram;
  const zoningCode = typeof fd?.zoning_code === "string" ? fd!.zoning_code : null;
  const permittedRaw = Array.isArray(fd?.permitted_property_types)
    ? (fd!.permitted_property_types as unknown[])
    : [];
  const permitted = permittedRaw
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter((s) => s.length > 0)
    .slice(0, 4);

  const envelope = fd?.max_buildable_envelope ?? null;
  const county = fd?.county_property_data ?? null;

  const buildableSf =
    Number(envelope?.max_buildable_sf) ||
    Number(deal.max_buildable_sf) ||
    0;
  const lotSf = Number(county?.lot_size_sf) || 0;
  const beds = Number(sp?.bedrooms?.value) || 0;
  const baths = Number(sp?.bathrooms?.value) || 0;
  const livingSf =
    Number(sp?.finished_living_sf?.value) || 0;

  const hasAny = Boolean(zoningCode || buildableSf || lotSf || beds || baths || permitted.length);

  const zoningSentence = zoningCode
    ? `Your lot sits in ${friendlyZoning(zoningCode)} (zoning ${zoningCode}).`
    : `We're still confirming the zoning for your address.`;
  const permittedSentence =
    permitted.length > 0
      ? `You're allowed to build ${joinList(permitted.map((p) => p.toLowerCase()))} here.`
      : null;
  const sizeSentence = buildableSf
    ? `You could fit a home up to about ${buildableSf.toLocaleString()} sq ft.`
    : lotSf
    ? `Your lot is about ${lotSf.toLocaleString()} sq ft to work with.`
    : null;
  const programSentence =
    livingSf || beds || baths
      ? `We're planning around ${
          livingSf ? `a ~${livingSf.toLocaleString()} sq ft home` : "a home"
        }${beds || baths ? ` with ${beds || "—"} beds and ${baths || "—"} baths` : ""}.`
      : null;

  return (
    <div className="rounded-2xl border border-amber-200/60 dark:border-amber-800/40 bg-gradient-to-br from-amber-50/60 via-card to-card dark:from-amber-950/10 overflow-hidden shadow-sm">
      <div className="px-5 pt-5 pb-2 flex items-center gap-2">
        <span className="size-8 rounded-lg bg-white/70 dark:bg-white/10 text-amber-700 dark:text-amber-400 flex items-center justify-center ring-1 ring-amber-200/60 dark:ring-amber-800/40">
          <Ruler className="size-4" />
        </span>
        <div>
          <div className="text-[10px] font-mono uppercase tracking-widest text-amber-700/80 dark:text-amber-400/80">
            In plain English
          </div>
          <h4 className="font-display font-bold text-base text-foreground leading-tight">
            What you can build
          </h4>
        </div>
      </div>
      <div className="px-5 pb-5 pt-2 space-y-3">
        {hasAny ? (
          <>
            <p className="text-sm text-foreground/85 leading-relaxed">{zoningSentence}</p>
            {permittedSentence && (
              <p className="text-sm text-foreground/85 leading-relaxed">{permittedSentence}</p>
            )}
            {sizeSentence && (
              <p className="text-sm text-foreground/85 leading-relaxed">{sizeSentence}</p>
            )}
            {programSentence && (
              <p className="text-sm text-foreground/85 leading-relaxed">{programSentence}</p>
            )}
            <div className="pt-2 grid grid-cols-3 gap-2">
              <MiniStat
                icon={<MapPin className="size-3.5" />}
                label="Lot"
                value={lotSf ? `${(lotSf / 1000).toFixed(1)}k sf` : "—"}
              />
              <MiniStat
                icon={<Home className="size-3.5" />}
                label="Home"
                value={buildableSf ? `${(buildableSf / 1000).toFixed(1)}k sf` : "—"}
              />
              <MiniStat
                icon={<BedDouble className="size-3.5" />}
                label="Beds/baths"
                value={beds || baths ? `${beds || "—"}/${baths || "—"}` : "—"}
              />
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground leading-relaxed">
            We haven't finished the feasibility check yet. Once it's done, you'll see a plain-English
            summary of what your lot can support right here.
          </p>
        )}
      </div>
    </div>
  );
}

export function PlainLanguageCostCard({
  totalCost,
  hardCost,
  softCost,
  contingency,
  acquisition,
  arv,
}: {
  totalCost: number;
  hardCost: number;
  softCost: number;
  contingency: number;
  acquisition: number;
  arv: number;
}) {
  const low = Math.round(totalCost * 0.92);
  const high = Math.round(totalCost * 1.08);
  const hasCost = totalCost > 0;

  return (
    <div className="rounded-2xl border border-amber-200/60 dark:border-amber-800/40 bg-gradient-to-br from-amber-50/60 via-card to-card dark:from-amber-950/10 overflow-hidden shadow-sm">
      <div className="px-5 pt-5 pb-2 flex items-center gap-2">
        <span className="size-8 rounded-lg bg-white/70 dark:bg-white/10 text-amber-700 dark:text-amber-400 flex items-center justify-center ring-1 ring-amber-200/60 dark:ring-amber-800/40">
          <Wallet className="size-4" />
        </span>
        <div>
          <div className="text-[10px] font-mono uppercase tracking-widest text-amber-700/80 dark:text-amber-400/80">
            In plain English
          </div>
          <h4 className="font-display font-bold text-base text-foreground leading-tight">
            What it'll cost
          </h4>
        </div>
      </div>

      <div className="px-5 pb-5 pt-2 space-y-3">
        {hasCost ? (
          <>
            <div className="rounded-xl bg-background/60 border border-border/60 px-4 py-3">
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                Expect it to land between
              </div>
              <div className="mt-1 flex items-baseline gap-2 flex-wrap">
                <span className="font-display font-bold text-xl sm:text-2xl text-foreground">
                  {money(low)}
                </span>
                <span className="text-muted-foreground">–</span>
                <span className="font-display font-bold text-xl sm:text-2xl text-foreground">
                  {money(high)}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">
                all-in, midpoint <span className="font-mono">{money(totalCost)}</span>
              </div>
            </div>

            <p className="text-sm text-foreground/85 leading-relaxed">
              {acquisition > 0 ? (
                <>
                  About <span className="font-mono font-semibold">{money(acquisition)}</span> for the
                  land and <span className="font-mono font-semibold">{money(hardCost)}</span> to
                  actually build the home.
                </>
              ) : (
                <>
                  Roughly <span className="font-mono font-semibold">{money(hardCost)}</span> to
                  actually build the home.
                </>
              )}
            </p>
            <p className="text-sm text-foreground/85 leading-relaxed">
              Another <span className="font-mono font-semibold">{money(softCost)}</span> covers
              design, engineering, and permit fees, with{" "}
              <span className="font-mono font-semibold">{money(contingency)}</span> set aside as a
              cushion for surprises.
            </p>
            {arv > 0 && (
              <p className="text-sm text-foreground/85 leading-relaxed">
                When it's done, homes like this in your area typically sell for around{" "}
                <span className="font-mono font-semibold">{money(arv)}</span>.
              </p>
            )}
            <p className="text-[11px] text-muted-foreground italic">
              These are early estimates — they get sharper as drawings and builder bids come in.
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground leading-relaxed">
            We'll show a plain-English cost picture here as soon as your feasibility numbers come in.
          </p>
        )}
      </div>
    </div>
  );
}

function MiniStat({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-lg bg-background/60 border border-border/60 px-2.5 py-2">
      <div className="flex items-center gap-1 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
        <span className="text-amber-700 dark:text-amber-400">{icon}</span>
        {label}
      </div>
      <div className="mt-0.5 font-display font-bold text-sm text-foreground">{value}</div>
    </div>
  );
}

