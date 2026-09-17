import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Plus, Timer, ChevronDown, ChevronRight, Pencil, Trash2, Check, Info, X, Sparkles } from "lucide-react";
import { confirm } from "@/components/confirm-dialog";
import { EmptyState, Field } from "./shared";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { useTimeCompany } from "@/hooks/use-time-company";
import { billableRate, effectiveRates, num, usd } from "@/lib/time-tracking";
import {
  getTimeActivities,
  saveTimeActivity,
  deleteTimeActivity,
  seedStandardActivities,
} from "@/lib/time-tracking.functions";

export type Activity = {
  id: string;
  company_id: string;
  name: string;
  description: string | null;
  cost_code: string | null;
  cost_rate: number;
  markup_pct: number;
  taxable: boolean;
  billable: boolean;
};

export type ActivityMember = {
  id: string;
  activity_id: string;
  member_id: string | null;
  user_id: string | null;
  display_name: string;
  cost_rate: number | null;
  markup_pct: number | null;
};

type MemberDraft = {
  key: string;
  memberId: string | null;
  userId: string | null;
  display_name: string;
  cost_rate: string;
  markup_pct: string;
};

export const ACTIVITIES_KEY = ["time-activities"];

export function useActivities(companyId?: string) {
  const fetchActivitiesFn = useServerFn(getTimeActivities);

  return useQuery({
    queryKey: [...ACTIVITIES_KEY, companyId],
    enabled: !!companyId,
    queryFn: async () => {
      try {
        const res = await fetchActivitiesFn({ data: { companyId } });
        if (res?.activities) {
          return { activities: res.activities as Activity[], members: res.members as ActivityMember[] };
        }
      } catch (err) {
        console.warn("[useActivities] Server fn fallback to direct query:", err);
      }

      const { data: activities, error } = await supabase
        .from("time_activities")
        .select("*")
        .eq("company_id", companyId!)
        .order("name");
      if (error) throw error;
      const ids = (activities ?? []).map((a) => a.id);
      let members: ActivityMember[] = [];
      if (ids.length) {
        const { data: rows } = await supabase
          .from("time_activity_members").select("*").in("activity_id", ids);
        members = (rows ?? []) as ActivityMember[];
      }
      return { activities: (activities ?? []) as Activity[], members };
    },
  });
}

