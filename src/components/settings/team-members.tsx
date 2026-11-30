import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePermissions } from "@/hooks/use-permissions";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Users, UserPlus, Crown, Shield, ShieldCheck, User as UserIcon, X, Mail, Clock,
  ChevronDown, ChevronRight, ArrowLeft, Info, Check, Copy, Send, Trash2,
  RefreshCw, CheckCircle2, Sparkles, AlertCircle, ExternalLink, Loader2, Building2, Plus, FolderKanban
} from "lucide-react";
import { confirm } from "@/components/confirm-dialog";
import { PaneHeader, EmptyState } from "./shared";
import {
  type CompanyRole, type PermissionKey, type PermissionMap,
  ASSIGNABLE_ROLES, PERMISSION_GROUPS, ROLE_DESC, ROLE_LABEL, ROLE_PRESET, resolvePermissions,
} from "@/lib/permissions";
import {
  getTeamContext,
  inviteTeamMember,
  resendTeamInvite,
  revokeTeamInvite,
  updateTeamMember,
  updateMemberStatus,
  removeTeamMember,
} from "@/lib/team-members.functions";
import {
  useCompanyEntities,
  useCreateCompanyEntity,
  type CompanyEntity,
} from "@/hooks/use-entity-scoping";

type Status = "pending" | "active" | "disabled";

type Member = {
  id: string;
  company_id: string;
  user_id: string | null;
  email: string;
  display_name: string | null;
  role: CompanyRole;
  status: Status;
  permissions: (PermissionMap & { _invite_token?: string; _allowed_entities?: string[] }) | null;
  invited_at: string;
  joined_at: string | null;
};

const ROLE_ICON: Record<CompanyRole, React.ComponentType<{ className?: string }>> = {
  developer: Crown,
  gc: ShieldCheck,
  capital: Shield,
  owner: UserIcon,
  super_admin: Crown,
  admin: Shield,
  member: UserIcon,
  limited: UserIcon,
};

export const TEAM_MEMBERS_KEY = ["team_members_context"];

