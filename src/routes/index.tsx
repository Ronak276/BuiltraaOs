import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { DemoBanner, DemoBadge } from "@/components/demo-banner";
import { AuthDialog } from "@/components/auth-dialog";
import {
  Bot,
  Building2,
  ClipboardCheck,
  Coins,
  FileSearch,
  GitBranch,
  Hammer,
  LayoutDashboard,
  LineChart,
  Map,
  Sparkles,
  Store,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "BuildOS — The Operating System for Real Estate Development" },
      {
        name: "description",
        content:
          "From the first address to the final inspection. BuildOS runs feasibility, underwriting, entitlement, estimating, bidding, permits, draws, and construction — with an AI agent at every step.",
      },
      { property: "og:title", content: "BuildOS — The Operating System for Real Estate Development" },
      {
        property: "og:description",
        content:
          "From the first address to the final inspection. BuildOS runs feasibility, underwriting, entitlement, estimating, bidding, permits, draws, and construction — with an AI agent at every step.",
      },
    ],
  }),
  component: Landing,
});

type Feature = { title: string; body: string; icon: LucideIcon };

const developFeatures: Feature[] = [
  {
    title: "AI Deal Desk",
    body: "Hand the AI an address. It returns zoning, setbacks, the buildable envelope, ARV, and risk flags — prefilled into a deal card that's report-ready.",
    icon: Sparkles,
  },
  {
    title: "Entitlement strategy",
    body: "Toggle paths — standard rebuild, +10% bonus, ADU, SB 9, lot split — and watch units, buildable SF, and returns update live before you commit a dollar.",
    icon: GitBranch,
  },
  {
    title: "Underwriting & calculators",
    body: "Development underwriting and the lot analyzer model your costs, soft costs, and projected ROI on real cost data.",
    icon: LineChart,
  },
  {
    title: "Deal pipeline",
    body: "A developer's CRM: every deal moves through feasibility, strategy, underwriting, and a clean Go / Pass / Hold decision.",
    icon: FileSearch,
  },
];

const buildFeatures: Feature[] = [
  {
    title: "Project management",
    body: "Budgets, schedules, phases, photo reporting, and a document vault — one source of truth per project.",
    icon: LayoutDashboard,
  },
  {
    title: "AI estimating",
    body: "Turn plans and scope into categorized estimates with live totals in a fraction of the usual time.",
    icon: Hammer,
  },
  {
    title: "Bid coordination",
    body: "Run structured multi-bid procurement per line item, organized and tracked — not buried in your inbox.",
    icon: ClipboardCheck,
  },
  {
    title: "Permits & pre-construction",
    body: "Track the permit path and pre-con checklist from submittal to issuance, so nothing stalls the start.",
    icon: Map,
  },
  {
    title: "Construction finance",
    body: "Generate the draw schedule so you never front cash, with a WIP calculator and margin checker protecting your margin.",
    icon: Wallet,
  },
];

const capabilityStrip = [
  "Feasibility",
  "Underwriting",
  "Deal pipeline",
  "AI estimating",
  "Bid coordination",
  "Permitting",
  "Draw schedules",
  "Project management",
  "Investor reporting",
];

