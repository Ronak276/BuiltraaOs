import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { DemoBanner, DemoBadge } from "@/components/demo-banner";
import { AuthDialog } from "@/components/auth-dialog";
import { supabase } from "@/integrations/supabase/client";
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
  ArrowRight,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Builtraa — The Operating System for Real Estate Development" },
      {
        name: "description",
        content:
          "From the first address to the final inspection. Builtraa runs feasibility, underwriting, entitlement, estimating, bidding, permits, draws, and construction — with an AI agent at every step.",
      },
      { property: "og:title", content: "Builtraa — The Operating System for Real Estate Development" },
      {
        property: "og:description",
        content:
          "From the first address to the final inspection. Builtraa runs feasibility, underwriting, entitlement, estimating, bidding, permits, draws, and construction — with an AI agent at every step.",
      },
    ],
  }),
  component: Landing,
});

type Feature = { title: string; body: string; icon: LucideIcon; href?: string };

const developFeatures: Feature[] = [
  {
    title: "AI Deal Desk",
    body: "Hand the AI an address. It returns zoning, setbacks, the buildable envelope, ARV, and risk flags — prefilled into a deal card that's report-ready.",
    icon: Sparkles,
    href: "/deals",
  },
  {
    title: "Entitlement strategy",
    body: "Toggle paths — standard rebuild, +10% bonus, ADU, SB 9, lot split — and watch units, buildable SF, and returns update live before you commit a dollar.",
    icon: GitBranch,
    href: "/deals",
  },
  {
    title: "Underwriting & calculators",
    body: "Development underwriting and the lot analyzer model your costs, soft costs, and projected ROI on real cost data.",
    icon: LineChart,
    href: "/deals",
  },
  {
    title: "Deal pipeline",
    body: "A developer's CRM: every deal moves through feasibility, strategy, underwriting, and a clean Go / Pass / Hold decision.",
    icon: FileSearch,
    href: "/deals",
  },
];

const buildFeatures: Feature[] = [
  {
    title: "Project management",
    body: "Budgets, schedules, phases, photo reporting, and a document vault — one source of truth per project.",
    icon: LayoutDashboard,
    href: "/projects",
  },
  {
    title: "AI estimating",
    body: "Turn plans and scope into categorized estimates with live totals in a fraction of the usual time.",
    icon: Hammer,
    href: "/estimates",
  },
  {
    title: "Bid coordination",
    body: "Run structured multi-bid procurement per line item, organized and tracked — not buried in your inbox.",
    icon: ClipboardCheck,
    href: "/vendors",
  },
  {
    title: "Permits & pre-construction",
    body: "Track the permit path and pre-con checklist from submittal to issuance, so nothing stalls the start.",
    icon: Map,
    href: "/projects",
  },
  {
    title: "Construction finance",
    body: "Generate the draw schedule so you never front cash, with a WIP calculator and margin checker protecting your margin.",
    icon: Wallet,
    href: "/finance",
  },
];

const capabilityStrip = [
  { label: "Feasibility", href: "/deals" },
  { label: "Underwriting", href: "/deals" },
  { label: "Deal pipeline", href: "/deals" },
  { label: "AI estimating", href: "/estimates" },
  { label: "Bid coordination", href: "/vendors" },
  { label: "Permitting", href: "/projects" },
  { label: "Draw schedules", href: "/projects" },
  { label: "Project management", href: "/projects" },
  { label: "Investor reporting", href: "/finance" },
];