export function TeamMembersPane() {
  const qc = useQueryClient();
  const { ready, companyId } = usePermissions();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);

  const fetchTeamContextFn = useServerFn(getTeamContext);
  const resendInviteFn = useServerFn(resendTeamInvite);
  const revokeInviteFn = useServerFn(revokeTeamInvite);

  const { data: teamData, isLoading, isError, refetch } = useQuery({
    queryKey: [...TEAM_MEMBERS_KEY, companyId],
    enabled: ready,
    queryFn: () => fetchTeamContextFn({ data: { companyId: companyId ?? undefined } }),
  });

  const company = teamData?.company;
  const owner = teamData?.owner;
  const members = (teamData?.members ?? []) as Member[];
  const counts = teamData?.counts ?? { people: 1, pending: 0, active: 1 };

  const refresh = () => qc.invalidateQueries({ queryKey: TEAM_MEMBERS_KEY });

  const activeMembers = members.filter((m) => m.status !== "pending");
  const pendingMembers = members.filter((m) => m.status === "pending");

  const editing = members.find((m) => m.id === editingId) ?? null;

  const handleCopyInviteLink = (m: Member) => {
    const token = m.permissions?._invite_token;
    const origin = window.location.origin;
    const link = token ? `${origin}/accept-invite?token=${token}` : `${origin}/auth`;
    navigator.clipboard.writeText(link);
    toast.success(`Invite link for ${m.email} copied to clipboard!`);
  };

  const handleResend = async (m: Member) => {
    setResendingId(m.id);
    try {
      const res = await resendInviteFn({
        data: {
          memberId: m.id,
          origin: window.location.origin,
        },
      });
      toast.success(`Invitation email resent to ${m.email}`);
      if (res?.inviteLink) {
        navigator.clipboard.writeText(res.inviteLink);
      }
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to resend invite");
    } finally {
      setResendingId(null);
    }
  };

  const handleRevoke = async (m: Member) => {
    const ok = await confirm({
      title: `Revoke invitation for ${m.email}?`,
      description: "The invitation link will stop working and they won't be able to join the team.",
      confirmLabel: "Revoke invite",
      destructive: true,
    });
    if (!ok) return;

    try {
      await revokeInviteFn({ data: { memberId: m.id } });
      toast.success(`Invitation for ${m.email} revoked`);
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to revoke invitation");
    }
  };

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

  if (isError) {
    return <div role="alert">Could not load the team. <button type="button" className="underline" onClick={() => void refetch()}>Try again</button></div>;
  }

  if (!ready || isLoading) {
    return (
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <div className="space-y-2">
            <div className="h-7 w-48 bg-muted/40 animate-pulse rounded-lg" />
            <div className="h-4 w-96 bg-muted/30 animate-pulse rounded-lg" />
          </div>
          <div className="h-9 w-36 bg-muted/40 animate-pulse rounded-lg" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="h-20 bg-muted/30 animate-pulse rounded-2xl" />
          <div className="h-20 bg-muted/30 animate-pulse rounded-2xl" />
        </div>
        <div className="h-48 bg-muted/20 animate-pulse rounded-2xl" />
      </div>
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
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider shadow-sm transition"
          >
            <UserPlus className="size-3.5" /> Invite Team Member
          </button>
        }
      />

      {/* Top Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <StatCard label="People on the account" count={counts.people} icon={Users} />
        <StatCard label="Invites waiting" count={counts.pending} icon={Clock} accent={counts.pending > 0} />
      </div>

      {/* ============================================================
          PENDING INVITATIONS SECTION (if any pending)
         ============================================================ */}
      {pendingMembers.length > 0 && (
        <div className="bg-card border border-accent-amber/40 dark:border-accent-amber/25 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 bg-accent-amber/10 border-b border-accent-amber/20 flex items-center justify-between">
            <div className="flex items-center gap-2 text-accent-amber font-display font-bold text-sm">
              <Clock className="size-4 shrink-0" />
              <span>Invites Waiting ({pendingMembers.length})</span>
            </div>
            <span className="text-xs text-muted-foreground">Awaiting registration or email confirmation</span>
          </div>

          <div className="divide-y divide-border/60">
            {pendingMembers.map((m) => {
              const RoleIcon = ROLE_ICON[m.role];
              const isResending = resendingId === m.id;
              return (
                <div
                  key={m.id}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-muted/20 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="size-9 rounded-full bg-accent-amber/15 text-accent-amber grid place-items-center font-display font-bold text-sm shrink-0">
                      {(m.display_name || m.email).charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold truncate">
                          {m.display_name || m.email.split("@")[0]}
                        </span>
                        <StatusPill status="pending" />
                      </div>
                      <div className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5">
                        <Mail className="size-3" /> {m.email}
                        <span className="text-border">•</span>
                        <span>Invited {new Date(m.invited_at).toLocaleDateString()}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-1 rounded-md bg-muted text-foreground mr-1">
                      <RoleIcon className="size-3" /> {ROLE_LABEL[m.role]}
                    </span>

                    <button
                      onClick={() => handleCopyInviteLink(m)}
                      title="Copy invitation link"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium text-foreground transition"
                    >
                      <Copy className="size-3 text-muted-foreground" />
                      <span className="hidden md:inline">Copy Link</span>
                    </button>

                    <button
                      onClick={() => void handleResend(m)}
                      disabled={isResending}
                      title="Resend invitation email"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium text-foreground transition disabled:opacity-50"
                    >
                      <RefreshCw className={`size-3 text-muted-foreground ${isResending ? "animate-spin" : ""}`} />
                      <span className="hidden md:inline">{isResending ? "Sending…" : "Resend"}</span>
                    </button>

                    <button
                      onClick={() => void handleRevoke(m)}
                      title="Revoke invitation"
                      className="p-1.5 rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ============================================================
          ACTIVE TEAM MEMBERS TABLE
         ============================================================ */}
      <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
        <div className="hidden md:grid grid-cols-[1.4fr_1.6fr_1fr_1fr_0.9fr] gap-4 px-5 py-3 border-b border-border/60 bg-muted/30 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
          <div>Name</div>
          <div>Email</div>
          <div>Role</div>
          <div>Status</div>
          <div>Joined</div>
        </div>
        <ul className="divide-y divide-border/60">
          {/* Account Owner Row */}
          {owner && (
            <MemberRow
              name={owner.name}
              email={owner.email}
              role="super_admin"
              status="active"
              invitedAt={null}
              joinedAt={null}
              owner
            />
          )}

          {/* Active Members */}
          {activeMembers.map((m) => (
            <MemberRow
              key={m.id}
              name={m.display_name || m.email.split("@")[0]}
              email={m.email}
              role={m.role}
              status={m.status}
              invitedAt={m.invited_at}
              joinedAt={m.joined_at}
              onClick={teamData?.isOwner && m.user_id !== owner?.userId ? () => setEditingId(m.id) : undefined}
            />
          ))}
        </ul>
      </div>

      {/* Empty State when only owner is in account */}
      {members.length === 0 && (
        <EmptyState
          icon={UserPlus}
          title="It's just you in here"
          body="Invite teammates so they can move deals, run estimates and share the workload — all on the same projects."
          action={
            <button
              onClick={() => setInviteOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider shadow-sm transition"
            >
              <UserPlus className="size-3.5" /> Invite your first teammate
            </button>
          }
        />
      )}

      {/* Task X2: Operating Entities & Portfolio Partitioning */}
      {company?.id && <CompanyEntitiesCard companyId={company.id} />}

      {/* Roles & Permissions Reference Cards */}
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

      {/* Invite Modal */}
      {inviteOpen && company?.id && (
        <InviteModal
          companyId={company.id}
          companyName={company.name || "Builtraa Builder"}
          onClose={() => setInviteOpen(false)}
          onCreated={refresh}
        />
      )}
    </div>
  );
}

function MemberRow({
  name, email, role, status, invitedAt, joinedAt, owner, onClick,
}: {
  name: string;
  email: string;
  role: CompanyRole;
  status: Status;
  invitedAt: string | null;
  joinedAt?: string | null;
  owner?: boolean;
  onClick?: () => void;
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
          {owner && <div className="text-[10px] font-mono uppercase tracking-widest text-accent-amber font-semibold">Account owner</div>}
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
        {onClick ? <span className="font-semibold text-primary">Edit permissions</span>
          : owner ? "—" : joinedAt ? new Date(joinedAt).toLocaleDateString()
          : invitedAt ? `Invited ${new Date(invitedAt).toLocaleDateString()}` : "—"}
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
  const updateMemberFn = useServerFn(updateTeamMember);
  const updateStatusFn = useServerFn(updateMemberStatus);
  const removeMemberFn = useServerFn(removeTeamMember);

  const [name, setName] = useState(member.display_name ?? "");
  const [role, setRole] = useState<CompanyRole>(member.role);
  const [perms, setPerms] = useState<Record<PermissionKey, boolean>>(
    resolvePermissions(member.role, member.permissions),
  );
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const currentEntities = member.permissions?._allowed_entities || ["*"];
  const isCurrentlyAll = currentEntities.includes("*");
  const [allEntities, setAllEntities] = useState<boolean>(isCurrentlyAll);
  const [selectedEntities, setSelectedEntities] = useState<string[]>(
    isCurrentlyAll ? [] : currentEntities,
  );

  const { entities = [] } = useCompanyEntities(member.company_id);

  const dirty =
    role !== member.role ||
    (member.display_name ?? "") !== name ||
    JSON.stringify(perms) !== JSON.stringify(resolvePermissions(member.role, member.permissions)) ||
    allEntities !== isCurrentlyAll ||
    (!allEntities && JSON.stringify(selectedEntities.slice().sort()) !== JSON.stringify(currentEntities.slice().sort()));

  const save = async () => {
    setBusy(true);
    try {
      const base = ROLE_PRESET[role];
      const overrides: PermissionMap = {};
      (Object.keys(perms) as PermissionKey[]).forEach((k) => {
        if (perms[k] !== base[k]) overrides[k] = perms[k];
      });

      const allowedEntities = allEntities ? ["*"] : selectedEntities;

      await updateMemberFn({
        data: {
          memberId: member.id,
          role,
          displayName: name.trim(),
          permissions: overrides as Record<string, boolean>,
          allowedEntities,
        },
      });

      toast.success("Team member access updated");
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save changes");
    } finally {
      setBusy(false);
    }
  };

  const setStatus = async (status: Status) => {
    if (status === "pending") return;
    try {
      await updateStatusFn({
        data: {
          memberId: member.id,
          status,
        },
      });
      toast.success(status === "disabled" ? "Access paused" : "Access restored");
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update status");
    }
  };

  const remove = async () => {
    if (!(await confirm({
      title: `Remove ${member.email} from team?`,
      description: "They will lose access immediately. Their logged hours, estimates and past tasks remain on the account.",
      confirmLabel: "Remove member",
      destructive: true,
    }))) return;

    try {
      await removeMemberFn({ data: { memberId: member.id } });
      toast.success("Member removed from team");
      onRemoved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove member");
    }
  };

  return (
    <div className="space-y-6">
      <button onClick={onBack} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" /> Back to Team Members
      </button>

      <div className="bg-card border border-border rounded-2xl shadow-sm p-5 space-y-5">
        <div>
          <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Editing Teammate</div>
          <h2 className="font-display font-bold text-xl">{member.email}</h2>
          <div className="mt-2"><StatusPill status={member.status} /></div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Display Name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="How they show up on projects"
              className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Role</span>
            <select
              value={role}
              onChange={(event) => {
                const nextRole = event.target.value as CompanyRole;
                setRole(nextRole);
                setPerms(resolvePermissions(nextRole, nextRole === member.role ? member.permissions : null));
              }}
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

      {/* Task X2: Per-Entity Data Scoping */}
      <div className="bg-card border border-border rounded-2xl shadow-sm p-5 space-y-4">
        <div>
          <div className="flex items-center gap-2">
            <FolderKanban className="size-4 text-primary" />
            <h3 className="font-display font-bold text-sm">Entity Portfolio Scope</h3>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Restrict this user to specific funds, personal assets, or operating entities. Out-of-scope projects are strictly blocked server-side.
          </p>
        </div>

        <div className="space-y-3">
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="radio"
              name="scopeType"
              checked={allEntities}
              onChange={() => setAllEntities(true)}
              className="text-primary focus:ring-primary size-4"
            />
            <div>
              <span className="text-xs font-semibold block">All Entities (Company-wide)</span>
              <span className="text-[11px] text-muted-foreground block">Can access all projects across every fund, JV, and personal entity.</span>
            </div>
          </label>

          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="radio"
              name="scopeType"
              checked={!allEntities}
              onChange={() => setAllEntities(false)}
              className="text-primary focus:ring-primary size-4"
            />
            <div>
              <span className="text-xs font-semibold block">Scoped Entities Only</span>
              <span className="text-[11px] text-muted-foreground block">Only granted access to projects explicitly tagged with the selected entities.</span>
            </div>
          </label>

          {!allEntities && (
            <div className="mt-3 pl-6 pt-2 border-t border-border/60 space-y-2">
              <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground block">
                Assign Allowed Entities:
              </span>
              {entities.length === 0 ? (
                <div className="text-xs text-muted-foreground italic py-1">
                  No separate entities created yet. Go to Settings → Team → Entities to create your fund / portfolio entities.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {entities.map((ent) => {
                    const isChecked = selectedEntities.includes(ent.id);
                    return (
                      <label
                        key={ent.id}
                        className={`flex items-center justify-between p-2.5 rounded-xl border text-xs cursor-pointer transition ${
                          isChecked
                            ? "border-primary bg-primary/5 text-foreground font-medium"
                            : "border-border bg-card text-muted-foreground hover:bg-muted/30"
                        }`}
                      >
                        <span className="flex items-center gap-2 truncate">
                          <Building2 className="size-3.5 text-muted-foreground shrink-0" />
                          <span className="truncate">{ent.name}</span>
                          <span className="text-[10px] font-mono text-muted-foreground">({ent.code})</span>
                        </span>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedEntities([...selectedEntities, ent.id]);
                            } else {
                              setSelectedEntities(selectedEntities.filter((x) => x !== ent.id));
                            }
                          }}
                          className="rounded border-border text-primary size-4 ml-2 shrink-0"
                        />
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {role !== "limited" && (
      <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-border/60">
          <h3 className="font-display font-bold text-sm">Fine-tune access</h3>
          <p className="text-xs text-muted-foreground mt-1">
            The role above sets standard permissions. Expand below only if this person requires customized overrides.
          </p>
        </div>
        {PERMISSION_GROUPS.map((g) => {
          const isOpen = open === g.label;
          const on = g.items.filter((i) => perms[i.key]).length;
          return (
            <div key={g.label} className="border-b border-border/60 last:border-0">
              <button
                onClick={() => setOpen(isOpen ? null : g.label)}
                className="w-full flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-muted/40 transition"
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
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          disabled={!dirty || busy}
          onClick={save}
          className="px-4 py-2.5 rounded-lg bg-primary text-primary-foreground text-xs font-display font-bold uppercase tracking-wider disabled:opacity-40 shadow-sm"
        >
          {busy ? "Saving…" : "Save changes"}
        </button>
        {member.status === "active" ? (
          <button onClick={() => setStatus("disabled")} className="px-4 py-2.5 rounded-lg border border-border text-xs font-medium hover:bg-muted">
            Pause access
          </button>
        ) : member.status === "disabled" ? (
          <button onClick={() => setStatus("active")} className="px-4 py-2.5 rounded-lg border border-border text-xs font-medium hover:bg-muted">
            Restore access
          </button>
        ) : null}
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
    <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-md border ${s.cls}`}>
      <Icon className="size-3" /> {s.label}
    </span>
  );
}

function InviteModal({
  companyId, companyName, onClose, onCreated,
}: { companyId: string; companyName: string; onClose: () => void; onCreated: () => void }) {
  const inviteFn = useServerFn(inviteTeamMember);
  const { entities = [] } = useCompanyEntities(companyId);

  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<CompanyRole>("gc");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [scopeAll, setScopeAll] = useState(true);
  const [selectedEntities, setSelectedEntities] = useState<string[]>([]);
  const [sentResult, setSentResult] = useState<{ inviteLink: string; email: string; emailSent?: boolean } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      return toast.error("Enter a valid work email address");
    }

    setBusy(true);
    try {
      const allowedEntities = scopeAll ? ["*"] : selectedEntities;
      const res = await inviteFn({
        data: {
          companyId,
          email: trimmed,
          role: role as any,
          displayName: name.trim() || undefined,
          message: message.trim() || undefined,
          origin: window.location.origin,
          allowedEntities,
        },
      });

      toast.success(`Invitation created for ${trimmed}!`);
      setSentResult({
        inviteLink: res.inviteLink,
        email: trimmed,
        emailSent: res.emailSent,
      });
      onCreated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send the invitation");
    } finally {
      setBusy(false);
    }
  };

  const copyLink = () => {
    if (!sentResult?.inviteLink) return;
    navigator.clipboard.writeText(sentResult.inviteLink);
    toast.success("Invitation link copied to clipboard!");
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 backdrop-blur-sm p-4 animate-in fade-in" onClick={onClose}>
      <div
        className="w-full max-w-lg bg-card border border-border rounded-2xl shadow-2xl p-6 space-y-5 animate-in zoom-in-95"
        onClick={(e) => e.stopPropagation()}
      >
        {sentResult ? (
          /* ================= SUCCESS STATE ================= */
          <div className="text-center space-y-4 py-2">
            <div className="size-14 rounded-full bg-emerald-500/15 text-emerald-600 grid place-items-center mx-auto">
              <CheckCircle2 className="size-8" />
            </div>

            <div className="space-y-1">
              <h3 className="font-display font-bold text-xl">Invitation Ready!</h3>
              <p className="text-sm text-muted-foreground">
                We've generated an invitation for <strong>{sentResult.email}</strong> to join <strong>{companyName}</strong>.
              </p>
            </div>

            <div className="bg-muted/40 border border-border rounded-xl p-3.5 text-left space-y-2">
              <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground block">
                Direct Invitation Link
              </span>
              <div className="flex gap-2">
                <input
                  readOnly
                  value={sentResult.inviteLink}
                  className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-mono text-muted-foreground select-all"
                />
                <button
                  type="button"
                  onClick={copyLink}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-semibold shrink-0"
                >
                  <Copy className="size-3.5" /> Copy Link
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Copy this link and share it directly with your team member via Slack, WhatsApp, SMS, or email.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setSentResult(null);
                  setEmail("");
                  setName("");
                  setMessage("");
                }}
                className="px-4 py-2 rounded-lg border border-border text-xs font-medium hover:bg-muted"
              >
                Invite Another
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-display font-bold uppercase tracking-wider"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          /* ================= FORM STATE ================= */
          <form onSubmit={submit} className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-xl">Invite a team member</h3>
                <p className="text-xs text-muted-foreground mt-1">
                  They will join <strong>{companyName}</strong> with access to active projects and deals.
                </p>
              </div>
              <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground">
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-3">
              <label className="block">
                <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                  Work email <span className="text-destructive">*</span>
                </span>
                <input
                  autoFocus
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="colleague@company.com"
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </label>

              <label className="block">
                <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                  Full Name (Optional)
                </span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="First and last name"
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </label>

              {/* Role Selection Cards */}
              <div>
                <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground block mb-1.5">
                  Select Role
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {ASSIGNABLE_ROLES.map((r) => {
                    const Icon = ROLE_ICON[r];
                    const selected = role === r;
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setRole(r)}
                        className={`p-3 rounded-xl border text-left transition flex flex-col justify-between ${
                          selected
                            ? "border-primary bg-primary/5 ring-2 ring-primary/10"
                            : "border-border bg-card hover:bg-muted/40"
                        }`}
                      >
                        <div className="flex items-center gap-2 mb-1">
                          <Icon className={`size-4 ${selected ? "text-primary" : "text-muted-foreground"}`} />
                          <span className="font-display font-bold text-xs">{ROLE_LABEL[r]}</span>
                        </div>
                        <p className="text-[11px] text-muted-foreground leading-snug line-clamp-2">
                          {ROLE_DESC[r]}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Task X2: Entity Portfolio Scope */}
              <div className="bg-muted/30 border border-border/80 rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center gap-1.5">
                  <FolderKanban className="size-3.5 text-primary" />
                  <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground font-semibold">
                    Entity Portfolio Scope
                  </span>
                </div>
                <div className="flex items-center gap-4 text-xs">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="inviteScope"
                      checked={scopeAll}
                      onChange={() => setScopeAll(true)}
                      className="text-primary size-3.5"
                    />
                    <span>All Entities (Company-wide)</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="inviteScope"
                      checked={!scopeAll}
                      onChange={() => setScopeAll(false)}
                      className="text-primary size-3.5"
                    />
                    <span>Specific Entity Only</span>
                  </label>
                </div>
                {!scopeAll && (
                  <div className="pt-2 border-t border-border/60">
                    {entities.length === 0 ? (
                      <p className="text-[11px] text-muted-foreground italic">
                        No secondary entities defined yet. Add entities below in Settings → Team.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-32 overflow-y-auto">
                        {entities.map((ent) => {
                          const checked = selectedEntities.includes(ent.id);
                          return (
                            <label
                              key={ent.id}
                              className={`flex items-center justify-between p-2 rounded-lg border text-xs cursor-pointer ${
                                checked ? "border-primary bg-primary/5 font-medium" : "border-border bg-background"
                              }`}
                            >
                              <span className="truncate">{ent.name}</span>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) setSelectedEntities([...selectedEntities, ent.id]);
                                  else setSelectedEntities(selectedEntities.filter((x) => x !== ent.id));
                                }}
                                className="rounded border-border text-primary size-3.5 ml-2"
                              />
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <label className="block">
                <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                  Personal Message (Optional)
                </span>
                <textarea
                  rows={2}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="e.g. Welcome to the team! Here is access to our active estimates."
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 resize-none"
                />
              </label>
            </div>

            <div className="flex justify-between items-center pt-2">
              <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                <ShieldCheck className="size-3.5 text-primary" />
                They will receive an invitation email &amp; direct link.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border border-border text-xs font-medium hover:bg-muted"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-display font-bold uppercase tracking-wider disabled:opacity-40 shadow-sm"
                >
                  {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                  {busy ? "Sending…" : "Send Invitation"}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/**
 * Task X2: Operating Entities & Portfolio Partitioning Card
 * Enforces segregation between funds and personal portfolios.
 */
function CompanyEntitiesCard({ companyId }: { companyId: string }) {
  const { entities = [], isLoading, refetch } = useCompanyEntities(companyId);
  const createEntityMutation = useCreateCompanyEntity();
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [type, setType] = useState<"personal" | "fund" | "joint_venture" | "operations">("fund");
  const [saving, setSaving] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !code.trim()) {
      return toast.error("Please provide both entity name and code");
    }
    setSaving(true);
    try {
      await createEntityMutation.mutateAsync({
        companyId,
        name: name.trim(),
        code: code.trim().toUpperCase(),
        entityType: type,
      });
      toast.success(`Entity "${name}" created successfully`);
      setName("");
      setCode("");
      setShowAdd(false);
      refetch();
    } catch (err: any) {
      toast.error(err?.message || "Failed to create entity");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-card border border-border rounded-2xl shadow-sm p-5 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Building2 className="size-4 text-primary" />
            <h3 className="font-display font-bold text-base">Operating Entities &amp; Funds</h3>
          </div>
          <p className="text-xs text-muted-foreground mt-1 max-w-2xl leading-relaxed">
            Per-entity data scoping enforces strict isolation between fund investments and personal holdings.
            Projects and financial roll-ups are partitioned server-side so capital partners and lenders never see unassociated entities.
          </p>
        </div>
        <button
          onClick={() => setShowAdd(!showAdd)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold shrink-0 transition"
        >
          <Plus className="size-3.5" /> {showAdd ? "Cancel" : "Add Entity"}
        </button>
      </div>

      {showAdd && (
        <form onSubmit={handleCreate} className="bg-muted/30 border border-border/80 rounded-xl p-4 space-y-3 animate-in fade-in">
          <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground block font-semibold">
            New Operating Entity / Fund
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block">
              <span className="text-xs text-muted-foreground">Entity Name</span>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Horizon Opportunity Fund I, LP"
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs"
              />
            </label>
            <label className="block">
              <span className="text-xs text-muted-foreground">Entity Code</span>
              <input
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="e.g. FUND-1"
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-mono uppercase"
              />
            </label>
            <label className="block">
              <span className="text-xs text-muted-foreground">Entity Type</span>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as any)}
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs"
              >
                <option value="fund">Opportunity / Investment Fund</option>
                <option value="personal">Personal Portfolio / Family Office</option>
                <option value="joint_venture">Joint Venture (JV)</option>
                <option value="operations">General Operations / GC</option>
              </select>
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-3 py-1.5 rounded-lg border border-border text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-bold font-display uppercase tracking-wider disabled:opacity-40"
            >
              {saving ? "Creating…" : "Save Entity"}
            </button>
          </div>
        </form>
      )}

      {isLoading ? (
        <div className="text-xs text-muted-foreground py-2">Loading entities…</div>
      ) : entities.length === 0 ? (
        <div className="text-xs text-muted-foreground italic py-2">
          No secondary entities created yet. Operating on primary company scope.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {entities.map((ent) => (
            <div key={ent.id} className="border border-border/80 bg-background/60 rounded-xl p-3.5 space-y-1.5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="font-display font-bold text-xs truncate">{ent.name}</span>
                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary uppercase">
                  {ent.code}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span className="capitalize">{ent.entity_type?.replace("_", " ") || "Entity"}</span>
                <span className="text-[10px] font-mono">
                  {ent.created_at ? new Date(ent.created_at).toLocaleDateString() : ""}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
