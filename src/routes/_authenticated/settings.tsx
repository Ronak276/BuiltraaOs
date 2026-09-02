import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { TopBar } from "@/components/app-shell";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  User,
  CreditCard,
  Bell,
  Building2,
  Users,
  Wrench,
  Truck,
  Calculator,
  Plug,
  Bot,
  CheckCircle2,
  Sparkles,
  Lock,
} from "lucide-react";
import { CompanyProfilePane } from "@/components/settings/company-profile";
import { TeamMembersPane } from "@/components/settings/team-members";
import { ServicesCatalogPane } from "@/components/settings/services-catalog";
import { VendorsDirectoryPane } from "@/components/settings/vendors-directory";
import { EstimateDefaultsPane } from "@/components/settings/estimate-defaults";
import { PipedrivePane, StripePane, AIPane } from "@/components/settings/integrations";
import { ROLE_LABEL, isUserRole } from "@/lib/user-role";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({ meta: [{ title: "BuildOS — Settings" }] }),
  component: SettingsPage,
});


type TabId =
  | "profile" | "billing" | "notifications"
  | "company" | "team"
  | "services" | "vendors" | "estimate-defaults"
  | "pipedrive" | "stripe" | "ai";

type TabDef = { id: TabId; label: string; icon: React.ComponentType<{ className?: string }> };
type Group = { label: string; items: TabDef[] };

const GROUPS: Group[] = [
  {
    label: "Account",
    items: [
      { id: "profile", label: "My Profile", icon: User },
      { id: "billing", label: "Membership & Billing", icon: CreditCard },
      { id: "notifications", label: "Notifications", icon: Bell },
    ],
  },
  {
    label: "Company",
    items: [
      { id: "company", label: "Company Profile", icon: Building2 },
      { id: "team", label: "Team Members", icon: Users },
    ],
  },
  {
    label: "Platform",
    items: [
      { id: "services", label: "Services & Pricing", icon: Wrench },
      { id: "vendors", label: "Vendors", icon: Truck },
      { id: "estimate-defaults", label: "Estimate & Cash-Flow Defaults", icon: Calculator },
    ],
  },
  {
    label: "Integrations",
    items: [
      { id: "pipedrive", label: "Pipedrive", icon: Plug },
      { id: "stripe", label: "Stripe", icon: CreditCard },
      { id: "ai", label: "AI", icon: Bot },
    ],
  },
];

