import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Trash2, X, Info } from "lucide-react";
import { PaneHeader, SectionCard, Field } from "./shared";
import { confirm } from "@/components/confirm-dialog";
import { useWorkCalendar, WORK_CALENDAR_KEY } from "@/hooks/use-work-calendar";
import { WEEKDAYS, type WorkdayException } from "@/lib/workdays";
import { usHolidays } from "@/lib/holidays";

const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  });

type Draft = { exception_date: string; end_date: string; label: string; kind: "closure" | "working_day" };

export function WorkdaysPane() {
  const qc = useQueryClient();
  const { data, isLoading } = useWorkCalendar();
  const [year, setYear] = useState(new Date().getFullYear());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);

  const companyId = data?.companyId ?? null;
  const workDays = data?.workDays ?? [];
  const exceptions = data?.exceptions ?? [];
  const invalidate = () => qc.invalidateQueries({ queryKey: WORK_CALENDAR_KEY });

  const holidays = useMemo(() => usHolidays(year), [year]);
  const observedByLabel = useMemo(() => {
    const m = new Map<string, WorkdayException>();
    for (const ex of exceptions) {
      if (ex.source === "builtin" && ex.exception_date.startsWith(String(year))) {
        m.set(ex.label, ex);
      }
    }
    return m;
  }, [exceptions, year]);

  const custom = useMemo(
    () => exceptions.filter((e) => e.source === "custom" && e.exception_date.startsWith(String(year))),
    [exceptions, year],
  );

  const observedCount = holidays.filter((h) => {
    const row = observedByLabel.get(h.label);
    return row ? row.is_observed : h.federal;
  }).length;

  const weekendsOn = workDays.includes(0) && workDays.includes(6);

  const saveWorkDays = async (next: number[]) => {
    if (!companyId) return;
    const sorted = [...new Set(next)].sort();
    const { error } = await supabase.from("companies").update({ work_days: sorted }).eq("id", companyId);
    if (error) return toast.error(error.message);
    invalidate();
  };

  const toggleDay = (value: number) => {
    const next = workDays.includes(value) ? workDays.filter((d) => d !== value) : [...workDays, value];
    if (next.length === 0) return toast.error("Pick at least one working day");
    saveWorkDays(next);
  };

  const toggleWeekends = () => {
    saveWorkDays(weekendsOn ? workDays.filter((d) => d !== 0 && d !== 6) : [...workDays, 0, 6]);
  };

  const toggleHoliday = async (label: string, date: string, nextObserved: boolean) => {
    if (!companyId) return;
    setBusy(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const existing = observedByLabel.get(label);
      if (existing) {
        const { error } = await supabase
          .from("company_workday_exceptions")
          .update({ is_observed: nextObserved, exception_date: date })
          .eq("id", existing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("company_workday_exceptions").insert({
          company_id: companyId,
          owner_id: user.id,
          exception_date: date,
          label,
          kind: "holiday",
          is_observed: nextObserved,
          source: "builtin",
        } as never);
        if (error) throw error;
      }
      invalidate();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Could not save that change");
    } finally { setBusy(false); }
  };

  const addException = async () => {
    if (!companyId || !draft) return;
    if (!draft.exception_date) return toast.error("Pick a date");
    if (!draft.label.trim()) return toast.error("Give it a name");
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { error } = await supabase.from("company_workday_exceptions").insert({
      company_id: companyId,
      owner_id: user.id,
      exception_date: draft.exception_date,
      end_date: draft.end_date || null,
      label: draft.label.trim(),
      kind: draft.kind,
      is_observed: true,
      source: "custom",
    } as never);
    if (error) return toast.error(error.message);
    setDraft(null);
    invalidate();
    toast.success("Exception added");
  };

  const removeException = async (id: string) => {
    const ok = await confirm({
      title: "Remove this exception?",
      description: "Schedules will treat that date as a normal working day again.",
      confirmLabel: "Remove",
      destructive: true,
    });
    if (!ok) return;
    const { error } = await supabase.from("company_workday_exceptions").delete().eq("id", id);
    if (error) return toast.error(error.message);
    invalidate();
  };

  if (isLoading) return <div className="text-sm text-muted-foreground p-6">Loading…</div>;

  return (
    <div className="space-y-6">
      <PaneHeader
        icon={CalendarDays}
        title="Workdays & Holidays"
        subtitle="Set the days your crews work and the days they don't. Build schedules skip everything you mark off here, so no task ever lands on a holiday or a day you're closed."
      />

      <SectionCard
        icon={CalendarDays}
        title="Work Week"
        description="Tap a day to switch it on or off. Most builders run Monday to Friday."
      >
        <div className="flex flex-wrap gap-2">
          {WEEKDAYS.map((d) => {
            const on = workDays.includes(d.value);
            return (
              <button
                key={d.value}
                onClick={() => toggleDay(d.value)}
                className={`px-4 py-2.5 rounded-xl text-sm font-display font-bold border transition min-w-[72px] ${
                  on
                    ? "bg-primary text-primary-foreground border-primary shadow-sm"
                    : "bg-background text-muted-foreground border-border hover:bg-accent/60"
                }`}
              >
                {d.short}
              </button>
            );
          })}
        </div>
        <label className="flex items-center gap-3 pt-1 cursor-pointer w-fit">
          <input
            type="checkbox"
            checked={weekendsOn}
            onChange={toggleWeekends}
            className="size-4 rounded border-border accent-[hsl(var(--primary))]"
          />
          <span className="text-sm text-foreground">Work weekends</span>
          <span className="text-xs text-muted-foreground">Turns Saturday and Sunday on together.</span>
        </label>
      </SectionCard>

      {/* Year picker */}
      <div className="flex items-center gap-3">
        <button
          onClick={() => setYear((y) => y - 1)}
          className="size-9 grid place-items-center rounded-lg border border-border hover:bg-accent/60"
          aria-label="Previous year"
        >
          <ChevronLeft className="size-4" />
        </button>
        <span className="font-display font-bold text-lg tabular-nums">{year}</span>
        <button
          onClick={() => setYear((y) => y + 1)}
          className="size-9 grid place-items-center rounded-lg border border-border hover:bg-accent/60"
          aria-label="Next year"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>

      <SectionCard
        icon={Plus}
        title="Other Exceptions"
        description="Company shutdowns, crew events, or a Saturday you're making up time."
        actions={
          <button
            onClick={() => setDraft({ exception_date: "", end_date: "", label: "", kind: "closure" })}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider shadow-sm"
          >
            <Plus className="size-3.5" /> Add Exception
          </button>
        }
      >
        {custom.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing added for {year}.</p>
        ) : (
          <ul className="divide-y divide-border/60">
            {custom.map((ex) => (
              <li key={ex.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">{ex.label}</p>
                  <p className="text-xs text-muted-foreground">
                    {longDate(ex.exception_date)}
                    {ex.end_date ? ` – ${longDate(ex.end_date)}` : ""}
                    {ex.kind === "working_day" ? " · counted as a working day" : " · closed"}
                  </p>
                </div>
                <button
                  onClick={() => removeException(ex.id)}
                  className="size-9 grid place-items-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-accent/60 shrink-0"
                  aria-label="Remove exception"
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard
        title={`Public Holidays (${holidays.length})`}
        description={`Checked holidays are skipped when scheduling work. ${observedCount} observed in ${year}.`}
      >
        <ul className="space-y-0.5">
          {holidays.map((h) => {
            const row = observedByLabel.get(h.label);
            const checked = row ? row.is_observed : h.federal;
            return (
              <li key={h.key}>
                <label className="flex items-center gap-3 py-2 px-2 -mx-2 rounded-lg hover:bg-muted/40 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={busy}
                    onChange={(e) => toggleHoliday(h.label, h.date, e.target.checked)}
                    className="size-4 rounded border-border accent-[hsl(var(--primary))]"
                  />
                  <span className="text-sm font-medium text-foreground">{h.label}</span>
                  <span className="text-sm text-muted-foreground">— {longDate(h.date)}</span>
                </label>
              </li>
            );
          })}
        </ul>
        <p className="flex items-start gap-2 text-xs text-muted-foreground pt-2 border-t border-border/60">
          <Info className="size-3.5 mt-0.5 shrink-0" />
          Holidays that fall on a weekend are shown on the weekday they're normally observed.
        </p>
      </SectionCard>

      {draft && (
        <div className="fixed inset-0 z-50 grid place-items-center p-4">
          <div className="absolute inset-0 bg-foreground/40 backdrop-blur-sm" onClick={() => setDraft(null)} aria-hidden />
          <div className="relative w-full max-w-md bg-card border border-border rounded-2xl shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-border/60">
              <h3 className="font-display font-bold text-base">Add exception</h3>
              <button onClick={() => setDraft(null)} className="size-9 grid place-items-center rounded-lg text-muted-foreground hover:bg-accent/60" aria-label="Close">
                <X className="size-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <Field label="Name">
                <In value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="Holiday shutdown" />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="From">
                  <In type="date" value={draft.exception_date} onChange={(e) => setDraft({ ...draft, exception_date: e.target.value })} />
                </Field>
                <Field label="To" hint="Optional — for multi-day closures.">
                  <In type="date" value={draft.end_date} onChange={(e) => setDraft({ ...draft, end_date: e.target.value })} />
                </Field>
              </div>
              <Field label="Type">
                <select
                  value={draft.kind}
                  onChange={(e) => setDraft({ ...draft, kind: e.target.value as Draft["kind"] })}
                  className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary/60"
                >
                  <option value="closure">Closed — no work scheduled</option>
                  <option value="working_day">Working day — work even if it's normally off</option>
                </select>
              </Field>
            </div>
            <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-border/60">
              <button onClick={() => setDraft(null)} className="px-4 py-2 rounded-lg text-xs font-display font-bold uppercase tracking-wider text-muted-foreground hover:bg-accent/60">
                Cancel
              </button>
              <button onClick={addException} className="px-5 py-2.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider">
                Add exception
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function In(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10"
    />
  );
}
