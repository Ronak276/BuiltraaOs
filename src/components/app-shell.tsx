import { motion, type Variants } from "framer-motion";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";

// Animation variants for groups and items
const groupVariant: Variants = {
  hidden: { opacity: 0, y: -10 },
  visible: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.05, type: "spring", stiffness: 100 },
  }),
};

const itemVariant: Variants = {
  hidden: { opacity: 0, x: -10 },
  visible: (i: number) => ({
    opacity: 1,
    x: 0,
    transition: { delay: i * 0.03, type: "tween", ease: "easeOut" },
  }),
  hover: { scale: 1.03, backgroundColor: "rgba(var(--primary),0.08)" },
};
import { LayoutDashboard, CalendarDays, Calculator, MessageSquare, Settings, LogOut, Plus, Target, Store, Home, Menu, X, Truck, ClipboardList, Tag, Receipt, Building2, Contact } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { loadCompanyBranding, getCachedCompanyBranding } from "@/lib/company-branding";
import { useEffect, useState, useRef, type ReactNode } from "react";
import { toast } from "sonner";
import { BrandLogo } from "@/components/brand-logo";
import { DemoBanner } from "@/components/demo-banner";
import { useIsHomeowner } from "@/hooks/use-user-type";
import { LAUNCH_FLAGS } from "@/lib/feature-flags";
import { useSessionTracker } from "@/hooks/use-session-tracker";
import { useAccountAccess } from "@/hooks/use-account-access";
import { AccountHold, PastDueBanner } from "@/components/account-hold";

type NavItem = {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
};

type NavGroup = {
  title: string;
  items: NavItem[];
};

