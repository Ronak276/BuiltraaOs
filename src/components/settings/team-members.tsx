import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  Users, UserPlus, Crown, Shield, User as UserIcon, X, Mail, Clock,
  ChevronDown, ChevronRight, ArrowLeft, Info,
} from "lucide-react";
import { confirm } from "@/components/confirm-dialog";
import { PaneHeader, EmptyState } from "./shared";
import {
  type CompanyRole, type PermissionKey, type PermissionMap,
  ASSIGNABLE_ROLES, PERMISSION_GROUPS, ROLE_DESC, ROLE_LABEL, ROLE_PRESET, resolvePermissions,
} from "@/lib/permissions";

type Status = "pending" | "active" | "disabled";

type Member = {
  id: string;
  company_id: string;
  user_id: string | null;
  email: string;
  display_name: string | null;
  role: CompanyRole;
  status: Status;
  permissions: PermissionMap | null;
  invited_at: string;
  joined_at: string | null;
};

const ROLE_ICON: Record<CompanyRole, React.ComponentType<{ className?: string }>> = {
  super_admin: Crown,
  admin: Shield,
  member: UserIcon,
  limited: UserIcon,
};

export function TeamMembersPane() {
  const qc = useQueryClient();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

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

  const companyId = ctx?.company?.id as string | undefined;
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
      return (data ?? []) as unknown as Member[];
    },
  });

  const refresh = () => qc.invalidateQueries({ queryKey: ["company_members", companyId] });

  const editing = members.find((m) => m.id === editingId) ?? null;

  const counts = useMemo(() => ({
    people: members.length + 1,
    pending: members.filter((m) => m.status === "pending").length,
  }), [members]);

  if (editing) {
    return (
      <MemberEditor
        member={editing}
        onBack={() => setEditingId(null)}
        onSaved={() => { refresh(); setEditingId(null); }}
        onRemoved={() => { refresh(); setEditingId(null); }}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PaneHeader
        icon={Users}
        title="Team Members"
        subtitle="Everyone here works in the same account — same deals, schedules and estimates. Roles decide who sees the money and company side."
        actions={
          <button
            onClick={() => setInviteOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider shadow-sm"
          >
            <UserPlus className="size-3.5" /> Invite Team Member
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <StatCard label="People on the account" count={counts.people} icon={Users} />
        <StatCard label="Invites waiting" count={counts.pending} icon={Clock} accent />
      </div>

      <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
        <div className="hidden md:grid grid-cols-[1.4fr_1.6fr_1fr_1fr_0.9fr] gap-4 px-5 py-3 border-b border-border/60 bg-muted/30 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
          <div>Name</div><div>Email</div><div>Role</div><div>Status</div><div>Invited</div>
        </div>
        <ul className="divide-y divide-border/60">
          <MemberRow
            name={ownerEmail.split("@")[0]}
            email={ownerEmail}
            role="super_admin"
            status="active"
            invitedAt={null}
            owner
          />
          {members.map((m) => (
            <MemberRow
              key={m.id}
              name={m.display_name || m.email.split("@")[0]}
              email={m.email}
              role={m.role}
              status={m.status}
              invitedAt={m.invited_at}
              onClick={() => setEditingId(m.id)}
            />
          ))}
        </ul>
      </div>

      {members.length === 0 && (
        <EmptyState
          icon={UserPlus}
          title="It's just you in here"
          body="Invite teammates so they can move deals, run estimates and share the workload — all on the same projects."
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

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        {(["super_admin", ...ASSIGNABLE_ROLES] as CompanyRole[]).map((r) => {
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

      {inviteOpen && companyId && (
        <InviteModal companyId={companyId} onClose={() => setInviteOpen(false)} onCreated={refresh} />
      )}
    </div>
  );
}

function MemberRow({
  name, email, role, status, invitedAt, owner, onClick,
}: {
  name: string; email: string; role: CompanyRole; status: Status;
  invitedAt: string | null; owner?: boolean; onClick?: () => void;
}) {
  const RoleIcon = ROLE_ICON[role];
  const body = (
    <>
      <div className="flex items-center gap-3 min-w-0">
        <div className="size-9 rounded-full bg-primary/10 text-primary grid place-items-center font-display font-bold text-sm shrink-0">
          {(name || email).charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0">
          <div className="text-sm font-medium truncate capitalize">{name}</div>
          {owner && <div className="text-[10px] font-mono uppercase tracking-widest text-accent-amber">Account owner</div>}
        </div>
      </div>
      <div className="text-sm text-muted-foreground truncate flex items-center gap-1.5">
        <Mail className="size-3 shrink-0" /> {email}
      </div>
      <div>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-1 rounded-md bg-muted text-foreground">
          <RoleIcon className="size-3" /> {ROLE_LABEL[role]}
        </span>
      </div>
      <div><StatusPill status={status} /></div>
      <div className="text-[11px] font-mono text-muted-foreground">
        {invitedAt ? new Date(invitedAt).toLocaleDateString() : "—"}
      </div>
    </>
  );

  if (!onClick) {
    return <li className="grid grid-cols-1 md:grid-cols-[1.4fr_1.6fr_1fr_1fr_0.9fr] gap-4 px-5 py-4 items-center">{body}</li>;
  }
  return (
    <li>
      <button
        onClick={onClick}
        className="w-full text-left grid grid-cols-1 md:grid-cols-[1.4fr_1.6fr_1fr_1fr_0.9fr] gap-4 px-5 py-4 items-center hover:bg-muted/40 transition-colors"
      >
        {body}
      </button>
    </li>
  );
}

function MemberEditor({
  member, onBack, onSaved, onRemoved,
}: { member: Member; onBack: () => void; onSaved: () => void; onRemoved: () => void }) {
  const [name, setName] = useState(member.display_name ?? "");
  const [role, setRole] = useState<CompanyRole>(member.role);
  const [perms, setPerms] = useState<Record<PermissionKey, boolean>>(
    resolvePermissions(member.role, member.permissions),
  );
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Changing the role resets the toggles to that role's sensible defaults.
  useEffect(() => { setPerms(resolvePermissions(role, null)); }, [role]);

  const dirty =
    role !== member.role ||
    (member.display_name ?? "") !== name ||
    JSON.stringify(perms) !== JSON.stringify(resolvePermissions(member.role, member.permissions));

  const save = async () => {
    setBusy(true);
    // Store only what differs from the role preset, so preset changes carry through.
    const base = ROLE_PRESET[role];
    const overrides: PermissionMap = {};
    (Object.keys(perms) as PermissionKey[]).forEach((k) => {
      if (perms[k] !== base[k]) overrides[k] = perms[k];
    });
    const { error } = await supabase
      .from("company_members")
      .update({ role, display_name: name.trim() || null, permissions: overrides })
      .eq("id", member.id);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Access updated");
    onSaved();
  };

  const setStatus = async (status: Status) => {
    const { error } = await supabase
      .from("company_members")
      .update({ status, joined_at: status === "active" ? new Date().toISOString() : member.joined_at })
      .eq("id", member.id);
    if (error) return toast.error(error.message);
    toast.success(status === "disabled" ? "Access paused" : "Access restored");
    onSaved();
  };

  const remove = async () => {
    if (!(await confirm({
      title: "Remove team member?",
      description: "They lose access straight away. Their work stays on the account.",
      confirmLabel: "Remove",
      destructive: true,
    }))) return;
    const { error } = await supabase.from("company_members").delete().eq("id", member.id);
    if (error) return toast.error(error.message);
    toast.success("Removed");
    onRemoved();
  };

  return (
    <div className="space-y-6">
      <button onClick={onBack} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" /> Back to Team Members
      </button>

      <div className="bg-card border border-border rounded-2xl shadow-sm p-5 space-y-5">
        <div>
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Editing</div>
          <h2 className="font-display font-bold text-xl">{member.email}</h2>
          <div className="mt-2"><StatusPill status={member.status} /></div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="How they show up on the team"
              className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Role</span>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as CompanyRole)}
              className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            >
              {ASSIGNABLE_ROLES.map((r) => (
                <option key={r} value={r}>{ROLE_LABEL[r]}</option>
              ))}
            </select>
            <span className="mt-1.5 block text-xs text-muted-foreground">{ROLE_DESC[role]}</span>
          </label>
        </div>
      </div>

      <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-border/60">
          <h3 className="font-display font-bold text-sm">Fine-tune access</h3>
          <p className="text-xs text-muted-foreground mt-1">
            The role above already sets these sensibly. Open a section only if this person is an exception.
          </p>
        </div>
        {PERMISSION_GROUPS.map((g) => {
          const isOpen = open === g.label;
          const on = g.items.filter((i) => perms[i.key]).length;
          return (
            <div key={g.label} className="border-b border-border/60 last:border-0">
              <button
                onClick={() => setOpen(isOpen ? null : g.label)}
                className="w-full flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-muted/40"
              >
                <span className="flex items-center gap-2 min-w-0">
                  {isOpen ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
                  <span className="text-left min-w-0">
                    <span className="block text-sm font-medium">{g.label}</span>
                    <span className="block text-xs text-muted-foreground truncate">{g.help}</span>
                  </span>
                </span>
                <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground shrink-0">
                  {on} of {g.items.length} on
                </span>
              </button>
              {isOpen && (
                <div className="px-5 pb-4 grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {g.items.map((item) => (
                    <label key={item.key} className="flex gap-3 items-start rounded-xl border border-border/60 p-3 cursor-pointer hover:bg-muted/30">
                      <input
                        type="checkbox"
                        checked={!!perms[item.key]}
                        onChange={(e) => setPerms((p) => ({ ...p, [item.key]: e.target.checked }))}
                        className="mt-0.5 size-4 accent-[hsl(var(--primary))]"
                      />
                      <span>
                        <span className="block text-sm font-medium">{item.label}</span>
                        <span className="block text-xs text-muted-foreground leading-relaxed">{item.help}</span>
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          disabled={!dirty || busy}
          onClick={save}
          className="px-4 py-2.5 rounded-lg bg-primary text-primary-foreground text-xs font-display font-bold uppercase tracking-wider disabled:opacity-40"
        >
          {busy ? "Saving…" : "Save changes"}
        </button>
        {member.status === "active" ? (
          <button onClick={() => setStatus("disabled")} className="px-4 py-2.5 rounded-lg border border-border text-xs font-medium hover:bg-muted">
            Pause access
          </button>
        ) : (
          <button onClick={() => setStatus("active")} className="px-4 py-2.5 rounded-lg border border-border text-xs font-medium hover:bg-muted">
            Restore access
          </button>
        )}
        <button onClick={remove} className="px-4 py-2.5 rounded-lg border border-destructive/30 text-destructive text-xs font-medium hover:bg-destructive/10">
          Remove from team
        </button>
      </div>
    </div>
  );
}

function StatCard({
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

function StatusPill({ status }: { status: Status }) {
  const map: Record<Status, { label: string; cls: string; icon: React.ComponentType<{ className?: string }> }> = {
    pending: { label: "Invited", cls: "bg-accent-amber/15 text-accent-amber border-accent-amber/30", icon: Clock },
    active: { label: "Active", cls: "bg-emerald-500/15 text-emerald-700 border-emerald-500/30", icon: UserIcon },
    disabled: { label: "Paused", cls: "bg-muted text-muted-foreground border-border", icon: X },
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
  const [role, setRole] = useState<CompanyRole>("member");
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
        permissions: {},
      });
      if (error) throw error;
      toast.success(`${trimmed} is invited`);
      onCreated();
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not send the invite");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-md bg-card border border-border rounded-2xl shadow-xl p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-lg">Invite a team member</h3>
            <p className="text-xs text-muted-foreground mt-1">
              They join this account and see the same deals, schedules and estimates you do.
            </p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X className="size-4" /></button>
        </div>

        <label className="block">
          <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Work email</span>
          <input
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@company.com"
            className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
        </label>

        <label className="block">
          <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Role</span>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as CompanyRole)}
            className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          >
            {ASSIGNABLE_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
          <span className="mt-1.5 block text-xs text-muted-foreground">{ROLE_DESC[role]}</span>
        </label>

        <p className="flex gap-2 text-xs text-muted-foreground bg-muted/40 border border-border/60 rounded-lg p-3">
          <Info className="size-3.5 shrink-0 mt-0.5" />
          They show as invited until they sign up with this email — then they join automatically. You can fine-tune their access any time.
        </p>

        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 rounded-lg border border-border text-xs font-medium hover:bg-muted">Cancel</button>
          <button
            onClick={submit}
            disabled={busy}
            className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-display font-bold uppercase tracking-wider disabled:opacity-40"
          >
            {busy ? "Inviting…" : "Send invite"}
          </button>
        </div>
      </div>
    </div>
  );
}
