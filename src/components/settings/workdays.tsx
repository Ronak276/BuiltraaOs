import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  CalendarDays, ChevronLeft, ChevronRight, Plus, Trash2, X, Info,
  CheckCircle2, AlertCircle, Loader2, Calendar, ShieldCheck, Clock
} from "lucide-react";
import { PaneHeader, SectionCard, Field } from "./shared";
import { confirm } from "@/components/confirm-dialog";
import { useWorkCalendar, WORK_CALENDAR_KEY } from "@/hooks/use-work-calendar";
import { WEEKDAYS, type WorkdayException } from "@/lib/workdays";
import { usHolidays, type BuiltinHoliday } from "@/lib/holidays";
import {
  saveWorkWeek, addWorkdayException, deleteWorkdayException, toggleWorkdayHoliday
} from "@/lib/workdays.functions";
import { getCompanyProfile } from "@/lib/company-profile.functions";

const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  });

type Draft = {
  exception_date: string;
  end_date: string;
  label: string;
  kind: "closure" | "working_day";
};

export function WorkdaysPane() {
  const qc = useQueryClient();
  const { data: calendarData, isLoading: calendarLoading } = useWorkCalendar();
  const [year, setYear] = useState(new Date().getFullYear());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [savingException, setSavingException] = useState(false);
  const [exceptionErrors, setExceptionErrors] = useState<{ label?: string; exception_date?: string; end_date?: string }>({});

  // Optimistic local state for instantaneous UI responsiveness
  const [optimisticHolidays, setOptimisticHolidays] = useState<Record<string, boolean>>({});
  const [optimisticWorkDays, setOptimisticWorkDays] = useState<number[] | null>(null);

  const fetchProfileFn = useServerFn(getCompanyProfile);
  const saveWeekFn = useServerFn(saveWorkWeek);
  const addExFn = useServerFn(addWorkdayException);
  const deleteExFn = useServerFn(deleteWorkdayException);
  const toggleHolidayFn = useServerFn(toggleWorkdayHoliday);

  // 1. Fetch company profile to guarantee resolving active company ID
  const { data: profileData, isLoading: profileLoading } = useQuery({
    queryKey: ["company-profile"],
    queryFn: () => fetchProfileFn(),
  });

  const companyId = profileData?.company?.id ?? calendarData?.companyId ?? null;
  const rawWorkDays = calendarData?.workDays ?? [1, 2, 3, 4, 5];
  const activeWorkDays = optimisticWorkDays ?? rawWorkDays;
  const exceptions = calendarData?.exceptions ?? [];
  const holidayPreferences = calendarData?.holidayPreferences ?? {};

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: WORK_CALENDAR_KEY });
  };

  const holidays = useMemo(() => usHolidays(year), [year]);

  // Map of exceptions by date/label for current year
  const holidayExceptionsByDate = useMemo(() => {
    const m = new Map<string, WorkdayException>();
    for (const ex of exceptions) {
      if (ex.kind === "holiday" && ex.exception_date.startsWith(String(year))) {
        m.set(ex.exception_date, ex);
        m.set(ex.label, ex);
      }
    }
    return m;
  }, [exceptions, year]);

  // Custom exceptions for current year
  const customExceptions = useMemo(
    () => exceptions.filter((e) => e.source === "custom" && e.exception_date.startsWith(String(year))),
    [exceptions, year],
  );

  // Determine if holiday is observed (checking optimistic state first)
  const isHolidayObserved = (h: BuiltinHoliday): boolean => {
    if (optimisticHolidays[h.label] !== undefined) {
      return optimisticHolidays[h.label];
    }
    if (holidayPreferences[h.label] !== undefined) {
      return holidayPreferences[h.label];
    }
    const row = holidayExceptionsByDate.get(h.date) || holidayExceptionsByDate.get(h.label);
    if (row) return row.is_observed ?? true;
    return h.federal;
  };

  const observedCount = holidays.filter(isHolidayObserved).length;
  const weekendsOn = activeWorkDays.includes(0) && activeWorkDays.includes(6);

  // Toggle single weekday with instant optimistic update
  const toggleDay = async (value: number) => {
    const next = activeWorkDays.includes(value)
      ? activeWorkDays.filter((d) => d !== value)
      : [...activeWorkDays, value];

    if (next.length === 0) {
      toast.error("Please pick at least one working day");
      return;
    }

    setOptimisticWorkDays(next);
    try {
      await saveWeekFn({ data: { companyId: companyId || undefined, workDays: next } });
      invalidate();
      const dayName = WEEKDAYS.find((d) => d.value === value)?.label || "Day";
      toast.success(next.includes(value) ? `${dayName} enabled` : `${dayName} disabled`);
    } catch (err: unknown) {
      setOptimisticWorkDays(activeWorkDays);
      toast.error(err instanceof Error ? err.message : "Failed to update work week");
    }
  };

  // Toggle weekend checkbox with instant optimistic update
  const toggleWeekends = async () => {
    const next = weekendsOn
      ? activeWorkDays.filter((d) => d !== 0 && d !== 6)
      : [...activeWorkDays, 0, 6];

    if (next.length === 0) {
      toast.error("Please pick at least one working day");
      return;
    }

    setOptimisticWorkDays(next);
    try {
      await saveWeekFn({ data: { companyId: companyId || undefined, workDays: next } });
      invalidate();
      toast.success(weekendsOn ? "Weekends turned off" : "Weekends turned on");
    } catch (err: unknown) {
      setOptimisticWorkDays(activeWorkDays);
      toast.error(err instanceof Error ? err.message : "Failed to update weekends");
    }
  };

  // Toggle holiday with instant optimistic feedback
  const handleToggleHoliday = async (h: BuiltinHoliday) => {
    const currentObserved = isHolidayObserved(h);
    const nextObserved = !currentObserved;

    // 1. Instant optimistic update so checkbox toggles in 0ms!
    setOptimisticHolidays((prev) => ({ ...prev, [h.label]: nextObserved }));

    // 2. Persist to database in background
    try {
      await toggleHolidayFn({
        data: {
          companyId: companyId || undefined,
          label: h.label,
          date: h.date,
          observed: nextObserved,
        },
      });
      invalidate();
      toast.success(
        nextObserved
          ? `${h.label} marked as day off`
          : `${h.label} marked as normal working day`
      );
    } catch (e: unknown) {
      // Revert optimistic state on error
      setOptimisticHolidays((prev) => ({ ...prev, [h.label]: currentObserved }));
      toast.error(e instanceof Error ? e.message : "Could not update holiday status");
    }
  };

  // Add custom exception
  const addException = async () => {
    if (!draft) return;
    const errors: { label?: string; exception_date?: string; end_date?: string } = {};

    if (!draft.label.trim()) {
      errors.label = "Name is required";
    }
    if (!draft.exception_date) {
      errors.exception_date = "Start date is required";
    }
    if (draft.end_date && draft.exception_date && draft.end_date < draft.exception_date) {
      errors.end_date = "End date cannot be earlier than start date";
    }

    if (Object.keys(errors).length > 0) {
      setExceptionErrors(errors);
      return;
    }

    setSavingException(true);
    try {
      await addExFn({
        data: {
          companyId: companyId || undefined,
          exception_date: draft.exception_date,
          end_date: draft.end_date || null,
          label: draft.label.trim(),
          kind: draft.kind,
        },
      });
      setDraft(null);
      setExceptionErrors({});
      invalidate();
      toast.success("Exception added successfully");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to add exception");
    } finally {
      setSavingException(false);
    }
  };

  // Remove custom exception
  const removeException = async (id: string) => {
    const ok = await confirm({
      title: "Remove this exception?",
      description: "Project schedules will treat this date as a normal working day.",
      confirmLabel: "Remove exception",
      destructive: true,
    });
    if (!ok) return;

    try {
      await deleteExFn({ data: { id, companyId: companyId || undefined } });
      invalidate();
      toast.success("Exception removed");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Could not remove exception");
    }
  };

  const isLoading = (calendarLoading || profileLoading) && !companyId;

  return (
    <div className="space-y-6">
      <PaneHeader
        icon={CalendarDays}
        title="Workdays & Holidays"
        subtitle="Set the days your crews work and the days they don't. Build schedules skip everything marked off here, ensuring tasks never land on a holiday or closed day."
      />

      {isLoading ? (
        <div className="space-y-4 animate-pulse">
          <div className="h-44 rounded-2xl bg-muted/40" />
          <div className="h-32 rounded-2xl bg-muted/40" />
          <div className="h-80 rounded-2xl bg-muted/40" />
        </div>
      ) : (
        <>
          {/* Work Week Section */}
          <SectionCard
            icon={CalendarDays}
            title="Work Week"
            description="Tap a day to switch it on or off. Most builders run Monday to Friday."
          >
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS.map((d) => {
                const on = activeWorkDays.includes(d.value);
                return (
                  <button
                    key={d.value}
                    onClick={() => toggleDay(d.value)}
                    type="button"
                    className={`px-4 py-2.5 rounded-xl text-sm font-display font-bold border transition-all min-w-[72px] cursor-pointer ${
                      on
                        ? "bg-primary text-primary-foreground border-primary shadow-sm hover:bg-primary/90"
                        : "bg-background text-muted-foreground border-border hover:bg-accent/60 hover:text-foreground"
                    }`}
                  >
                    {d.short}
                  </button>
                );
              })}
            </div>
            <label className="flex items-center gap-3 pt-2 cursor-pointer w-fit select-none">
              <input
                type="checkbox"
                checked={weekendsOn}
                onChange={toggleWeekends}
                className="size-4 rounded border-border accent-[hsl(var(--primary))] cursor-pointer"
              />
              <span className="text-sm font-medium text-foreground">Work weekends</span>
              <span className="text-xs text-muted-foreground">Turns Saturday and Sunday on together.</span>
            </label>
          </SectionCard>

          {/* Year Picker */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => setYear((y) => y - 1)}
              type="button"
              className="size-9 grid place-items-center rounded-lg border border-border hover:bg-accent/60 transition-colors cursor-pointer"
              aria-label="Previous year"
            >
              <ChevronLeft className="size-4" />
            </button>
            <span className="font-display font-bold text-lg tabular-nums px-1 text-foreground">
              {year}
            </span>
            <button
              onClick={() => setYear((y) => y + 1)}
              type="button"
              className="size-9 grid place-items-center rounded-lg border border-border hover:bg-accent/60 transition-colors cursor-pointer"
              aria-label="Next year"
            >
              <ChevronRight className="size-4" />
            </button>
            <span className="text-xs text-muted-foreground ml-2">
              Showing schedule exceptions & holidays for {year}
            </span>
          </div>

          {/* Other Exceptions Section */}
          <SectionCard
            icon={Plus}
            title="Other Exceptions"
            description="Company shutdowns, crew events, or a Saturday you're making up time."
            actions={
              <button
                onClick={() => {
                  setExceptionErrors({});
                  setDraft({ exception_date: "", end_date: "", label: "", kind: "closure" });
                }}
                type="button"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider shadow-sm transition-colors cursor-pointer"
              >
                <Plus className="size-3.5" /> Add Exception
              </button>
            }
          >
            {customExceptions.length === 0 ? (
              <p className="text-sm text-muted-foreground py-2">Nothing added for {year}.</p>
            ) : (
              <ul className="divide-y divide-border/60">
                {customExceptions.map((ex) => (
                  <li key={ex.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground truncate">{ex.label}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {longDate(ex.exception_date)}
                        {ex.end_date ? ` – ${longDate(ex.end_date)}` : ""}
                        <span
                          className={`ml-2 px-1.5 py-0.5 rounded text-[10px] font-mono uppercase tracking-wider ${
                            ex.kind === "working_override" || ex.kind === "working_day"
                              ? "bg-emerald-500/10 text-emerald-600 border border-emerald-500/20"
                              : "bg-amber-500/10 text-amber-600 border border-amber-500/20"
                          }`}
                        >
                          {ex.kind === "working_override" || ex.kind === "working_day"
                            ? "Working Day"
                            : "Closed"}
                        </span>
                      </p>
                    </div>
                    <button
                      onClick={() => removeException(ex.id)}
                      type="button"
                      className="size-9 grid place-items-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-accent/60 shrink-0 transition-colors cursor-pointer"
                      aria-label="Remove exception"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          {/* Public Holidays Section */}
          <SectionCard
            title={`Public Holidays (${holidays.length})`}
            description={`Checked holidays are skipped when scheduling work. ${observedCount} observed in ${year}.`}
          >
            <ul className="space-y-1">
              {holidays.map((h) => {
                const checked = isHolidayObserved(h);

                return (
                  <li key={h.key}>
                    <div
                      onClick={() => handleToggleHoliday(h)}
                      className="flex items-center justify-between gap-3 py-2 px-3 -mx-2 rounded-lg hover:bg-muted/40 cursor-pointer select-none transition-colors group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          id={`holiday-${h.key}`}
                          checked={checked}
                          onChange={() => handleToggleHoliday(h)}
                          onClick={(e) => e.stopPropagation()}
                          className="size-4 rounded border-border accent-[hsl(var(--primary))] cursor-pointer shrink-0"
                        />
                        <label
                          htmlFor={`holiday-${h.key}`}
                          className="text-sm font-medium text-foreground cursor-pointer flex items-center gap-2 flex-wrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {h.label}
                          <span className="text-xs text-muted-foreground font-normal">
                            — {longDate(h.date)}
                          </span>
                        </label>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {h.federal && (
                          <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                            Federal
                          </span>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="flex items-start gap-2 text-xs text-muted-foreground pt-3 border-t border-border/60">
              <Info className="size-3.5 mt-0.5 shrink-0 text-primary" />
              Holidays that fall on a weekend are shown on the weekday they're officially observed.
            </p>
          </SectionCard>
        </>
      )}

      {/* Add Exception Modal */}
      {draft && (
        <div className="fixed inset-0 z-50 grid place-items-center p-4">
          <div
            className="absolute inset-0 bg-foreground/40 backdrop-blur-sm animate-in fade-in-50"
            onClick={() => setDraft(null)}
            aria-hidden
          />
          <div className="relative w-full max-w-md bg-card border border-border rounded-2xl shadow-2xl animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between px-5 py-4 border-b border-border/60">
              <div className="flex items-center gap-2">
                <div className="size-8 rounded-lg bg-primary/10 text-primary grid place-items-center">
                  <Calendar className="size-4" />
                </div>
                <h3 className="font-display font-bold text-base text-foreground">Add Exception</h3>
              </div>
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="size-8 grid place-items-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent/60 transition-colors"
                aria-label="Close"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <Field
                label="Exception Name"
                hint="e.g. Summer Shutdown, Weather Closure, Saturday Foundation"
                error={exceptionErrors.label}
              >
                <In
                  value={draft.label}
                  onChange={(e) => {
                    setDraft({ ...draft, label: e.target.value });
                    if (exceptionErrors.label) setExceptionErrors((prev) => ({ ...prev, label: undefined }));
                  }}
                  placeholder="e.g. Summer Shutdown"
                />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="From Date" error={exceptionErrors.exception_date}>
                  <In
                    type="date"
                    value={draft.exception_date}
                    onChange={(e) => {
                      setDraft({ ...draft, exception_date: e.target.value });
                      if (exceptionErrors.exception_date) setExceptionErrors((prev) => ({ ...prev, exception_date: undefined }));
                    }}
                  />
                </Field>
                <Field label="To Date (Optional)" hint="For multi-day closures" error={exceptionErrors.end_date}>
                  <In
                    type="date"
                    value={draft.end_date}
                    onChange={(e) => {
                      setDraft({ ...draft, end_date: e.target.value });
                      if (exceptionErrors.end_date) setExceptionErrors((prev) => ({ ...prev, end_date: undefined }));
                    }}
                  />
                </Field>
              </div>
              <Field label="Type">
                <select
                  value={draft.kind}
                  onChange={(e) => setDraft({ ...draft, kind: e.target.value as Draft["kind"] })}
                  className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10 cursor-pointer"
                >
                  <option value="closure">Closed — no work scheduled</option>
                  <option value="working_day">Working day — work even if normally off</option>
                </select>
              </Field>
            </div>
            <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-border/60">
              <button
                type="button"
                onClick={() => setDraft(null)}
                disabled={savingException}
                className="px-4 py-2 rounded-lg text-xs font-display font-bold uppercase tracking-wider text-muted-foreground hover:bg-accent/60 transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={addException}
                disabled={savingException}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-display font-bold uppercase tracking-wider shadow-sm disabled:opacity-50 transition-colors"
              >
                {savingException ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" /> Adding exception…
                  </>
                ) : (
                  "Add Exception"
                )}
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
      className="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10 transition-all"
    />
  );
}