function Landing() {
  const navigate = useNavigate();
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setIsAuthenticated(!!data.session);
    });
  }, []);

  const openAuth = (mode: "signin" | "signup") => {
    setAuthMode(mode);
    setAuthOpen(true);
  };

  const handleFeatureClick = (href?: string) => {
    if (isAuthenticated && href) {
      navigate({ to: href as any });
    } else {
      openAuth("signup");
    }
  };

  return (
    <div className="min-h-screen blueprint-grid">
      <DemoBanner />
      <header className="flex items-center justify-between px-8 py-6 max-w-7xl mx-auto">
        <div className="flex items-center gap-2">
          <BrandLogo height={40} />
          <DemoBadge />
        </div>
        <div className="flex items-center gap-6">
          <Link
            to="/plans"
            className="text-sm font-medium text-muted-foreground hover:text-foreground transition hidden sm:inline-block"
          >
            Plans &amp; Pricing
          </Link>
          {isAuthenticated ? (
            <Link
              to="/dashboard"
              className="text-sm font-semibold text-primary hover:underline transition"
            >
              Go to Dashboard →
            </Link>
          ) : (
            <button
              onClick={() => openAuth("signin")}
              className="text-sm font-medium text-foreground hover:text-primary transition"
            >
              Sign in
            </button>
          )}
        </div>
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
          Builtraa takes you from deal to done — feasibility, underwriting, entitlement strategy,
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
          <Link
            to="/plans"
            className="border border-border bg-card text-foreground font-display font-semibold text-sm px-6 py-3 rounded-md hover:border-primary/40 transition inline-flex items-center"
          >
            View Plans &amp; Pricing
          </Link>
        </div>
      <AuthDialog open={authOpen} onOpenChange={setAuthOpen} initialMode={authMode} />


        <div className="mt-12 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-[11px] font-mono uppercase tracking-[0.14em] text-muted-foreground">
          {capabilityStrip.map((item, i) => (
            <span key={item.label} className="flex items-center gap-3">
              {i > 0 && <span className="text-border">·</span>}
              <button
                onClick={() => handleFeatureClick(item.href)}
                className="hover:text-primary transition underline-offset-4 hover:underline"
              >
                {item.label}
              </button>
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
            a dozen email threads for everything else. Builtraa runs the whole lifecycle in a single
            workspace — and an AI agent works it with you end to end.
          </p>
        </div>

        {/* DEVELOP */}
        <GroupLabel>Develop — turn a lead into a fundable deal</GroupLabel>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-20">
          {developFeatures.map((f) => (
            <FeatureCard key={f.title} {...f} onClick={() => handleFeatureClick(f.href)} />
          ))}
        </div>

        {/* BUILD */}
        <GroupLabel>Build — carry the deal straight into construction</GroupLabel>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 mb-20">
          {buildFeatures.map((f) => (
            <FeatureCard key={f.title} {...f} onClick={() => handleFeatureClick(f.href)} />
          ))}
        </div>

        {/* ACROSS EVERYTHING */}
        <GroupLabel>Across everything</GroupLabel>
        <div className="space-y-4">
          <PlatformBand
            icon={Bot}
            title="Foreman, your AI agent"
            body="One agent works the whole platform with you — add deals by just talking to it, run feasibility, pull reports, automate the repetitive steps, and ask anything about codes, costs, schedule, or strategy."
            onClick={() => handleFeatureClick("/deals")}
          />
          <PlatformBand
            icon={Store}
            title="The marketplace"
            badge="Available"
            body="Access vetted third-party development and construction tools without leaving Builtraa — one platform, one bill."
            onClick={() => handleFeatureClick("/marketplace")}
          />
        </div>
      </section>

      <footer className="border-t border-border py-8 text-center text-xs text-muted-foreground space-y-2">
        <div className="flex items-center justify-center gap-6">
          <Link to="/plans" className="hover:text-foreground transition">Plans &amp; Pricing</Link>
          <button onClick={() => handleFeatureClick("/marketplace")} className="hover:text-foreground transition">Marketplace</button>
          <button onClick={() => openAuth("signin")} className="hover:text-foreground transition">Sign In</button>
        </div>
        <div>
          © {new Date().getFullYear()} Builtraa™ · Modern Development
        </div>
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

function FeatureCard({ title, body, icon: Icon, onClick }: Feature & { onClick?: () => void }) {
  return (
    <div
      onClick={onClick}
      className="bg-card border border-border p-6 rounded-xl hover:border-primary/40 hover:shadow-elegant transition cursor-pointer group flex flex-col justify-between"
    >
      <div>
        <div className="size-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center mb-4 group-hover:scale-105 transition-transform">
          <Icon className="size-5" />
        </div>
        <h3 className="font-display font-bold text-base mb-2 leading-tight group-hover:text-primary transition-colors">{title}</h3>
        <p className="text-sm text-muted-foreground leading-relaxed">{body}</p>
      </div>
      <div className="mt-4 flex items-center gap-1 text-xs font-semibold text-primary opacity-0 group-hover:opacity-100 transition-opacity">
        <span>Explore</span>
        <ArrowRight className="size-3" />
      </div>
    </div>
  );
}

function PlatformBand({
  icon: Icon,
  title,
  body,
  badge,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  badge?: string;
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className="relative overflow-hidden rounded-2xl brand-gradient text-white p-8 md:p-10 shadow-elegant cursor-pointer group"
    >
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
