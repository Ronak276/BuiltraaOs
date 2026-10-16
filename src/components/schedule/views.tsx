import { useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";
import { addDays, daysBetween, fmtDate, parseISO, todayISO, toISO } from "@/lib/schedule-graph";
import { isScheduleTaskComplete, TASK_TYPE_META, type ScheduleTask, type TaskLink } from "@/lib/schedule-types";
import { ChevronDown, ChevronRight, Flag, Plus, Truck, AlertTriangle, ShieldCheck } from "lucide-react";
import { useCompanyVendors } from "@/hooks/use-company-vendors";
import {
  validateScheduleTask,
  useScheduleOverrides,
  type ProjectModelContext,
} from "@/lib/schedule-validation";
import { toast } from "sonner";

export type Grouped = { key: string; label: string; items: ScheduleTask[] };

const dayMs = 86400000;

function variance(t: ScheduleTask): number | null {
  if (!t.baseline_end) return null;
  return daysBetween(t.baseline_end, t.actual_end || t.end_date);
}

function VarianceChip({ t }: { t: ScheduleTask }) {
  const v = variance(t);
  if (v == null || v === 0) return null;
  return (
    <span
      className={cn(
        "text-[10px] font-mono tabular-nums px-1 rounded",
        v > 0 ? "text-red-500 bg-red-500/10" : "text-emerald-600 bg-emerald-500/10",
      )}
    >
      {v > 0 ? `+${v}d` : `${v}d`}
    </span>
  );
}

export function TaskValidationBadge({
  task,
  tasks = [],
  links = [],
  scheduleId,
  modelContext,
  hasPhotosOrFiles,
}: {
  task: ScheduleTask;
  tasks?: ScheduleTask[];
  links?: TaskLink[];
  scheduleId?: string;
  modelContext?: ProjectModelContext | null;
  hasPhotosOrFiles?: boolean;
}) {
  const sid = scheduleId || task.schedule_id;
  const allOverrides = useScheduleOverrides(sid);
  const overrides = useMemo(() => allOverrides[task.id] || [], [allOverrides, task.id]);

  const issues = useMemo(() => {
    return validateScheduleTask({ task, tasks, links, hasPhotosOrFiles, modelContext });
  }, [task, tasks, links, hasPhotosOrFiles, modelContext]);

  const activeIssues = issues.filter((i) => !overrides.some((o) => o.ruleId === i.ruleId));

  // Active un-overridden flags: display amber alert badge
  if (activeIssues.length > 0) {
    return (
      <span
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-500 border border-amber-500/30 hover:bg-amber-500/25 shrink-0 ml-1.5 cursor-pointer transition-transform hover:scale-105"
        title={`Schedule Flag (S10): ${activeIssues.map((i) => `${i.title} (${i.description})`).join(" | ")}`}
        onClick={(e) => {
          e.stopPropagation();
          const primary = activeIssues[0];
          const count = activeIssues.length;
          toast.warning(primary.title, {
            description:
              count > 1
                ? `${primary.description} (+${count - 1} more issue${count > 2 ? "s" : ""})`
                : primary.description,
            duration: 6000,
          });
        }}
      >
        <AlertTriangle className="size-3 shrink-0" />
        <span className="hidden sm:inline font-mono text-[9px] uppercase tracking-wider">Flag</span>
      </span>
    );
  }

  // Overridden flags: display green shield badge showing reason on hover
  if (overrides.length > 0 && issues.length > 0) {
    const primary = overrides[0];
    return (
      <span
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 hover:bg-emerald-500/25 shrink-0 ml-1.5 cursor-pointer transition-transform hover:scale-105"
        title={`Overridden by ${primary.overriddenBy}: "${primary.reason}" (${primary.timestamp})`}
        onClick={(e) => {
          e.stopPropagation();
          toast.info("Validation Rule Overridden", {
            description: `"${primary.reason}" — ${primary.overriddenBy} (${primary.timestamp})`,
            duration: 5000,
          });
        }}
      >
        <ShieldCheck className="size-3 shrink-0" />
        <span className="hidden sm:inline font-mono text-[9px] uppercase tracking-wider">Overridden</span>
      </span>
    );
  }

  return null;
}

/* ============================== LIST ============================== */

export function ListView({
  groups,
  tasks = [],
  links = [],
  modelContext,
  hasPhotosMap,
  collapsed,
  toggleGroup,
  onOpen,
  onToggleDone,
  onAddTask,
}: {
  groups: Grouped[];
  tasks?: ScheduleTask[];
  links?: TaskLink[];
  modelContext?: ProjectModelContext | null;
  hasPhotosMap?: Record<string, boolean>;
  collapsed: Record<string, boolean>;
  toggleGroup: (key: string) => void;
  onOpen: (t: ScheduleTask) => void;
  onToggleDone: (t: ScheduleTask, done: boolean) => void;
  onAddTask: (groupKey: string) => void;
}) {
  const { data: vendors = [] } = useCompanyVendors();
  return (
    <div className="space-y-3">
      {groups.map((g) => {
        const open = !collapsed[g.key];
        const start = g.items.reduce((a, b) => (a < b.start_date ? a : b.start_date), g.items[0]?.start_date ?? "");
        const end = g.items.reduce((a, b) => (a > b.end_date ? a : b.end_date), g.items[0]?.end_date ?? "");
        return (
          <div key={g.key} className="border border-border bg-card rounded-lg overflow-hidden">
            <div className="w-full px-4 py-3 flex items-center justify-between hover:bg-muted/20">
              <button onClick={() => toggleGroup(g.key)} className="flex items-center gap-2 min-w-0">
                {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                <span className="font-display font-bold text-sm uppercase tracking-widest truncate">{g.label}</span>
                <span className="text-[10px] font-mono uppercase text-muted-foreground ml-2 hidden sm:inline">
                  {g.items.length} tasks{start ? ` · ${fmtDate(start)} – ${fmtDate(end)}` : ""}
                </span>
              </button>
              <button
                onClick={() => onAddTask(g.key)}
                className="text-[10px] font-mono uppercase text-accent-yellow hover:underline inline-flex items-center gap-1"
              >
                <Plus className="size-3" /> Add task
              </button>
            </div>

            {open && (
              <div className="divide-y divide-border">
                {g.items.map((t) => {
                  const m = TASK_TYPE_META[t.task_type as keyof typeof TASK_TYPE_META];
                  const done = isScheduleTaskComplete(t);
                  return (
                    <div key={t.id} className="px-4 py-2.5 flex items-center gap-3 text-sm hover:bg-muted/10">
                      <Checkbox checked={done} onCheckedChange={(v) => onToggleDone(t, !!v)} />
                      <span className={cn("size-2 rounded-full shrink-0", m?.dotClass)} />
                      <button
                        onClick={() => onOpen(t)}
                        className={cn(
                          "flex-1 text-left truncate hover:text-accent-yellow inline-flex items-center gap-1.5",
                          done && "line-through text-muted-foreground",
                        )}
                      >
                        <span className="truncate">{t.name}</span>
                        <TaskValidationBadge
                          task={t}
                          tasks={tasks.length > 0 ? tasks : g.items}
                          links={links}
                          scheduleId={t.schedule_id}
                          modelContext={modelContext}
                          hasPhotosOrFiles={hasPhotosMap ? !!hasPhotosMap[t.id] : undefined}
                        />
                      </button>
                      {t.cost_code && (
                        <span className="hidden md:inline text-[10px] font-mono text-muted-foreground">{t.cost_code}</span>
                      )}
                      <span className="hidden sm:inline text-xs text-muted-foreground tabular-nums w-[150px] text-right">
                        {fmtDate(t.start_date)} → {fmtDate(t.end_date)}
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums w-[46px] text-right">
                        {t.duration_days}d
                      </span>
                      <VarianceChip t={t} />
                      {(() => {
                        const vendor = t.vendor_id ? vendors.find((v) => v.id === t.vendor_id) : null;
                        return (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpen(t);
                            }}
                            className="hidden lg:flex items-center gap-1.5 text-xs text-muted-foreground truncate w-[150px] hover:text-foreground text-left"
                            title={vendor ? `Vendor: ${vendor.name} (${vendor.category || "Trade"})` : (t.assignee ? `Assigned to: ${t.assignee}` : "Click to assign vendor or team member")}
                          >
                            {vendor ? (
                              <>
                                <Truck className="size-3 text-amber-500 shrink-0" />
                                <span className="truncate text-foreground font-medium">{vendor.name}</span>
                              </>
                            ) : t.assignee ? (
                              <span className="truncate">{t.assignee}</span>
                            ) : (
                              <span className="text-muted-foreground/60 italic">Unassigned</span>
                            )}
                          </button>
                        );
                      })()}
                    </div>
                  );
                })}
                {g.items.length === 0 && (
                  <div className="px-4 py-6 text-xs text-muted-foreground">No tasks in this category yet.</div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ============================== GANTT ============================== */

export function GanttView({
  groups,
  tasks,
  links,
  modelContext,
  hasPhotosMap,
  onOpen,
  onMove,
}: {
  groups: Grouped[];
  tasks: ScheduleTask[];
  links: TaskLink[];
  modelContext?: ProjectModelContext | null;
  hasPhotosMap?: Record<string, boolean>;
  onOpen: (t: ScheduleTask) => void;
  onMove: (t: ScheduleTask, newStart: string, newDuration: number) => void;
}) {
  const DAY_PX = 18;
  const ROW_H = 30;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; mode: "move" | "resize"; x0: number; delta: number } | null>(null);

  const { minStart, totalDays } = useMemo(() => {
    if (!tasks.length) return { minStart: todayISO(), totalDays: 30 };
    let min = tasks[0].start_date;
    let max = tasks[0].end_date;
    for (const t of tasks) {
      if (t.start_date < min) min = t.start_date;
      if (t.baseline_start && t.baseline_start < min) min = t.baseline_start;
      if (t.end_date > max) max = t.end_date;
      if (t.baseline_end && t.baseline_end > max) max = t.baseline_end;
    }
    min = addDays(min, -3);
    max = addDays(max, 5);
    return { minStart: min, totalDays: daysBetween(min, max) + 1 };
  }, [tasks]);

  const width = totalDays * DAY_PX;
  const offsetOf = (iso: string) => daysBetween(minStart, iso) * DAY_PX;

  const months: { label: string; left: number; wide: number }[] = [];
  for (let i = 0; i < totalDays; i++) {
    const d = parseISO(addDays(minStart, i));
    if (d.getUTCDate() === 1 || i === 0) {
      months.push({
        label: d.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
        left: i * DAY_PX,
        wide: 0,
      });
    }
  }
  months.forEach((m, i) => {
    m.wide = (i + 1 < months.length ? months[i + 1].left : width) - m.left;
  });

  const todayOffset = offsetOf(todayISO());

  // Row layout for dependency arrows
  const rowIndex = new Map<string, number>();
  let r = 0;
  for (const g of groups) {
    r += 1; // group header row
    for (const t of g.items) rowIndex.set(t.id, r++);
  }
  const totalRows = r;

  const onPointerDown = (e: React.PointerEvent, t: ScheduleTask, mode: "move" | "resize") => {
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ id: t.id, mode, x0: e.clientX, delta: 0 });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    setDrag({ ...drag, delta: Math.round((e.clientX - drag.x0) / DAY_PX) });
  };
  const onPointerUp = (t: ScheduleTask) => {
    if (!drag || drag.id !== t.id) return setDrag(null);
    const d = drag.delta;
    setDrag(null);
    if (!d) return;
    if (drag.mode === "move") onMove(t, addDays(t.start_date, d), t.duration_days);
    else onMove(t, t.start_date, Math.max(1, t.duration_days + d));
  };

  return (
    <div className="border border-border rounded-lg bg-card overflow-hidden">
      <div ref={scrollRef} className="overflow-x-auto">
        <div style={{ width: width + 260 }} className="relative">
          {/* month header */}
          <div className="flex sticky top-0 z-20 bg-card border-b border-border">
            <div className="w-[260px] shrink-0 border-r border-border px-3 py-2 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Task
            </div>
            <div className="relative" style={{ width }}>
              {months.map((m) => (
                <div
                  key={m.left}
                  className="absolute top-0 h-full text-[10px] font-mono uppercase text-muted-foreground border-l border-border px-1.5 py-2"
                  style={{ left: m.left, width: m.wide }}
                >
                  {m.label}
                </div>
              ))}
              <div className="h-9" />
            </div>
          </div>

          {/* rows */}
          <div className="relative">
            {/* today line */}
            {todayOffset >= 0 && todayOffset <= width && (
              <div
                className="absolute top-0 bottom-0 w-px bg-accent-yellow/70 z-10"
                style={{ left: 260 + todayOffset }}
              >
                <span className="absolute -top-0 left-1 text-[9px] font-mono uppercase text-accent-yellow">today</span>
              </div>
            )}

            {/* dependency arrows */}
            <svg
              className="absolute inset-0 pointer-events-none z-[5]"
              width={width + 260}
              height={totalRows * ROW_H}
            >
              {links.map((l) => {
                const p = tasks.find((t) => t.id === l.predecessor_id);
                const s = tasks.find((t) => t.id === l.successor_id);
                const pr = rowIndex.get(l.predecessor_id);
                const sr = rowIndex.get(l.successor_id);
                if (!p || !s || pr == null || sr == null) return null;
                const x1 = 260 + offsetOf(p.end_date) + DAY_PX;
                const y1 = pr * ROW_H + ROW_H / 2;
                const x2 = 260 + offsetOf(s.start_date);
                const y2 = sr * ROW_H + ROW_H / 2;
                const midX = Math.max(x1 + 8, x2 - 8);
                return (
                  <polyline
                    key={l.id}
                    points={`${x1},${y1} ${midX},${y1} ${midX},${y2} ${x2},${y2}`}
                    fill="none"
                    stroke="currentColor"
                    className="text-muted-foreground/50"
                    strokeWidth="1"
                    markerEnd="url(#arrow)"
                  />
                );
              })}
              <defs>
                <marker id="arrow" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
                  <path d="M0,0 L6,3 L0,6 z" className="fill-muted-foreground/60" />
                </marker>
              </defs>
            </svg>

            {groups.map((g) => (
              <div key={g.key}>
                <div className="flex bg-muted/20" style={{ height: ROW_H }}>
                  <div className="w-[260px] shrink-0 border-r border-border px-3 flex items-center font-display font-bold text-[11px] uppercase tracking-widest truncate">
                    {g.label}
                  </div>
                  <div style={{ width }} />
                </div>
                {g.items.map((t) => {
                  const m = TASK_TYPE_META[t.task_type as keyof typeof TASK_TYPE_META];
                  const shift = drag?.id === t.id && drag.mode === "move" ? drag.delta * DAY_PX : 0;
                  const grow = drag?.id === t.id && drag.mode === "resize" ? drag.delta * DAY_PX : 0;
                  const left = offsetOf(t.start_date) + shift;
                  const barW = Math.max(DAY_PX, (daysBetween(t.start_date, t.end_date) + 1) * DAY_PX + grow);
                  return (
                    <div key={t.id} className="flex border-t border-border/50 hover:bg-muted/10" style={{ height: ROW_H }}>
                      <button
                        onClick={() => onOpen(t)}
                        className="w-[260px] shrink-0 border-r border-border px-3 flex items-center gap-2 text-xs truncate text-left hover:text-accent-yellow"
                      >
                        <span className={cn("size-1.5 rounded-full shrink-0", m?.dotClass)} />
                        <span className="truncate">{t.name}</span>
                        <TaskValidationBadge
                          task={t}
                          tasks={tasks}
                          links={links}
                          scheduleId={t.schedule_id}
                          modelContext={modelContext}
                          hasPhotosOrFiles={hasPhotosMap ? !!hasPhotosMap[t.id] : undefined}
                        />
                        <VarianceChip t={t} />
                      </button>
                      <div className="relative" style={{ width }}>
                        {/* baseline ghost */}
                        {t.baseline_start && t.baseline_end && (
                          <div
                            className={cn("absolute rounded-sm border border-dashed", m?.baselineClass)}
                            style={{
                              left: offsetOf(t.baseline_start),
                              width: Math.max(DAY_PX, (daysBetween(t.baseline_start, t.baseline_end) + 1) * DAY_PX),
                              top: ROW_H - 9,
                              height: 5,
                            }}
                            title={`Baseline ${fmtDate(t.baseline_start)} – ${fmtDate(t.baseline_end)}`}
                          />
                        )}
                        <div
                          onPointerDown={(e) => onPointerDown(e, t, "move")}
                          onPointerMove={onPointerMove}
                          onPointerUp={() => onPointerUp(t)}
                          onDoubleClick={() => onOpen(t)}
                          className={cn(
                            "absolute rounded-sm border cursor-grab active:cursor-grabbing flex items-center px-1.5",
                            m?.barClass,
                            isScheduleTaskComplete(t) && "opacity-60",
                          )}
                          style={{ left, width: barW, top: 5, height: ROW_H - 16 }}
                          title={`${t.name} · ${fmtDate(t.start_date)} – ${fmtDate(t.end_date)}`}
                        >
                          <span className="text-[9px] text-white/90 truncate">{t.name}</span>
                          <span
                            onPointerDown={(e) => onPointerDown(e, t, "resize")}
                            className="absolute right-0 top-0 h-full w-2 cursor-ew-resize"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="px-3 py-2 border-t border-border text-[10px] font-mono uppercase text-muted-foreground flex items-center gap-3 flex-wrap">
        <span className="inline-flex items-center gap-1"><Flag className="size-3" /> dashed = baseline</span>
        <span>drag a bar to move it · drag its right edge to change duration · linked tasks follow</span>
      </div>
    </div>
  );
}

/* ============================== CALENDAR (month / week) ============================== */

export function CalendarView({
  tasks,
  links = [],
  modelContext,
  hasPhotosMap,
  mode,
  anchor,
  onOpen,
}: {
  tasks: ScheduleTask[];
  links?: TaskLink[];
  modelContext?: ProjectModelContext | null;
  hasPhotosMap?: Record<string, boolean>;
  mode: "month" | "week";
  anchor: string;
  onOpen: (t: ScheduleTask) => void;
}) {
  const days = useMemo(() => {
    const a = parseISO(anchor);
    if (mode === "week") {
      const start = new Date(a);
      start.setUTCDate(a.getUTCDate() - a.getUTCDay());
      return Array.from({ length: 7 }, (_, i) => toISO(new Date(start.getTime() + i * dayMs)));
    }
    const first = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 1));
    const gridStart = new Date(first.getTime() - first.getUTCDay() * dayMs);
    return Array.from({ length: 42 }, (_, i) => toISO(new Date(gridStart.getTime() + i * dayMs)));
  }, [anchor, mode]);

  const monthIdx = parseISO(anchor).getUTCMonth();
  const today = todayISO();

  const tasksOn = (iso: string) => tasks.filter((t) => t.start_date <= iso && t.end_date >= iso);

  return (
    <div className="border border-border rounded-lg bg-card overflow-hidden">
      <div className="grid grid-cols-7 border-b border-border">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <div key={d} className="px-2 py-2 text-[10px] font-mono uppercase tracking-widest text-muted-foreground text-center">
            {d}
          </div>
        ))}
      </div>
      <div className={cn("grid grid-cols-7", mode === "week" ? "min-h-[420px]" : "")}>
        {days.map((iso) => {
          const d = parseISO(iso);
          const dim = mode === "month" && d.getUTCMonth() !== monthIdx;
          const items = tasksOn(iso);
          return (
            <div
              key={iso}
              className={cn(
                "border-r border-b border-border/60 p-1.5 space-y-1 align-top",
                mode === "week" ? "min-h-[420px]" : "min-h-[104px]",
                dim && "bg-muted/20 opacity-50",
                iso === today && "bg-accent-yellow/5",
              )}
            >
              <div
                className={cn(
                  "text-[10px] font-mono tabular-nums",
                  iso === today ? "text-accent-yellow font-bold" : "text-muted-foreground",
                )}
              >
                {d.getUTCDate()}
              </div>
              {items.slice(0, mode === "week" ? 20 : 4).map((t) => {
                const m = TASK_TYPE_META[t.task_type as keyof typeof TASK_TYPE_META];
                return (
                  <button
                    key={t.id}
                    onClick={() => onOpen(t)}
                    className={cn(
                      "w-full text-left text-[10px] rounded px-1.5 py-0.5 truncate border text-white/90 inline-flex items-center justify-between gap-1",
                      m?.barClass,
                      isScheduleTaskComplete(t) && "opacity-60 line-through",
                    )}
                    title={`${t.name} · ${fmtDate(t.start_date)} – ${fmtDate(t.end_date)}`}
                  >
                    <span className="truncate">{t.name}</span>
                    <TaskValidationBadge
                      task={t}
                      tasks={tasks}
                      links={links}
                      scheduleId={t.schedule_id}
                      modelContext={modelContext}
                      hasPhotosOrFiles={hasPhotosMap ? !!hasPhotosMap[t.id] : undefined}
                    />
                  </button>
                );
              })}
              {mode === "month" && items.length > 4 && (
                <div className="text-[9px] text-muted-foreground">+{items.length - 4} more</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