function SettingsPage() {
  const [tab, setTab] = useState<TabId>("profile");

  return (
    <>
      <TopBar title="Settings" />
      <div className="w-full max-w-[1400px] mx-auto p-4 sm:p-6 lg:p-10 min-w-0">
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6 lg:gap-8 min-w-0">
          {/* ============ LEFT SUB-NAV ============ */}
          <aside className="lg:sticky lg:top-6 self-start">
            <nav className="space-y-6">
              {GROUPS.map((g) => (
                <div key={g.label}>
                  <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground px-3 mb-2">
                    {g.label}
                  </div>
                  <ul className="space-y-0.5">
                    {g.items.map((item) => {
                      const active = tab === item.id;
                      return (
                        <li key={item.id}>
                          <button
                            onClick={() => setTab(item.id)}
                            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-left transition ${
                              active
                                ? "bg-primary text-primary-foreground font-semibold shadow-sm"
                                : "text-foreground hover:bg-muted/60"
                            }`}
                          >
                            <item.icon className="size-4 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </nav>
          </aside>

          {/* ============ MAIN PANE ============ */}
          <main className="min-w-0">
            {tab === "profile" && <MyProfile />}
            {tab === "billing" && <MembershipBilling />}
            {tab === "notifications" && <ComingSoon title="Notifications" body="Choose what email and in-app alerts you receive." icon={Bell} />}
            {tab === "company" && <CompanyProfilePane />}
            {tab === "team" && <TeamMembersPane />}
            {tab === "services" && <ServicesCatalogPane />}
            {tab === "vendors" && <VendorsDirectoryPane />}
            {tab === "estimate-defaults" && <EstimateDefaultsPane />}
            {tab === "pipedrive" && <PipedrivePane />}
            {tab === "stripe" && <StripePane />}
            {tab === "ai" && <AIPane />}
          </main>
        </div>
      </div>
    </>
  );
}

/* ============================================================
   MY PROFILE
   ============================================================ */
function MyProfile() {
  const qc = useQueryClient();
  const { data: profile } = useQuery({
    queryKey: ["profile"],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;
      const { data } = await supabase.from("profiles").select("*").eq("id", user.id).single();
      return { profile: data, email: user.email ?? "" };
    },
  });

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState("");
  const [company, setCompany] = useState("");
  const [userType, setUserType] = useState<string>("");
  const [saving, setSaving] = useState(false);

  const [pwd, setPwd] = useState("");
  const [pwd2, setPwd2] = useState("");
  const [pwdBusy, setPwdBusy] = useState(false);

  useEffect(() => {
    if (profile?.profile) {
      setFullName(profile.profile.full_name ?? profile.profile.display_name ?? "");
      setPhone(profile.profile.phone ?? "");
      setRole(profile.profile.role ?? "");
      setCompany(profile.profile.company ?? "");
      setUserType(profile.profile.user_type ?? "");
    }
  }, [profile]);

  const save = async () => {
    setSaving(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { error } = await supabase.from("profiles").update({
        full_name: fullName.trim() || null,
        display_name: fullName.trim() || null,
        phone: phone.trim() || null,
        role: role.trim() || null,
        company: company.trim() || null,
        user_type: userType || null,
      }).eq("id", user.id);
      if (error) throw error;
      qc.invalidateQueries({ queryKey: ["profile"] });
      qc.invalidateQueries({ queryKey: ["profile-dashboard"] });
      toast.success("Profile saved");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const changePassword = async () => {
    if (pwd.length < 8) return toast.error("Password must be at least 8 characters");
    if (pwd !== pwd2) return toast.error("Passwords don't match");
    setPwdBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: pwd });
      if (error) throw error;
      setPwd(""); setPwd2("");
      toast.success("Password updated");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to update password");
    } finally {
      setPwdBusy(false);
    }
  };

  const types = [
    { value: "developer", label: "Developer" },
    { value: "builder_gc", label: "Builder / GC" },
    { value: "investor", label: "Investor" },
    { value: "landowner", label: "Landowner / Homeowner" },
    { value: "other", label: "Other" },
  ];

  const rawRole = profile?.profile?.user_role;
  const currentRole = isUserRole(rawRole) ? rawRole : null;

  return (
    <div className="space-y-6">
      <PaneHeader title="My Profile" subtitle="How you appear across BuildOS." />

      <Card>
        <CardTitle icon={User}>Personal Info</CardTitle>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Full Name">
            <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </Field>
          <Field label="Email">
            <Input value={profile?.email ?? ""} disabled />
            <p className="text-[10px] font-mono text-muted-foreground mt-1">Email changes require account transfer.</p>
          </Field>
          <Field label="Phone">
            <Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <Field label="Role / Title">
            <Input value={role} onChange={(e) => setRole(e.target.value)} placeholder="e.g. Project Manager" />
          </Field>
          <Field label="Company">
            <Input value={company} onChange={(e) => setCompany(e.target.value)} />
          </Field>
          <Field label="Account Type">
            <div className="flex items-center h-9 px-3 rounded-md border border-border bg-muted/40 text-sm font-medium">
              {currentRole ? ROLE_LABEL[currentRole] : "—"}
            </div>
            <p className="text-[10px] font-mono text-muted-foreground mt-1">
              Contact support to change your account type.
            </p>
          </Field>
          <Field label="Which best describes your work? (optional)">
            <div className="grid grid-cols-2 gap-1.5 mt-1">
              {types.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setUserType(t.value)}
                  className={`border rounded-md px-3 py-2 text-xs font-medium text-left transition ${
                    userType === t.value
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border bg-background hover:border-primary/40"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </Field>
        </div>
        <div className="pt-2">
          <button
            onClick={save}
            disabled={saving}
            className="bg-primary text-primary-foreground hover:bg-primary/90 font-display font-bold text-xs uppercase tracking-wider px-5 py-2.5 rounded-lg shadow-sm disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save Changes"}
          </button>
        </div>
      </Card>

      <Card>
        <CardTitle icon={Lock}>Change Password</CardTitle>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="New Password">
            <Input type="password" value={pwd} onChange={(e) => setPwd(e.target.value)} />
          </Field>
          <Field label="Confirm Password">
            <Input type="password" value={pwd2} onChange={(e) => setPwd2(e.target.value)} />
          </Field>
        </div>
        <div className="pt-2">
          <button
            onClick={changePassword}
            disabled={pwdBusy || !pwd}
            className="bg-foreground text-background hover:opacity-90 font-display font-bold text-xs uppercase tracking-wider px-5 py-2.5 rounded-lg disabled:opacity-50"
          >
            {pwdBusy ? "Updating…" : "Update Password"}
          </button>
        </div>
      </Card>
    </div>
  );
}

/* ============================================================
   MEMBERSHIP & BILLING
   ============================================================ */
type Plan = {
  id: "starter" | "pro" | "team";
  name: string;
  price: string;
  cadence: string;
  blurb: string;
  features: string[];
  highlight?: boolean;
};

const PLANS: Plan[] = [
  {
    id: "starter",
    name: "Starter",
    price: "Free",
    cadence: "during launch",
    blurb: "Everything you need to evaluate your first deals.",
    features: [
      "Up to 3 active deals",
      "Feasibility Lite",
      "1 user",
      "Marketplace access",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    price: "$79",
    cadence: "/ month",
    blurb: "For active developers running multiple deals at once.",
    features: [
      "Unlimited deals & projects",
      "Feasibility Enhanced + Dev Memos",
      "Pro-forma & Capital Pitch Decks",
      "Document vault & contract extraction",
      "Up to 3 users",
    ],
    highlight: true,
  },
  {
    id: "team",
    name: "Team",
    price: "$249",
    cadence: "/ month",
    blurb: "Builders and GCs coordinating across a portfolio.",
    features: [
      "Everything in Pro",
      "Unlimited users",
      "Project scheduling & cash-flow",
      "Vendor & estimate tooling",
      "Priority support",
    ],
  },
];

function MembershipBilling() {
  const currentPlan: Plan["id"] = "starter";
  const current = useMemo(() => PLANS.find((p) => p.id === currentPlan)!, [currentPlan]);

  return (
    <div className="space-y-6">
      <PaneHeader title="Membership & Billing" subtitle="Your plan, features, and payment methods." />

      {/* Current Plan */}
      <Card>
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Current Plan</div>
            <h3 className="font-display font-bold text-2xl mt-1">{current.name}</h3>
            <p className="text-sm text-muted-foreground mt-1">{current.blurb}</p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest text-emerald-700 bg-emerald-500/10 px-2.5 py-1 rounded-full border border-emerald-500/20">
            <CheckCircle2 className="size-3" /> Active
          </span>
        </div>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 mt-4">
          {current.features.map((f) => (
            <li key={f} className="flex items-start gap-2 text-sm text-foreground">
              <CheckCircle2 className="size-4 text-primary shrink-0 mt-0.5" /> {f}
            </li>
          ))}
        </ul>
        <div className="mt-5 flex items-center gap-3 p-3 rounded-xl bg-accent-amber/10 border border-accent-amber/30">
          <Sparkles className="size-4 text-accent-amber shrink-0" />
          <p className="text-xs text-foreground">
            All Pro and Team features are currently available during launch — pricing tiers shown here are display-only.
          </p>
        </div>
      </Card>

      {/* Available Plans */}
      <div>
        <h2 className="font-display font-bold text-lg mb-3">Available Plans</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {PLANS.map((p) => {
            const isCurrent = p.id === currentPlan;
            return (
              <div
                key={p.id}
                className={`relative bg-card border rounded-2xl p-6 shadow-sm flex flex-col ${
                  p.highlight ? "border-accent-amber/60 ring-1 ring-accent-amber/30" : "border-border"
                }`}
              >
                {p.highlight && (
                  <span className="absolute -top-2.5 left-6 bg-accent-amber text-background text-[10px] font-mono uppercase tracking-widest px-2 py-0.5 rounded-full">
                    Most popular
                  </span>
                )}
                <div className="font-display font-bold text-lg">{p.name}</div>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <span className="font-display font-bold text-3xl text-foreground">{p.price}</span>
                  <span className="text-xs font-mono text-muted-foreground">{p.cadence}</span>
                </div>
                <p className="text-xs text-muted-foreground mt-2 min-h-[2.5rem]">{p.blurb}</p>

                <ul className="mt-4 space-y-2 flex-1">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-xs text-foreground">
                      <CheckCircle2 className="size-3.5 text-primary shrink-0 mt-0.5" /> {f}
                    </li>
                  ))}
                </ul>

                <button
                  disabled={isCurrent}
                  onClick={() => toast.message("Tiers are display-only during launch — all features are unlocked.")}
                  className={`mt-5 w-full px-4 py-2.5 rounded-lg font-display font-bold text-xs uppercase tracking-wider transition ${
                    isCurrent
                      ? "bg-muted text-muted-foreground cursor-default"
                      : p.highlight
                      ? "bg-accent-amber text-background hover:opacity-90"
                      : "bg-primary text-primary-foreground hover:bg-primary/90"
                  }`}
                >
                  {isCurrent ? "Current Plan" : "Upgrade"}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Payment Method */}
      <Card>
        <CardTitle icon={CreditCard}>Payment Method</CardTitle>
        <div className="flex items-center justify-between gap-4 flex-wrap p-5 border border-dashed border-border rounded-xl bg-muted/20">
          <div>
            <div className="text-sm font-medium">No payment method on file</div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Add a card to upgrade when paid plans go live.
            </p>
          </div>
          <button
            onClick={() => toast.message("Payment methods open when paid tiers launch.")}
            className="px-4 py-2 rounded-lg border border-border bg-background hover:border-primary/40 text-xs font-display font-bold uppercase tracking-wider"
          >
            + Add Payment Method
          </button>
        </div>
      </Card>

      {/* Billing History */}
      <Card>
        <CardTitle icon={CreditCard}>Billing History</CardTitle>
        <div className="text-center py-8 text-sm text-muted-foreground">
          No invoices yet. You're on the Starter plan.
        </div>
      </Card>
    </div>
  );
}

/* ============================================================
   SHARED PIECES
   ============================================================ */
function PaneHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div>
      <h1 className="font-display font-bold text-2xl text-foreground">{title}</h1>
      {subtitle && <p className="text-sm text-muted-foreground mt-1">{subtitle}</p>}
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="bg-card border border-border rounded-2xl p-6 shadow-sm space-y-5">{children}</div>;
}

function CardTitle({ icon: Icon, children }: { icon: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
  return (
    <h3 className="font-display font-bold text-base flex items-center gap-2">
      <Icon className="size-4 text-primary" /> {children}
    </h3>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">{label}</label>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}

function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10 disabled:opacity-60 disabled:cursor-not-allowed"
    />
  );
}

function ComingSoon({
  title, body, icon: Icon,
}: { title: string; body: string; icon: React.ComponentType<{ className?: string }> }) {
  return (
    <div className="space-y-6">
      <PaneHeader title={title} />
      <Card>
        <div className="flex items-start gap-4">
          <div className="size-10 grid place-items-center rounded-xl bg-primary/10 text-primary">
            <Icon className="size-5" />
          </div>
          <div className="flex-1">
            <h3 className="font-display font-bold text-sm">{title}</h3>
            <p className="text-sm text-muted-foreground mt-1">{body}</p>
            <span className="mt-3 inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest text-accent-amber bg-accent-amber/10 px-2 py-1 rounded-full">
              <Sparkles className="size-3" /> Coming soon
            </span>
          </div>
        </div>
      </Card>
    </div>
  );
}

function LinkOut({
  title, body, to, cta, icon: Icon,
}: { title: string; body: string; to: string; cta: string; icon: React.ComponentType<{ className?: string }> }) {
  return (
    <div className="space-y-6">
      <PaneHeader title={title} />
      <Card>
        <div className="flex items-start gap-4">
          <div className="size-10 grid place-items-center rounded-xl bg-primary/10 text-primary">
            <Icon className="size-5" />
          </div>
          <div className="flex-1">
            <p className="text-sm text-muted-foreground">{body}</p>
            <Link
              to={to}
              className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider"
            >
              {cta} →
            </Link>
          </div>
        </div>
      </Card>
    </div>
  );
}

function IntegrationCard({
  title, body, status, icon: Icon,
}: {
  title: string; body: string;
  status: "connected" | "active" | "disconnected";
  icon: React.ComponentType<{ className?: string }>;
}) {
  const tone =
    status === "disconnected"
      ? "bg-muted text-muted-foreground"
      : "bg-emerald-500/10 text-emerald-700 border-emerald-500/20";
  const label = status === "connected" ? "Connected" : status === "active" ? "Active" : "Not connected";
  return (
    <div className="space-y-6">
      <PaneHeader title={title} />
      <Card>
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-start gap-4">
            <div className="size-10 grid place-items-center rounded-xl bg-primary/10 text-primary">
              <Icon className="size-5" />
            </div>
            <div>
              <h3 className="font-display font-bold text-sm">{title}</h3>
              <p className="text-sm text-muted-foreground mt-1 max-w-md">{body}</p>
            </div>
          </div>
          <span className={`inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest px-2.5 py-1 rounded-full border ${tone}`}>
            <CheckCircle2 className="size-3" /> {label}
          </span>
        </div>
      </Card>
    </div>
  );
}