function useNavGroups(): NavGroup[] {
  const isHomeowner = useIsHomeowner();

  const groups: NavGroup[] = [
    {
      title: "Overview",
      items: [
        { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
        isHomeowner
          ? { to: "/deals", label: "My Property", icon: Home }
          : { to: "/deals", label: "Portfolio", icon: Target },
        { to: "/projects", label: "Projects", icon: Building2 },
      ],
    },
    {
      title: "Operations",
      items: [
        { to: "/schedules", label: "Build Schedule", icon: CalendarDays },
        ...(isHomeowner ? [] : [{ to: "/daily-logs", label: "Daily Logs", icon: ClipboardList }]),
      ],
    },
    {
      title: "Financials",
      items: [
        { to: "/finance", label: "Finance", icon: Receipt },
        { to: "/estimates", label: "Estimates & Budgets", icon: Calculator },
        { to: "/cost-codes", label: "Cost Codes", icon: Tag },
      ],
    },
    {
      title: "Network",
      items: [
        ...(isHomeowner ? [] : [{ to: "/vendors", label: "Vendors", icon: Truck }]),
        { to: "/contacts", label: "Contacts", icon: Contact },
        isHomeowner
          ? { to: "/marketplace", label: "Services", icon: Store }
          : { to: "/marketplace", label: "Marketplace", icon: Store },
      ],
    },
    {
      title: "General",
      items: [
        isHomeowner
          ? { to: "/chat", label: "Your Building Guide", icon: MessageSquare }
          : { to: "/chat", label: "Foreman", icon: MessageSquare },
        { to: "/settings", label: "Settings", icon: Settings },
      ],
    },
  ];

  return groups.filter((g) => g.items.length > 0);
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const qc = useQueryClient();
  const navGroups = useNavGroups();
  const [mobileOpen, setMobileOpen] = useState(false);
  const access = useAccountAccess();

  // Records sign-in sessions for the Team Activity report in Settings.
  useSessionTracker();

  // Close mobile drawer on route change
  useEffect(() => { setMobileOpen(false); }, [pathname]);

  // Global listener for background feasibility completions across any deal
  const completedJobsRef = useRef<Set<string>>(new Set());
  const mountTimeRef = useRef<number>(Date.now());
  useEffect(() => {
    const channel = supabase
      .channel("global-feasibility-monitor")
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "deals" },
        (payload) => {
          const deal = payload.new as {
            id?: string;
            address?: string | null;
            feasibility_data?: {
              job?: {
                status?: string;
                completed_at?: string;
                error?: string;
              };
            } | null;
          };
          if (!deal?.id) return;

          // If the previous deal state was already complete, this is a stage change or field edit — not a new feasibility run
          const oldDeal = payload.old as {
            feasibility_data?: {
              job?: {
                status?: string;
              };
            } | null;
          } | undefined;
          if (oldDeal?.feasibility_data?.job?.status === "complete") {
            return;
          }

          const job = deal.feasibility_data?.job;
          if (job?.status === "complete") {
            const completedAtMs = job.completed_at ? new Date(job.completed_at).getTime() : 0;
            // Only toast if the completion actually occurred after mount or within the last 30 seconds
            if (completedAtMs && completedAtMs < mountTimeRef.current - 30000) {
              return;
            }

            const completionKey = `${deal.id}:${job.completed_at || "done"}`;
            if (!completedJobsRef.current.has(completionKey)) {
              completedJobsRef.current.add(completionKey);
              toast.success("Feasibility Analysis Complete", {
                description: `Zoning & feasibility report for "${deal.address || "Deal"}" has finished in the background.`,
                action: {
                  label: "View Report",
                  onClick: () => {
                    void navigate({ to: "/deals/$dealId", params: { dealId: deal.id! } });
                  },
                },
                duration: 8000,
              });
              void qc.invalidateQueries({ queryKey: ["deal", deal.id] });
              void qc.invalidateQueries({ queryKey: ["deals"] });
            }
          }
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [navigate, qc]);

  const signOut = async () => {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };

  const NavList = (
    <>
      <nav className="flex-1 px-3 py-2 space-y-4 overflow-y-auto">
        {navGroups.map((group, idx) => (
          <motion.div
            key={group.title}
            variants={groupVariant}
            custom={idx}
            initial="hidden"
            animate="visible"
            className={`space-y-1 ${idx > 0 ? "pt-2" : ""}`}
          >
            <div className="flex items-center gap-2 px-2.5 py-1">
              <span className="text-[11px] font-bold tracking-wider uppercase text-foreground/80 bg-accent/70 px-2 py-0.5 rounded border border-border/80">
                {group.title}
              </span>
              <div className="flex-1 h-px bg-border/60" />
            </div>
            <div className="space-y-0.5 pt-0.5">
              {group.items.map((item, itemIdx) => {
                const active = pathname.startsWith(item.to);
                const Icon = item.icon;
                return (
                  <motion.div
                    key={item.to}
                    variants={itemVariant}
                    custom={itemIdx}
                    initial="hidden"
                    animate="visible"
                    whileHover="hover"
                  >
                    <Link
                      to={item.to}
                      className={`flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors min-h-[38px] ${
                        active
                          ? "bg-primary/10 text-primary font-semibold shadow-xs"
                          : "text-muted-foreground hover:text-foreground hover:bg-accent/60"
                      }`}
                    >
                      <Icon className="size-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  </motion.div>
                );
              })}
            </div>
          </motion.div>
        ))}
      </nav>
      <div className="p-3 border-t border-border shrink-0">
        <button
          onClick={signOut}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm text-muted-foreground hover:text-foreground hover:bg-accent/60 min-h-[40px] transition-colors"
        >
          <LogOut className="size-4 shrink-0" />
          Sign out
        </button>
      </div>
    </>
  );

  const { data: branding } = useQuery({
    queryKey: ["company-branding"],
    queryFn: loadCompanyBranding,
    initialData: () => getCachedCompanyBranding() ?? undefined,
    staleTime: 300_000,
  });

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <DemoBanner />

      {/* Mobile top bar with hamburger */}
      <div className="lg:hidden sticky top-0 z-30 h-14 border-b border-border bg-background/90 backdrop-blur-md flex items-center gap-2 px-3">
        <button
          onClick={() => setMobileOpen(true)}
          aria-label="Open navigation"
          className="size-11 grid place-items-center rounded-md text-muted-foreground hover:text-foreground hover:bg-accent/60"
        >
          <Menu className="size-5" />
        </button>
        <Link to="/dashboard" className="inline-block">
          <BrandLogo height={26} />
        </Link>
      </div>

      <div className="flex flex-1 min-h-0">
        {/* Desktop sidebar */}
        <aside className="hidden lg:flex w-64 border-r border-border flex-col shrink-0 bg-sidebar">
          <div className="p-4 pb-2 min-w-0">
            <Link to="/dashboard" className="inline-block transition-opacity hover:opacity-90">
              <BrandLogo height={32} />
            </Link>

            {/* Company Profile Integration Badge */}
            <Link
              to="/settings"
              title="Company Settings"
              className="mt-3 flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-card border border-border/80 hover:border-primary/50 transition-all shadow-xs group"
            >
              <div className="size-8 rounded-lg bg-primary/10 border border-primary/20 grid place-items-center overflow-hidden shrink-0">
                {branding?.logoDataUrl ? (
                  <img src={branding.logoDataUrl} alt={branding.name} className="size-full object-contain p-0.5" />
                ) : (
                  <Building2 className="size-4 text-primary" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                {branding?.name ? (
                  <p className="text-xs font-bold font-display truncate text-foreground group-hover:text-primary transition">
                    {branding.name}
                  </p>
                ) : (
                  <div className="h-3.5 w-24 bg-muted/60 animate-pulse rounded my-0.5" />
                )}
                <p className="text-[9px] font-mono text-muted-foreground uppercase tracking-wider truncate">
                  Workspace Settings →
                </p>
              </div>
            </Link>
          </div>
          {NavList}
        </aside>

        {/* Mobile drawer */}
        {mobileOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex">
            <div
              className="absolute inset-0 bg-foreground/40 backdrop-blur-sm"
              onClick={() => setMobileOpen(false)}
              aria-hidden
            />
            <aside className="relative w-72 max-w-[85vw] bg-sidebar border-r border-border flex flex-col shadow-2xl animate-in slide-in-from-left duration-200">
              <div className="p-4 border-b border-border/40 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <Link to="/dashboard" onClick={() => setMobileOpen(false)} className="inline-block">
                    <BrandLogo height={28} />
                  </Link>
                  <button
                    onClick={() => setMobileOpen(false)}
                    aria-label="Close navigation"
                    className="size-10 grid place-items-center rounded-md text-muted-foreground hover:text-foreground hover:bg-accent/60"
                  >
                    <X className="size-5" />
                  </button>
                </div>
                <Link
                  to="/settings"
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-card border border-border/80"
                >
                  <div className="size-7 rounded-lg bg-primary/10 border border-primary/20 grid place-items-center overflow-hidden shrink-0">
                    {branding?.logoDataUrl ? (
                      <img src={branding.logoDataUrl} alt={branding.name} className="size-full object-contain p-0.5" />
                    ) : (
                      <Building2 className="size-3.5 text-primary" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    {branding?.name ? (
                      <p className="text-xs font-bold font-display truncate text-foreground">
                        {branding.name}
                      </p>
                    ) : (
                      <div className="h-3.5 w-24 bg-muted/60 animate-pulse rounded my-0.5" />
                    )}
                    <p className="text-[9px] font-mono text-muted-foreground uppercase tracking-wider">
                      Settings
                    </p>
                  </div>
                </Link>
              </div>
              {NavList}
            </aside>
          </div>
        )}

        <main className="flex-1 flex flex-col min-w-0 blueprint-grid">{children}</main>
      </div>
    </div>
  );
}

export function TopBar({ title, action }: { title: ReactNode; action?: ReactNode }) {
  return (
    <header className="h-14 sm:h-16 border-b border-border flex items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 bg-background/95 backdrop-blur-md sticky top-0 z-20 shadow-2xs">
      <div className="flex items-center gap-3 min-w-0 flex-1 overflow-hidden">
        <h1 className="font-display font-bold text-base sm:text-lg truncate block text-foreground leading-snug">
          {title}
        </h1>
      </div>
      <div className="flex items-center gap-2 shrink-0">{action}</div>
    </header>
  );
}

export function PrimaryButton({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className="brand-gradient text-white font-display font-bold text-sm px-4 py-2.5 rounded-md hover:opacity-95 transition flex items-center gap-2 shadow-sm shadow-primary/20 min-h-[44px]"
    >
      <Plus className="size-4" />
      {children}
    </button>
  );
}