export function TimeActivitiesTab() {
  const qc = useQueryClient();
  const { data: ctx, isLoading: isCompanyLoading } = useTimeCompany();
  const companyId = ctx?.company?.id;
  const { data, isLoading } = useActivities(companyId);
  const [dialogFor, setDialogFor] = useState<Activity | "new" | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [personFilter, setPersonFilter] = useState("all");
  const [seeding, setSeeding] = useState(false);

  const deleteActivityFn = useServerFn(deleteTimeActivity);
  const seedFn = useServerFn(seedStandardActivities);

  const activities = data?.activities ?? [];
  const members = data?.members ?? [];

  const visible = useMemo(() => {
    if (personFilter === "all") return activities;
    const ids = new Set(members.filter((m) => m.display_name === personFilter).map((m) => m.activity_id));
    return activities.filter((a) => ids.has(a.id));
  }, [activities, members, personFilter]);

  const remove = async (a: Activity) => {
    const ok = await confirm({
      title: `Delete "${a.name}"?`,
      description: "Time already logged against this activity is kept, but it will no longer be selectable.",
      confirmLabel: "Delete activity",
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteActivityFn({ data: { id: a.id, companyId } });
    } catch {
      const { error } = await supabase.from("time_activities").delete().eq("id", a.id);
      if (error) return toast.error(error.message);
    }
    void qc.invalidateQueries({ queryKey: ACTIVITIES_KEY });
    toast.success("Activity deleted");
  };

  const handleSeedStandard = async () => {
    setSeeding(true);
    try {
      await seedFn();
      void qc.invalidateQueries({ queryKey: ACTIVITIES_KEY });
      toast.success("Standard construction activities added successfully");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to seed activities");
    } finally {
      setSeeding(false);
    }
  };

  // While company is loading, show animated skeletons instead of flashing "Set up company first"
  if (isCompanyLoading) {
    return (
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <div className="h-9 w-48 bg-muted/40 animate-pulse rounded-lg" />
          <div className="h-9 w-32 bg-muted/40 animate-pulse rounded-lg" />
        </div>
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-16 rounded-2xl bg-muted/30 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (!companyId) {
    return (
      <EmptyState
        icon={Timer}
        title="Set up your company first"
        body="Add your company profile and we'll turn on activities, rates and time logging for your team."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <Select value={personFilter} onValueChange={setPersonFilter}>
          <SelectTrigger className="h-9 w-[210px] text-sm">
            <SelectValue placeholder="Team members: All" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Team members: All</SelectItem>
            {(ctx?.people ?? []).map((p) => (
              <SelectItem key={p.name} value={p.name}>{p.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="flex items-center gap-2">
          {activities.length > 0 && (
            <button
              onClick={() => void handleSeedStandard()}
              disabled={seeding}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 h-9 text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors disabled:opacity-50"
              title="Add standard trade activities (Carpentry, Electrical, Plumbing, etc.)"
            >
              <Sparkles className="size-3.5 text-primary" /> {seeding ? "Adding…" : "Add Standard Trades"}
            </button>
          )}
          <button
            onClick={() => setDialogFor("new")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-3.5 h-9 text-sm font-semibold hover:opacity-90"
          >
            <Plus className="size-4" /> Create New
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => <div key={i} className="h-14 rounded-xl bg-muted/40 animate-pulse" />)}
        </div>
      ) : !visible.length ? (
        <EmptyState
          icon={Timer}
          title="Start creating activities"
          body="Create activities to track costs, markup, and billing across your projects, or populate standard construction trades in one click."
          action={
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                onClick={() => setDialogFor("new")}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-4 h-9 text-sm font-semibold hover:opacity-90"
              >
                <Plus className="size-4" /> Add Activity
              </button>
              <button
                onClick={() => void handleSeedStandard()}
                disabled={seeding}
                className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/10 text-primary px-4 h-9 text-sm font-semibold hover:bg-primary/15 transition-colors disabled:opacity-50"
              >
                <Sparkles className="size-4" /> {seeding ? "Adding trades…" : "Add Standard Construction Activities"}
              </button>
            </div>
          }
        />
      ) : (
        <div className="border border-border rounded-2xl overflow-hidden bg-card">
          <div className="hidden md:grid grid-cols-[1fr_120px_100px_130px_90px_90px_80px] gap-2 px-4 py-3 border-b border-border/60 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
            <span>Name</span><span className="text-right">Cost rate</span><span className="text-right">Markup %</span>
            <span className="text-right">Billable rate</span><span className="text-center">Taxable</span>
            <span className="text-center">Billable</span><span />
          </div>
          {visible.map((a) => {
            const rows = members.filter((m) => m.activity_id === a.id);
            const open = !!expanded[a.id];
            return (
              <div key={a.id} className="border-b border-border/50 last:border-0">
                <div className="grid md:grid-cols-[1fr_120px_100px_130px_90px_90px_80px] gap-2 px-4 py-3 items-center hover:bg-muted/20">
                  <div className="flex items-start gap-2 min-w-0">
                    {rows.length > 0 ? (
                      <button
                        onClick={() => setExpanded((e) => ({ ...e, [a.id]: !open }))}
                        className="mt-0.5 text-muted-foreground hover:text-foreground"
                        aria-label={open ? "Hide team rates" : "Show team rates"}
                      >
                        {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                      </button>
                    ) : <span className="w-4" />}
                    <div className="min-w-0">
                      <div className="font-semibold text-sm truncate">{a.name}</div>
                      {a.description && (
                        <div className="text-xs text-muted-foreground truncate">{a.description}</div>
                      )}
                      {a.cost_code && (
                        <div className="text-[10px] font-mono uppercase text-muted-foreground mt-0.5">
                          {a.cost_code}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="text-sm md:text-right">{usd(a.cost_rate)}</div>
                  <div className="text-sm md:text-right">{num(a.markup_pct)}%</div>
                  <div className="text-sm md:text-right font-semibold">
                    {usd(billableRate(a.cost_rate, a.markup_pct))}
                  </div>
                  <div className="md:text-center">{a.taxable && <Check className="size-4 inline text-primary" />}</div>
                  <div className="md:text-center">{a.billable && <Check className="size-4 inline text-primary" />}</div>
                  <div className="flex md:justify-end gap-1">
                    <button onClick={() => setDialogFor(a)} className="p-1.5 rounded hover:bg-muted" aria-label="Edit">
                      <Pencil className="size-3.5" />
                    </button>
                    <button onClick={() => void remove(a)} className="p-1.5 rounded hover:bg-muted text-destructive" aria-label="Delete">
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>

                {open && rows.map((m) => {
                  const r = effectiveRates(a, m);
                  return (
                    <div
                      key={m.id}
                      className="grid md:grid-cols-[1fr_120px_100px_130px_90px_90px_80px] gap-2 px-4 py-2.5 items-center bg-muted/10 text-sm"
                    >
                      <div className="pl-6 truncate text-muted-foreground">{m.display_name}</div>
                      <div className="md:text-right">{usd(r.costRate)}</div>
                      <div className="md:text-right">{r.markupPct}%</div>
                      <div className="md:text-right">{usd(r.billableRate)}</div>
                      <div /><div /><div />
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      {dialogFor && (
        <ActivityDialog
          companyId={companyId}
          ownerId={ctx!.user.id}
          activity={dialogFor === "new" ? null : dialogFor}
          existingMembers={dialogFor === "new" ? [] : members.filter((m) => m.activity_id === dialogFor.id)}
          onClose={() => setDialogFor(null)}
        />
      )}
    </div>
  );
}

function ActivityDialog({
  companyId, ownerId, activity, existingMembers, onClose,
}: {
  companyId: string;
  ownerId: string;
  activity: Activity | null;
  existingMembers: ActivityMember[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { data: ctx } = useTimeCompany();
  const saveActivityFn = useServerFn(saveTimeActivity);

  const [name, setName] = useState(activity?.name ?? "");
  const [description, setDescription] = useState(activity?.description ?? "");
  const [costCode, setCostCode] = useState(activity?.cost_code ?? "");
  const [costRate, setCostRate] = useState(String(activity?.cost_rate ?? ""));
  const [markup, setMarkup] = useState(String(activity?.markup_pct ?? "0"));
  const [taxable, setTaxable] = useState(activity?.taxable ?? false);
  const [billable, setBillable] = useState(activity?.billable ?? true);
  const [saving, setSaving] = useState(false);
  const [people, setPeople] = useState<MemberDraft[]>(
    existingMembers.map((m) => ({
      key: m.id,
      memberId: m.member_id,
      userId: m.user_id,
      display_name: m.display_name,
      cost_rate: m.cost_rate == null ? "" : String(m.cost_rate),
      markup_pct: m.markup_pct == null ? "" : String(m.markup_pct),
    })),
  );

  const rate = billableRate(costRate, markup);
  const available = (ctx?.people ?? []).filter((p) => !people.some((d) => d.display_name === p.name));

  const addPerson = (personName: string) => {
    const p = (ctx?.people ?? []).find((x) => x.name === personName);
    if (!p) return;
    setPeople((cur) => [
      ...cur,
      { key: `new-${personName}`, memberId: p.memberId, userId: p.userId, display_name: p.name, cost_rate: "", markup_pct: "" },
    ]);
  };

  const save = async () => {
    if (!name.trim()) return toast.error("Give the activity a name");
    setSaving(true);
    try {
      const payloadMembers = people.map((p) => ({
        memberId: p.memberId,
        userId: p.userId,
        display_name: p.display_name,
        cost_rate: p.cost_rate === "" ? null : num(p.cost_rate),
        markup_pct: p.markup_pct === "" ? null : num(p.markup_pct),
      }));

      try {
        await saveActivityFn({
          data: {
            id: activity?.id,
            companyId,
            name: name.trim(),
            description: description.trim() || null,
            cost_code: costCode.trim() || null,
            cost_rate: num(costRate),
            markup_pct: num(markup),
            taxable,
            billable,
            members: payloadMembers,
          },
        });
      } catch (srvErr) {
        console.warn("[ActivityDialog] Server fn save failed, attempting client fallback:", srvErr);
        // Fallback to client query
        const payload = {
          company_id: companyId,
          owner_id: ownerId,
          name: name.trim(),
          description: description.trim() || null,
          cost_code: costCode.trim() || null,
          cost_rate: num(costRate),
          markup_pct: num(markup),
          taxable,
          billable,
        };
        let activityId = activity?.id;
        if (activityId) {
          const { error } = await supabase.from("time_activities").update(payload as never).eq("id", activityId);
          if (error) throw error;
        } else {
          const { data, error } = await supabase
            .from("time_activities").insert(payload as never).select("id").single();
          if (error) throw error;
          activityId = data.id;
        }

        await supabase.from("time_activity_members").delete().eq("activity_id", activityId!);
        if (payloadMembers.length) {
          const { error } = await supabase.from("time_activity_members").insert(
            payloadMembers.map((p) => ({
              activity_id: activityId!,
              company_id: companyId,
              member_id: p.memberId,
              user_id: p.userId,
              display_name: p.display_name,
              cost_rate: p.cost_rate,
              markup_pct: p.markup_pct,
            })) as never,
          );
          if (error) throw error;
        }
      }

      void qc.invalidateQueries({ queryKey: ACTIVITIES_KEY });
      toast.success(activity ? "Activity updated" : "Activity created successfully");
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the activity");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">
            {activity ? "Edit Activity" : "Create New Activity"}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <Field label="Activity name">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Enter activity name" />
          </Field>
          <Field label="Description">
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Enter description"
              rows={3}
            />
          </Field>
          <Field label="Cost code">
            <Input value={costCode} onChange={(e) => setCostCode(e.target.value)} placeholder="Optional cost code" />
          </Field>

          <div className="grid grid-cols-2 gap-4 items-start">
            <Field label="Default cost rate" hint="Per hour">
              <Input
                inputMode="decimal"
                value={costRate}
                onChange={(e) => setCostRate(e.target.value)}
                placeholder="0.00"
              />
            </Field>
            <div className="flex flex-col gap-3 pt-6">
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={taxable} onCheckedChange={setTaxable} /> Taxable
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={billable} onCheckedChange={setBillable} /> Billable
              </label>
            </div>
          </div>

          <p className="text-xs text-muted-foreground flex items-center gap-1.5">
            <Info className="size-3.5 shrink-0" /> You can adjust rates by team member below.
          </p>

          <Field label="Markup %">
            <Input inputMode="decimal" value={markup} onChange={(e) => setMarkup(e.target.value)} placeholder="0" />
          </Field>

          <div>
            <div className="text-sm font-semibold mb-2">Team members</div>
            <div className="space-y-2">
              {people.map((p, i) => (
                <div key={p.key} className="flex items-center gap-2 border border-border rounded-lg p-2">
                  <span className="flex-1 text-sm truncate">{p.display_name}</span>
                  <Input
                    className="w-24 h-8 text-sm"
                    inputMode="decimal"
                    placeholder={costRate || "0.00"}
                    value={p.cost_rate}
                    onChange={(e) =>
                      setPeople((cur) => cur.map((x, xi) => (xi === i ? { ...x, cost_rate: e.target.value } : x)))
                    }
                  />
                  <Input
                    className="w-20 h-8 text-sm"
                    inputMode="decimal"
                    placeholder={`${markup || 0}%`}
                    value={p.markup_pct}
                    onChange={(e) =>
                      setPeople((cur) => cur.map((x, xi) => (xi === i ? { ...x, markup_pct: e.target.value } : x)))
                    }
                  />
                  <button
                    onClick={() => setPeople((cur) => cur.filter((_, xi) => xi !== i))}
                    className="p-1 text-muted-foreground hover:text-destructive"
                    aria-label={`Remove ${p.display_name}`}
                  >
                    <X className="size-4" />
                  </button>
                </div>
              ))}

              <Select value="" onValueChange={addPerson}>
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue placeholder={available.length ? "Add a team member" : "Everyone is added"} />
                </SelectTrigger>
                <SelectContent>
                  {available.map((p) => (
                    <SelectItem key={p.name} value={p.name}>{p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        <DialogFooter className="items-center sm:justify-between gap-3">
          <div className="text-sm">
            <span className="text-muted-foreground">Billable rate:</span>{" "}
            <span className="font-semibold">{usd(rate)}</span>
            <span className="text-muted-foreground"> / hour</span>
          </div>
          <div className="flex gap-2">
            <button onClick={onClose} className="px-4 h-9 rounded-lg border border-border text-sm">Cancel</button>
            <button
              onClick={() => void save()}
              disabled={saving}
              className="px-4 h-9 rounded-lg bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-60"
            >
              {saving ? "Saving…" : activity ? "Save" : "Create"}
            </button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
