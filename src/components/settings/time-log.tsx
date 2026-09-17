import { useMemo, useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Plus, Clock, Trash2 } from "lucide-react";
import { confirm } from "@/components/confirm-dialog";
import { EmptyState, Field } from "./shared";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { useTimeCompany } from "@/hooks/use-time-company";
import { useActivities } from "./time-activities";
import { effectiveRates, entryTotals, num, usd } from "@/lib/time-tracking";
import {
  getTimeEntries,
  saveTimeEntry,
  deleteTimeEntry,
} from "@/lib/time-tracking.functions";

type Entry = {
  id: string;
  entry_date: string;
  person_name: string;
  hours: number;
  notes: string | null;
  cost_rate: number;
  markup_pct: number;
  cost_amount: number;
  billable_amount: number;
  billable: boolean;
  activity_id: string | null;
  project_id: string | null;
};

const today = () => new Date().toISOString().slice(0, 10);

export function TimeLogTab() {
  const qc = useQueryClient();
  const { data: ctx, isLoading: isCompanyLoading } = useTimeCompany();
  const companyId = ctx?.company?.id;
  const { data: activityData } = useActivities(companyId);
  const [open, setOpen] = useState(false);
  const [personFilter, setPersonFilter] = useState("all");

  const fetchEntriesFn = useServerFn(getTimeEntries);
  const deleteEntryFn = useServerFn(deleteTimeEntry);

  const { data: projects = [] } = useQuery({
    queryKey: ["time-projects", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data } = await supabase.from("projects").select("id, name").order("name");
      return data ?? [];
    },
  });

  const { data: entries = [], isLoading } = useQuery({
    queryKey: ["time-entries", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      try {
        const res = await fetchEntriesFn({ data: { companyId } });
        if (res?.entries) {
          return res.entries as Entry[];
        }
      } catch (err) {
        console.warn("[TimeLogTab] Server function fallback to client query:", err);
      }

      const { data, error } = await supabase
        .from("time_entries")
        .select("*")
        .eq("company_id", companyId!)
        .order("entry_date", { ascending: false })
        .limit(300);
      if (error) throw error;
      return (data ?? []) as Entry[];
    },
  });

  const visible = useMemo(
    () => (personFilter === "all" ? entries : entries.filter((e) => e.person_name === personFilter)),
    [entries, personFilter],
  );

  const totals = visible.reduce(
    (acc, e) => ({
      hours: acc.hours + num(e.hours),
      cost: acc.cost + num(e.cost_amount),
      billable: acc.billable + num(e.billable_amount),
    }),
    { hours: 0, cost: 0, billable: 0 },
  );

  const projectName = (id: string | null) => projects.find((p) => p.id === id)?.name ?? "—";
  const activityName = (id: string | null) =>
    (activityData?.activities ?? []).find((a) => a.id === id)?.name ?? "—";

  const remove = async (e: Entry) => {
    const ok = await confirm({
      title: "Delete this time entry?",
      description: `${e.hours} hours logged by ${e.person_name} on ${e.entry_date}.`,
      confirmLabel: "Delete entry",
      destructive: true,
    });
    if (!ok) return;

    try {
      await deleteEntryFn({ data: { id: e.id, companyId } });
    } catch {
      const { error } = await supabase.from("time_entries").delete().eq("id", e.id);
      if (error) return toast.error(error.message);
    }
    void qc.invalidateQueries({ queryKey: ["time-entries"] });
    toast.success("Time entry deleted");
  };

  // While company is loading, show animated skeletons instead of flashing "Set up company first"
  if (isCompanyLoading) {
    return (
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <div className="h-9 w-48 bg-muted/40 animate-pulse rounded-lg" />
          <div className="h-9 w-28 bg-muted/40 animate-pulse rounded-lg" />
        </div>
        <div className="grid grid-cols-3 gap-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-20 rounded-xl bg-muted/30 animate-pulse" />
          ))}
        </div>
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-14 rounded-xl bg-muted/30 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (!companyId) {
    return (
      <EmptyState
        icon={Clock}
        title="Set up your company first"
        body="Once your company profile exists, your team can log hours against activities and projects."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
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
        <button
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-3.5 h-9 text-sm font-semibold hover:opacity-90"
        >
          <Plus className="size-4" /> Log Time
        </button>
      </div>

      {visible.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Hours", value: `${totals.hours.toFixed(1)}` },
            { label: "Cost", value: usd(totals.cost) },
            { label: "Billable", value: usd(totals.billable) },
          ].map((s) => (
            <div key={s.label} className="rounded-xl border border-border bg-card p-3">
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">{s.label}</div>
              <div className="text-lg font-display font-bold mt-1">{s.value}</div>
            </div>
          ))}
        </div>
      )}

      {isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => <div key={i} className="h-12 rounded-xl bg-muted/40 animate-pulse" />)}
        </div>
      ) : !visible.length ? (
        <EmptyState
          icon={Clock}
          title="No time logged yet"
          body="Log hours against an activity and project to build cost and billing history."
          action={
            <button
              onClick={() => setOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-4 h-9 text-sm font-semibold hover:opacity-90"
            >
              <Plus className="size-4" /> Log Time
            </button>
          }
        />
      ) : (
        <div className="border border-border rounded-2xl overflow-x-auto bg-card">
          <table className="w-full text-sm min-w-[720px]">
            <thead>
              <tr className="border-b border-border/60 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                <th className="text-left px-4 py-3">Date</th>
                <th className="text-left px-4 py-3">Person</th>
                <th className="text-left px-4 py-3">Activity</th>
                <th className="text-left px-4 py-3">Project</th>
                <th className="text-right px-4 py-3">Hours</th>
                <th className="text-right px-4 py-3">Cost</th>
                <th className="text-right px-4 py-3">Billable</th>
                <th className="px-2" />
              </tr>
            </thead>
            <tbody>
              {visible.map((e) => (
                <tr key={e.id} className="border-b border-border/40 last:border-0 hover:bg-muted/20">
                  <td className="px-4 py-3 whitespace-nowrap">{e.entry_date}</td>
                  <td className="px-4 py-3">{e.person_name}</td>
                  <td className="px-4 py-3">
                    <div>{activityName(e.activity_id)}</div>
                    {e.notes && <div className="text-xs text-muted-foreground">{e.notes}</div>}
                  </td>
                  <td className="px-4 py-3">{projectName(e.project_id)}</td>
                  <td className="px-4 py-3 text-right">{num(e.hours).toFixed(2)}</td>
                  <td className="px-4 py-3 text-right">{usd(e.cost_amount)}</td>
                  <td className="px-4 py-3 text-right font-semibold">
                    {e.billable ? usd(e.billable_amount) : "—"}
                  </td>
                  <td className="px-2">
                    <button
                      onClick={() => void remove(e)}
                      className="p-1.5 rounded hover:bg-muted text-destructive"
                      aria-label="Delete entry"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {open && <LogTimeDialog projects={projects} onClose={() => setOpen(false)} />}
    </div>
  );
}

function LogTimeDialog({
  projects, onClose,
}: {
  projects: Array<{ id: string; name: string }>;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { data: ctx } = useTimeCompany();
  const { data: activityData } = useActivities(ctx?.company?.id);
  const activities = activityData?.activities ?? [];
  const members = activityData?.members ?? [];

  const saveEntryFn = useServerFn(saveTimeEntry);

  const [person, setPerson] = useState(ctx?.people?.[0]?.name || ctx?.user?.email || "");
  const [activityId, setActivityId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [date, setDate] = useState(today());
  const [hours, setHours] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!person && ctx?.people?.[0]?.name) {
      setPerson(ctx.people[0].name);
    }
  }, [ctx, person]);

  const activity = activities.find((a) => a.id === activityId);
  const override = members.find((m) => m.activity_id === activityId && m.display_name === person);
  const rates = activity ? effectiveRates(activity, override) : { costRate: 0, markupPct: 0, billableRate: 0 };
  const totals = entryTotals(hours, rates.costRate, rates.markupPct);

  const save = async () => {
    if (!person) return toast.error("Choose who logged the time");
    if (!activity) return toast.error("Choose an activity");
    if (num(hours) <= 0) return toast.error("Enter the hours worked");
    setSaving(true);
    try {
      const p = (ctx?.people ?? []).find((x) => x.name === person);

      try {
        await saveEntryFn({
          data: {
            companyId: ctx?.company?.id,
            activity_id: activity.id,
            project_id: projectId || null,
            member_id: p?.memberId || null,
            person_name: person,
            entry_date: date,
            hours: totals.hours,
            notes: notes.trim() || null,
            cost_rate: rates.costRate,
            markup_pct: rates.markupPct,
            billable: activity.billable,
          },
        });
      } catch (srvErr) {
        console.warn("[LogTimeDialog] Server fn save failed, attempting client fallback:", srvErr);
        const { error } = await supabase.from("time_entries").insert({
          company_id: ctx!.company!.id,
          owner_id: ctx!.company!.owner_id || ctx!.user.id,
          activity_id: activity.id,
          project_id: projectId || null,
          member_id: p?.memberId ?? null,
          user_id: p?.userId ?? null,
          person_name: person,
          entry_date: date,
          hours: totals.hours,
          notes: notes.trim() || null,
          cost_rate: rates.costRate,
          markup_pct: rates.markupPct,
          cost_amount: totals.cost_amount,
          billable_amount: activity.billable ? totals.billable_amount : 0,
          billable: activity.billable,
        } as never);
        if (error) throw error;
      }

      void qc.invalidateQueries({ queryKey: ["time-entries"] });
      toast.success("Time logged successfully");
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not log the time");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">Log Time</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <Field label="Team member">
            <Select value={person} onValueChange={setPerson}>
              <SelectTrigger><SelectValue placeholder="Choose a person" /></SelectTrigger>
              <SelectContent>
                {(ctx?.people ?? []).map((p) => (
                  <SelectItem key={p.name} value={p.name}>{p.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field label="Activity">
            <Select value={activityId} onValueChange={setActivityId}>
              <SelectTrigger>
                <SelectValue placeholder={activities.length ? "Choose an activity" : "Create an activity first"} />
              </SelectTrigger>
              <SelectContent>
                {activities.map((a) => (
                  <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field label="Project" hint="Optional">
            <Select value={projectId} onValueChange={setProjectId}>
              <SelectTrigger><SelectValue placeholder="No project" /></SelectTrigger>
              <SelectContent>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <div className="grid grid-cols-2 gap-4">
            <Field label="Date">
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Hours">
              <Input inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} placeholder="0.0" />
            </Field>
          </div>

          <Field label="Notes" hint="What was worked on">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="Optional" />
          </Field>

          <div className="rounded-xl border border-border bg-muted/20 p-3 text-sm flex justify-between">
            <span className="text-muted-foreground">Cost {usd(totals.cost_amount)}</span>
            <span className="font-semibold">
              Billable {activity?.billable ? usd(totals.billable_amount) : "not billable"}
            </span>
          </div>
        </div>

        <DialogFooter>
          <button onClick={onClose} className="px-4 h-9 rounded-lg border border-border text-sm">Cancel</button>
          <button
            onClick={() => void save()}
            disabled={saving}
            className="px-4 h-9 rounded-lg bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-60"
          >
            {saving ? "Saving…" : "Log time"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
