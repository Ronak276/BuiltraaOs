import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { DemoBadge } from "@/components/demo-banner";
import { AuthDialog } from "@/components/auth-dialog";
import { PlanCard } from "@/components/plans/plan-card";
import { PLANS } from "@/lib/plans";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/plans")({
  head: () => ({ meta: [{ title: "Builtraa — Plans & Pricing" }] }),
  component: PublicPlansPage,
});

function PublicPlansPage() {
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signup");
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

  return (
    <div className="min-h-screen blueprint-grid flex flex-col bg-background text-foreground">
      {/* Header */}
      <header className="flex items-center justify-between px-8 py-6 max-w-7xl mx-auto w-full">
        <Link to="/" className="flex items-center gap-2">
          <BrandLogo height={38} />
          <DemoBadge />
        </Link>
        <div className="flex items-center gap-4">
          <Link
            to="/"
            className="text-xs font-mono uppercase tracking-wider text-muted-foreground hover:text-foreground transition"
          >
            ← Back to Home
          </Link>
          {isAuthenticated ? (
            <Link
              to="/dashboard"
              className="text-xs font-semibold px-4 py-2 rounded-md bg-primary text-primary-foreground hover:bg-primary/90 transition shadow-2xs"
            >
              Dashboard →
            </Link>
          ) : (
            <button
              onClick={() => openAuth("signin")}
              className="text-xs font-display font-semibold px-4 py-2 rounded-md border border-border hover:bg-accent transition"
            >
              Sign in
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-14">
        <div className="max-w-2xl">
          <div className="text-[10px] font-mono uppercase tracking-widest text-primary font-bold">
            Transparent Pricing
          </div>
          <h1 className="mt-2 font-display font-extrabold text-3xl sm:text-5xl tracking-tight text-foreground">
            Pick the plan that matches your pipeline
          </h1>
          <p className="text-sm sm:text-base text-muted-foreground mt-3 leading-relaxed">
            From a single home build to a full development shop — Builtraa scales with
            you. Same Foreman AI, same marketplace, more headroom as you grow.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
          {PLANS.map((p) => (
            <PlanCard
              key={p.id}
              plan={p}
              onSelect={() => {
                if (isAuthenticated) {
                  window.location.href = "/settings";
                } else {
                  openAuth("signup");
                }
              }}
            />
          ))}
        </div>

        <p className="mt-6 text-xs text-muted-foreground">
          Individual services can always be ordered without a subscription.
        </p>

        <div className="mt-16 border-t border-border pt-8 grid grid-cols-1 sm:grid-cols-3 gap-6 text-sm">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-primary font-bold">
              Cancel anytime
            </div>
            <div className="mt-1 text-muted-foreground">No long-term contracts on monthly plans.</div>
          </div>
          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-primary font-bold">
              Team-ready
            </div>
            <div className="mt-1 text-muted-foreground">Add seats on Pro and Enterprise as your crew grows.</div>
          </div>
          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-primary font-bold">
              Enterprise
            </div>
            <div className="mt-1 text-muted-foreground">Custom AI tools and a dedicated build-out partner.</div>
          </div>
        </div>
      </main>

      <footer className="border-t border-border py-8 text-center text-xs text-muted-foreground">
        © {new Date().getFullYear()} Builtraa™ · Modern Development
      </footer>

      <AuthDialog open={authOpen} onOpenChange={setAuthOpen} initialMode={authMode} />
    </div>
  );
}
