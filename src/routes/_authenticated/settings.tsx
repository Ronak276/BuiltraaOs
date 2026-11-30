import { AccountingPane } from "@/components/settings/accounting";
import { RolesPermissionsPane } from "@/components/settings/roles-permissions";
import { RfiTemplatesPane } from "@/components/bid-workflow";
import { OrdersList } from "@/components/orders-list";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { TopBar } from "@/components/app-shell";
import { usePermissions } from "@/hooks/use-permissions";
import type { PermissionKey } from "@/lib/permissions";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  User,
  CreditCard,
  Bell,
  Building2,
  Users,
  Calculator,
  Lock,
  ShieldCheck,
  CalendarDays,
  Timer,
  FolderOpen,
  ShoppingBag,
} from "lucide-react";
import { CompanyProfilePane } from "@/components/settings/company-profile";
import { CompliancePane } from "@/components/settings/compliance";
import { VendorRequirementsPane } from "@/components/settings/vendor-requirements";
import { WorkdaysPane } from "@/components/settings/workdays";
import { TimeManagementPane } from "@/components/settings/time-management";
import { Subscriptions } from "@/components/settings/subscriptions";
import { TeamMembersPane, TEAM_MEMBERS_KEY } from "@/components/settings/team-members";
import { EstimateDefaultsPane } from "@/components/settings/estimate-defaults";
import { NotificationsPane } from "@/components/settings/notifications-pane";
import { ROLE_LABEL, isUserRole } from "@/lib/user-role";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({ meta: [{ title: "Builtraa — Settings" }] }),
  component: SettingsPage,
});


type TabId =
  | "profile" | "billing" | "notifications"
  | "company" | "compliance" | "vendor-requirements" | "workdays" | "time" | "team"
  | "estimate-defaults" | "rfi-templates" | "roles" | "accounting" | "orders" | "documents";

type TabDef = {
  id: TabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Restricted areas — only shown when the person's role allows it. */
  needs?: PermissionKey;
};
type Group = { label: string; items: TabDef[] };

const GROUPS: Group[] = [
  {
    label: "Account",
    items: [
      { id: "profile", label: "My Profile", icon: User },
      { id: "billing", label: "Subscriptions", icon: CreditCard, needs: "billing" },
      { id: "notifications", label: "Notifications", icon: Bell },
    ],
  },
  {
    label: "Company",
    items: [
      { id: "accounting", label: "Accounting", icon: Calculator, needs: "deal_financials" },
      { id: "company", label: "Company Profile", icon: Building2, needs: "company_settings" },
      { id: "compliance", label: "Licenses & Insurance", icon: ShieldCheck, needs: "company_settings" },
      { id: "rfi-templates", label: "RFI Templates", icon: ShieldCheck, needs: "company_settings" },
      { id: "vendor-requirements", label: "Vendor requirements", icon: ShieldCheck, needs: "company_settings" },
      { id: "workdays", label: "Workdays & Holidays", icon: CalendarDays, needs: "company_settings" },
      { id: "time", label: "Time Management", icon: Timer, needs: "time_management" },
      { id: "team", label: "Team Members", icon: Users, needs: "team_manage" },
      { id: "roles", label: "Roles & permissions", icon: ShieldCheck, needs: "team_manage" },
    ],
  },
  {
    label: "Platform",
    items: [
      { id: "orders", label: "Orders", icon: ShoppingBag, needs: "marketplace_orders" },
      { id: "documents", label: "Documents", icon: FolderOpen, needs: "documents_send" },
      { id: "estimate-defaults", label: "Estimate & Cash-Flow Defaults", icon: Calculator },
    ],
  },
];