function Landing() {
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const openAuth = (mode: "signin" | "signup") => {
    setAuthMode(mode);
    setAuthOpen(true);
  };
  return (
    <div className="min-h-screen blueprint-grid">
      <DemoBanner />
      <header className="flex items-center justify-between px-8 py-6 max-w-7xl mx-auto">
        <div className="flex items-center gap-2">
          <BrandLogo height={40} />
          <DemoBadge />
        </div>
        <button
          onClick={() => openAuth("signin")}
          className="text-sm font-medium text-foreground hover:text-primary transition"
        >
          Sign in
        </button>
      </header>

      {/* HERO */}
      <section className="max-w-5xl mx-auto px-8 pt-20 pb-24 text-center">
        <span className="inline-block text-[10px] font-mono uppercase tracking-[0.18em] text-primary bg-primary/10 px-3 py-1.5 rounded-full mb-8">
          The Operating System for Real Estate Development
        </span>
        <h1 className="text-5xl md:text-7xl font-display font-extrabold tracking-tight text-balance leading-[1.05]">
          From the first address to the final inspection.
          <br />
          <span className="relative inline-block mt-2">
            <span className="brand-gradient-text">Run the entire build on one platform.</span>
            <span className="absolute -bottom-2 left-0 w-full h-1 rounded-full bg-[var(--accent-amber)]/30" />
          </span>
        </h1>
        <p className="mt-8 text-lg text-muted-foreground max-w-3xl mx-auto text-pretty">
          BuildOS takes you from deal to done — feasibility, underwriting, entitlement strategy,
          estimating, bidding, permits, draw schedules, and full construction management — with an
          AI agent that runs the analysis, fills the dashboard, and moves the work forward at
          every step.
        </p>
        <div className="mt-10 flex justify-center gap-3">
          <button
            onClick={() => openAuth("signup")}
            className="brand-gradient text-white font-display font-bold text-sm px-6 py-3 rounded-md shadow-lg shadow-primary/20 hover:opacity-95 transition"
          >
            Get started
          </button>
          <button
            onClick={() => openAuth("signin")}
            className="border border-border bg-card text-foreground font-display font-semibold text-sm px-6 py-3 rounded-md hover:border-primary/40 transition"
          >
            Sign in
          </button>
        </div>
      <AuthDialog open={authOpen} onOpenChange={setAuthOpen} initialMode={authMode} />


        <div className="mt-12 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-[11px] font-mono uppercase tracking-[0.14em] text-muted-foreground">
          {capabilityStrip.map((item, i) => (
            <span key={item} className="flex items-center gap-3">
              {i > 0 && <span className="text-border">·</span>}
              <span>{item}</span>
            </span>
          ))}
        </div>
      </section>

      {/* FEATURE SECTION */}
      <section className="max-w-6xl mx-auto px-8 py-20">
        <div className="text-center max-w-3xl mx-auto mb-16">
          <h2 className="text-3xl md:text-5xl font-display font-extrabold tracking-tight text-balance">
            Two halves of every project. One system.
          </h2>
          <p className="mt-6 text-base md:text-lg text-muted-foreground text-pretty">
            Most teams stitch together a spreadsheet for feasibility, one app for construction, and
            a dozen email threads for everything else. BuildOS runs the whole lifecycle in a single
            workspace — and an AI agent works it with you end to end.
          </p>
        </div>

        {/* DEVELOP */}
        <GroupLabel>Develop — turn a lead into a fundable deal</GroupLabel>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-20">
          {developFeatures.map((f) => (
            <FeatureCard key={f.title} {...f} />
          ))}
        </div>

        {/* BUILD */}
        <GroupLabel>Build — carry the deal straight into construction</GroupLabel>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 mb-20">
          {buildFeatures.map((f) => (
            <FeatureCard key={f.title} {...f} />
          ))}
        </div>

        {/* ACROSS EVERYTHING */}
        <GroupLabel>Across everything</GroupLabel>
        <div className="space-y-4">
          <PlatformBand
            icon={Bot}
            title="Foreman, your AI agent"
            body="One agent works the whole platform with you — add deals by just talking to it, run feasibility, pull reports, automate the repetitive steps, and ask anything about codes, costs, schedule, or strategy."
          />
          <PlatformBand
            icon={Store}
            title="The marketplace"
            badge="Coming soon"
            body="Access vetted third-party development and construction tools without leaving BuildOS — one platform, one bill."
          />
        </div>
      </section>

      <footer className="border-t border-border py-8 text-center text-xs text-muted-foreground">
        © {new Date().getFullYear()} BuildOS™ · Modern Development
      </footer>
    </div>
  );
}

function GroupLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-4 mb-6">
      <span className="text-[11px] font-mono font-semibold uppercase tracking-[0.18em] text-primary">
        {children}
      </span>
      <span className="flex-1 h-px bg-border" />
    </div>
  );
}

function FeatureCard({ title, body, icon: Icon }: Feature) {
  return (
    <div className="bg-card border border-border p-6 rounded-xl hover:border-primary/40 hover:shadow-elegant transition">
      <div className="size-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center mb-4">
        <Icon className="size-5" />
      </div>
      <h3 className="font-display font-bold text-base mb-2 leading-tight">{title}</h3>
      <p className="text-sm text-muted-foreground leading-relaxed">{body}</p>
    </div>
  );
}

function PlatformBand({
  icon: Icon,
  title,
  body,
  badge,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  badge?: string;
}) {
  return (
    <div className="relative overflow-hidden rounded-2xl brand-gradient text-white p-8 md:p-10 shadow-elegant">
      <div
        className="absolute inset-0 opacity-[0.08] pointer-events-none"
        style={{
          backgroundImage:
            "radial-gradient(circle at 20% 20%, white 1px, transparent 1px), radial-gradient(circle at 70% 60%, white 1px, transparent 1px)",
          backgroundSize: "32px 32px",
        }}
      />
      <div className="relative flex flex-col md:flex-row md:items-center gap-6">
        <div className="size-14 rounded-xl bg-white/10 backdrop-blur flex items-center justify-center shrink-0 ring-1 ring-white/20">
          <Icon className="size-7" />
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-3 mb-2 flex-wrap">
            <h3 className="font-display font-bold text-2xl tracking-tight">{title}</h3>
            {badge && (
              <span className="text-[10px] font-mono uppercase tracking-[0.14em] bg-[var(--accent-amber)] text-[var(--primary-deep)] px-2 py-0.5 rounded-full font-semibold">
                {badge}
              </span>
            )}
          </div>
          <p className="text-white/85 text-base md:text-lg max-w-3xl leading-relaxed">{body}</p>
        </div>
      </div>
    </div>
  );
}
