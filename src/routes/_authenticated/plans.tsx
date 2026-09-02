import { createFileRoute, notFound } from "@tanstack/react-router";
import { AppShell, TopBar } from "@/components/app-shell";
import { PlanCard } from "@/components/plans/plan-card";
import { PLANS } from "@/lib/plans";
import { PLANS_ENABLED } from "@/lib/feature-flags";

export const Route = createFileRoute("/_authenticated/plans")({
  head: () => ({ meta: [{ title: "BuildOS — Plans" }] }),
  beforeLoad: () => {
    if (!PLANS_ENABLED) throw notFound();
  },
  component: PlansPage,
});

function PlansPage() {
  return (
    <AppShell>
      <TopBar title="Plans & Pricing" />
      <div className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
        <div className="max-w-2xl">
          <div className="text-[10px] font-mono uppercase tracking-wider text-primary">
            Pricing
          </div>
          <h1 className="mt-2 font-display font-extrabold text-3xl sm:text-4xl tracking-tight">
            Pick the plan that matches your pipeline
          </h1>
          <p className="text-sm sm:text-base text-muted-foreground mt-3 leading-relaxed">
            From a single home build to a full development shop — BuildOS scales with
            you. Same Foreman AI, same marketplace, more headroom as you grow.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
          {PLANS.map((p) => (
            <PlanCard key={p.id} plan={p} />
          ))}
        </div>

        <p className="mt-6 text-xs text-muted-foreground">
          Individual services can always be ordered without a subscription.
        </p>

        <div className="mt-12 border-t border-border pt-8 grid grid-cols-1 sm:grid-cols-3 gap-6 text-sm">
          <FooterFact label="Cancel anytime" body="No long-term contracts on monthly plans." />
          <FooterFact label="Team-ready" body="Add seats on Pro and Enterprise as your crew grows." />
          <FooterFact label="Enterprise" body="Custom AI tools and a dedicated build-out partner." />
        </div>
      </div>
    </AppShell>
  );
}

function FooterFact({ label, body }: { label: string; body: string }) {
  return (
    <div>
      <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
        {label}
      </div>
      <div className="mt-1.5 text-foreground/90">{body}</div>
    </div>
  );
}
