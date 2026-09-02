import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  Users, UserPlus, Crown, Shield, User as UserIcon, X, MoreVertical, Mail, Clock,
} from "lucide-react";
import { confirm } from "@/components/confirm-dialog";
import { PaneHeader, EmptyState } from "./shared";


type Role = "super_admin" | "admin" | "member";
type Status = "pending" | "active" | "disabled";

type Member = {
  id: string;
  company_id: string;
  user_id: string | null;
  email: string;
  role: Role;
  status: Status;
  invited_at: string;
  joined_at: string | null;
};

const ROLE_LABEL: Record<Role, string> = {
  super_admin: "Super Admin",
  admin: "Admin",
  member: "Member",
};

const ROLE_ICON: Record<Role, React.ComponentType<{ className?: string }>> = {
  super_admin: Crown,
  admin: Shield,
  member: UserIcon,
};

const ROLE_DESC: Record<Role, string> = {
  super_admin: "Full access to everything, including billing and team.",
  admin: "Manage deals, projects, and estimates. No billing.",
  member: "View and contribute to assigned work.",
};

export function TeamMembersPane() {
  const qc = useQueryClient();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);

  const { data: ctx } = useQuery({
    queryKey: ["company"],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;
      const { data: existing } = await supabase
        .from("companies").select("*").eq("owner_id", user.id).maybeSingle();
      if (existing) return { user, company: existing };
      const { data: created } = await supabase
        .from("companies").insert({ owner_id: user.id, name: "My Company" })
        .select().single();
      return { user, company: created };
    },
  });

  const companyId = ctx?.company?.id;
  const ownerEmail = ctx?.user?.email ?? "";

  const { data: members = [] } = useQuery({
    queryKey: ["company_members", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("company_members")
        .select("*")
        .eq("company_id", companyId!)
        .order("invited_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Member[];
    },
  });

  // Owner is always shown first as a synthetic "Super Admin / Active" row
  const rows = useMemo(() => {
    const ownerRow: Member = {
      id: "__owner__",
      company_id: companyId ?? "",
      user_id: ctx?.user?.id ?? null,
      email: ownerEmail,
      role: "super_admin",
      status: "active",
      invited_at: "",
      joined_at: ctx?.user?.created_at ?? null,
    };
    return [ownerRow, ...members];
  }, [members, companyId, ownerEmail, ctx]);

  const counts = useMemo(() => {
    const admin = rows.filter((m) => m.role === "super_admin" || m.role === "admin").length;
    const member = rows.filter((m) => m.role === "member").length;
    return { admin, member };
  }, [rows]);

  const updateRow = async (id: string, patch: Partial<Member>) => {
    const { error } = await supabase.from("company_members").update(patch).eq("id", id);
    if (error) toast.error(error.message);
    else { qc.invalidateQueries({ queryKey: ["company_members", companyId] }); }
    setMenuFor(null);
  };

  const removeRow = async (id: string) => {
    if (!(await confirm({ title: "Remove team member?", confirmLabel: "Remove", destructive: true }))) return;
    const { error } = await supabase.from("company_members").delete().eq("id", id);
    if (error) toast.error(error.message);
    else { qc.invalidateQueries({ queryKey: ["company_members", companyId] }); toast.success("Removed"); }
    setMenuFor(null);
  };

  return (
    <div className="space-y-6">
      <PaneHeader
        icon={Users}
        title="Team Members"
        subtitle="Invite teammates, set roles, and manage access to your workspace."
        actions={
          <button
            onClick={() => setInviteOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider shadow-sm"
          >
            <UserPlus className="size-3.5" /> Invite Team Member
          </button>
        }
      />

      {/* Seat counters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <SeatCard label="Admin seats used" count={counts.admin} icon={Shield} accent />
        <SeatCard label="Member seats used" count={counts.member} icon={Users} />
      </div>


      {/* Table */}
      <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
        <div className="hidden md:grid grid-cols-[1.5fr_1.5fr_1fr_1fr_1fr_40px] gap-4 px-5 py-3 border-b border-border/60 bg-muted/30 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
          <div>Name</div>
          <div>Email</div>
          <div>Role</div>
          <div>Status</div>
          <div>Invite Date</div>
          <div></div>
        </div>
        <ul className="divide-y divide-border/60">
          {rows.map((m) => {
            const RoleIcon = ROLE_ICON[m.role];
            const isOwner = m.id === "__owner__";
            return (
              <li
                key={m.id}
                className="grid grid-cols-1 md:grid-cols-[1.5fr_1.5fr_1fr_1fr_1fr_40px] gap-4 px-5 py-4 items-center"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="size-9 rounded-full bg-primary/10 text-primary grid place-items-center font-display font-bold text-sm shrink-0">
                    {m.email.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{m.email.split("@")[0]}</div>
                    {isOwner && (
                      <div className="text-[10px] font-mono uppercase tracking-widest text-accent-amber">Owner</div>
                    )}
                  </div>
                </div>
                <div className="text-sm text-muted-foreground truncate flex items-center gap-1.5">
                  <Mail className="size-3 shrink-0" /> {m.email}
                </div>
                <div>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-1 rounded-md bg-muted text-foreground">
                    <RoleIcon className="size-3" /> {ROLE_LABEL[m.role]}
                  </span>
                </div>
                <div>
                  <StatusPill status={m.status} />
                </div>
                <div className="text-[11px] font-mono text-muted-foreground">
                  {m.invited_at ? new Date(m.invited_at).toLocaleDateString() : "—"}
                </div>
                <div className="relative justify-self-end">
                  {!isOwner && (
                    <>
                      <button
                        onClick={() => setMenuFor(menuFor === m.id ? null : m.id)}
                        className="size-8 grid place-items-center rounded-lg hover:bg-muted text-muted-foreground"
                        aria-label="Member actions"
                      >
                        <MoreVertical className="size-4" />
                      </button>
                      {menuFor === m.id && (
                        <div
                          className="absolute right-0 top-9 z-10 w-48 bg-card border border-border rounded-xl shadow-lg py-1.5 text-sm"
                          onMouseLeave={() => setMenuFor(null)}
                        >
                          <MenuLabel>Change role</MenuLabel>
                          {(["super_admin", "admin", "member"] as Role[]).map((r) => (
                            <button
                              key={r}
                              onClick={() => updateRow(m.id, { role: r })}
                              className={`w-full text-left px-3 py-1.5 hover:bg-muted text-xs flex items-center gap-2 ${m.role === r ? "text-primary font-semibold" : ""}`}
                            >
                              {ROLE_LABEL[r]}
                            </button>
                          ))}
                          <div className="border-t border-border/60 my-1" />
                          {m.status === "active" ? (
                            <button onClick={() => updateRow(m.id, { status: "disabled" })}
                              className="w-full text-left px-3 py-1.5 hover:bg-muted text-xs">
                              Disable access
                            </button>
                          ) : (
                            <button onClick={() => updateRow(m.id, { status: "active", joined_at: new Date().toISOString() })}
                              className="w-full text-left px-3 py-1.5 hover:bg-muted text-xs">
                              Activate
                            </button>
                          )}
                          <button onClick={() => removeRow(m.id)}
                            className="w-full text-left px-3 py-1.5 hover:bg-muted text-xs text-red-600">
                            Remove
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {members.length === 0 && (
        <EmptyState
          icon={UserPlus}
          title="It's just you in here"
          body="Invite teammates so they can help move deals, run estimates, and share the workload."
          action={
            <button
              onClick={() => setInviteOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider shadow-sm"
            >
              <UserPlus className="size-3.5" /> Invite your first teammate
            </button>
          }
        />
      )}


      {/* Role legend */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {(["super_admin", "admin", "member"] as Role[]).map((r) => {
          const Icon = ROLE_ICON[r];
          return (
            <div key={r} className="bg-card border border-border rounded-xl p-4 shadow-sm">
              <div className="flex items-center gap-2">
                <div className="size-7 grid place-items-center rounded-lg bg-primary/10 text-primary">
                  <Icon className="size-3.5" />
                </div>
                <span className="font-display font-bold text-sm">{ROLE_LABEL[r]}</span>
              </div>
              <p className="text-xs text-muted-foreground mt-2 leading-relaxed">{ROLE_DESC[r]}</p>
            </div>
          );
        })}
      </div>

      {/* Invite modal */}
      {inviteOpen && companyId && (
        <InviteModal
          companyId={companyId}
          onClose={() => setInviteOpen(false)}
          onCreated={() => qc.invalidateQueries({ queryKey: ["company_members", companyId] })}
        />
      )}
    </div>
  );
}

function SeatCard({
  label, count, icon: Icon, accent,
}: { label: string; count: number; icon: React.ComponentType<{ className?: string }>; accent?: boolean }) {
  return (
    <div className="bg-card border border-border rounded-2xl p-4 shadow-sm flex items-center gap-4">
      <div className={`size-11 rounded-xl grid place-items-center ${accent ? "bg-accent-amber/15 text-accent-amber" : "bg-primary/10 text-primary"}`}>
        <Icon className="size-5" />
      </div>
      <div>
        <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">{label}</div>
        <div className="font-display font-bold text-2xl text-foreground">{count}</div>
      </div>
    </div>
  );
}

function MenuLabel({ children }: { children: React.ReactNode }) {
  return <div className="px-3 pt-1.5 pb-1 text-[9px] font-mono uppercase tracking-widest text-muted-foreground">{children}</div>;
}

function StatusPill({ status }: { status: Status }) {
  const map: Record<Status, { label: string; cls: string; icon: React.ComponentType<{ className?: string }> }> = {
    pending: { label: "Pending", cls: "bg-accent-amber/15 text-accent-amber border-accent-amber/30", icon: Clock },
    active: { label: "Active", cls: "bg-emerald-500/15 text-emerald-700 border-emerald-500/30", icon: UserIcon },
    disabled: { label: "Disabled", cls: "bg-muted text-muted-foreground border-border", icon: X },
  };
  const s = map[status];
  const Icon = s.icon;
  return (
    <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-1 rounded-md border ${s.cls}`}>
      <Icon className="size-3" /> {s.label}
    </span>
  );
}

function InviteModal({
  companyId, onClose, onCreated,
}: { companyId: string; onClose: () => void; onCreated: () => void }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const trimmed = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return toast.error("Enter a valid email");
    setBusy(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase.from("company_members").insert({
        company_id: companyId,
        email: trimmed,
        role,
        status: "pending",
        invited_by: user?.id ?? null,
      });
      if (error) throw error;
      toast.success(`Invite sent to ${trimmed}`);
      onCreated();
      onClose();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Could not send invite");
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 bg-foreground/40 backdrop-blur-sm grid place-items-center p-4" onClick={onClose}>
      <div
        className="bg-card border border-border rounded-2xl shadow-xl w-full max-w-md p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display font-bold text-lg">Invite Team Member</h2>
            <p className="text-xs text-muted-foreground mt-0.5">They'll get access once they accept and sign in.</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="size-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="teammate@company.com"
              className="mt-1.5 w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10"
            />
          </div>

          <div>
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Role</label>
            <div className="mt-1.5 space-y-2">
              {(["super_admin", "admin", "member"] as Role[]).map((r) => {
                const Icon = ROLE_ICON[r];
                const active = role === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRole(r)}
                    className={`w-full flex items-start gap-3 p-3 rounded-xl border text-left transition ${
                      active ? "border-primary bg-primary/5" : "border-border bg-background hover:border-primary/40"
                    }`}
                  >
                    <div className={`size-8 grid place-items-center rounded-lg shrink-0 ${active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
                      <Icon className="size-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-display font-bold">{ROLE_LABEL[r]}</div>
                      <div className="text-[11px] text-muted-foreground leading-relaxed mt-0.5">{ROLE_DESC[r]}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 text-xs font-display font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground">
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={busy}
            className="px-5 py-2.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider shadow-sm disabled:opacity-60"
          >
            {busy ? "Sending…" : "Send Invite"}
          </button>
        </div>
      </div>
    </div>
  );
}