function SettingsPage() {
  const [tab, setTab] = useState<TabId>("profile");
  const { can } = usePermissions();

  const groups = GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((i) => !i.needs || can[i.needs]),
  })).filter((g) => g.items.length > 0);

  const allowed = groups.some((g) => g.items.some((i) => i.id === tab));
  const visibleTab: TabId = allowed ? tab : "profile";

  return (
    <>
      <TopBar title="Settings" />
      <div className="w-full max-w-[1400px] mx-auto p-4 sm:p-6 lg:p-10 min-w-0">
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6 lg:gap-8 min-w-0">
          {/* ============ LEFT SUB-NAV ============ */}
          <aside className="lg:sticky lg:top-6 self-start">
            <nav className="space-y-6">
              {groups.map((g) => (
                <div key={g.label}>
                  <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground px-3 mb-2">
                    {g.label}
                  </div>
                  <ul className="space-y-0.5">
                    {g.items.map((item) => {
                      const active = visibleTab === item.id;
                      return (
                        <li key={item.id}>
                          <button
                            onClick={() => setTab(item.id)}
                            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-left transition ${active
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
            {visibleTab === "profile" && <MyProfile />}
            {visibleTab === "billing" && <Subscriptions />}
            {visibleTab === "notifications" && <NotificationsPane />}
            {visibleTab === "company" && <CompanyProfilePane />}
            {visibleTab === "accounting" && <AccountingPane />}
            {visibleTab === "compliance" && <CompliancePane />}
            {visibleTab === "rfi-templates" && <RfiTemplatesPane />}
            {visibleTab === "vendor-requirements" && <VendorRequirementsPane />}
            {visibleTab === "workdays" && <WorkdaysPane />}
            {visibleTab === "time" && <TimeManagementPane />}
            {visibleTab === "team" && <TeamMembersPane />}
            {visibleTab === "roles" && <RolesPermissionsPane />}
            {visibleTab === "orders" && (
              <section className="space-y-4">
                <h2 className="font-display text-xl font-bold">Orders</h2>
                <OrdersList />
              </section>
            )}
            {visibleTab === "documents" && <DocumentsPane />}
            {visibleTab === "estimate-defaults" && <EstimateDefaultsPane />}
          </main>
        </div>
      </div>
    </>
  );
}

/* ============================================================
   MY PROFILE
   ============================================================ */
function DocumentsPane() {
  const deals = useQuery({
    queryKey: ["deals", "document-vaults"],
    queryFn: async () => {
      const { data, error } = await supabase.from("deals").select("id, address").order("address");
      if (error) throw error;
      return data;
    },
  });

  return (
    <section className="space-y-4">
      <h2 className="font-display text-xl font-bold">Documents</h2>
      <p className="text-sm text-muted-foreground">Choose a deal to open its document vault.</p>
      {deals.isLoading ? <p role="status">Loading deal vaults…</p>
        : deals.isError ? <div role="alert">Could not load deal vaults. <button type="button" className="underline" onClick={() => void deals.refetch()}>Try again</button></div>
        : !deals.data?.length ? <p>No deal vaults available.</p>
        : (
          <ul className="divide-y rounded-xl border border-border bg-card">
            {deals.data.map((deal) => (
              <li key={deal.id}>
                <Link to="/deals/$dealId" params={{ dealId: deal.id }} search={{ tab: "documents" }}
                  className="flex items-center gap-2 p-3 text-primary hover:bg-muted/40">
                  <FolderOpen className="size-4" /> {deal.address || "Untitled deal"}
                </Link>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}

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

      // Keep company_members aligned if user is an active team member
      const industryRole =
        userType === "builder_gc"
          ? "gc"
          : userType === "investor"
          ? "capital"
          : userType === "landowner"
          ? "owner"
          : userType === "developer"
          ? "developer"
          : null;

      if (industryRole) {
        const { data: member } = await supabase
          .from("company_members")
          .select("id, permissions")
          .eq("user_id", user.id)
          .maybeSingle();

        if (member) {
          await supabase
            .from("company_members")
            .update({
              permissions: {
                ...((member.permissions as Record<string, unknown>) || {}),
                _industry_role: industryRole,
              },
            })
            .eq("id", member.id);
        }
      }

      qc.invalidateQueries({ queryKey: ["profile"] });
      qc.invalidateQueries({ queryKey: ["profile-dashboard"] });
      qc.invalidateQueries({ queryKey: TEAM_MEMBERS_KEY });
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
      <PaneHeader title="My Profile" subtitle="How you appear across Builtraa." />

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
                  className={`border rounded-md px-3 py-2 text-xs font-medium text-left transition ${userType === t.value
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
