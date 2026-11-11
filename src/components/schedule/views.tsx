import { useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";
import { addDays, daysBetween, fmtDate, parseISO, todayISO, toISO } from "@/lib/schedule-graph";
import { isScheduleTaskComplete, TASK_TYPE_META, type ScheduleTask, type TaskLink } from "@/lib/schedule-types";
import { ChevronDown, ChevronRight, ChevronUp, GripVertical, Flag, Plus, Truck, AlertTriangle, ShieldCheck } from "lucide-react";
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
  onMoveTaskStep,
  onReorderTasks,
  onMoveCategoryStep,
  onReorderCategories,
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
  onMoveTaskStep?: (taskId: string, direction: "up" | "down") => void;
  onReorderTasks?: (sourceTaskId: string, targetTaskId: string, targetGroupKey: string) => void;
  onMoveCategoryStep?: (groupKey: string, direction: "up" | "down") => void;
  onReorderCategories?: (sourceGroupKey: string, targetGroupKey: string) => void;
}) {
  const { data: vendors = [] } = useCompanyVendors();
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [dragOverTaskId, setDragOverTaskId] = useState<string | null>(null);
  const [dragOverGroupKey, setDragOverGroupKey] = useState<string | null>(null);

  const [draggingGroupKey, setDraggingGroupKey] = useState<string | null>(null);
  const [dragOverCategoryHeaderKey, setDragOverCategoryHeaderKey] = useState<string | null>(null);

  return (
    <div className="space-y-3">
      {groups.map((g, groupIdx) => {
        const open = !collapsed[g.key];
        const start = g.items.reduce((a, b) => (a < b.start_date ? a : b.start_date), g.items[0]?.start_date ?? "");
        const end = g.items.reduce((a, b) => (a > b.end_date ? a : b.end_date), g.items[0]?.end_date ?? "");
        const isCatOver = dragOverCategoryHeaderKey === g.key && draggingGroupKey && draggingGroupKey !== g.key;

        return (
          <div
            key={g.key}
            onDragOver={(e) => {
              if (draggingGroupKey && draggingGroupKey !== g.key) {
                e.preventDefault();
                setDragOverCategoryHeaderKey(g.key);
              }
            }}
            onDragLeave={() => {
              if (dragOverCategoryHeaderKey === g.key) setDragOverCategoryHeaderKey(null);
            }}
            onDrop={(e) => {
              if (draggingGroupKey && draggingGroupKey !== g.key) {
                e.preventDefault();
                onReorderCategories?.(draggingGroupKey, g.key);
                setDraggingGroupKey(null);
                setDragOverCategoryHeaderKey(null);
              }
            }}
            className={cn(
              "border border-border bg-card rounded-lg overflow-hidden transition-all",
              isCatOver && "border-primary ring-2 ring-primary/20",
              draggingGroupKey === g.key && "opacity-50",
            )}
          >
            {/* Category Header */}
            <div className="w-full px-3 py-2.5 flex items-center justify-between hover:bg-muted/20 group select-none">
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                {/* Category Drag Handle */}
                <div
                  draggable
                  onDragStart={(e) => {
                    e.stopPropagation();
                    setDraggingGroupKey(g.key);
                    e.dataTransfer.setData("text/category-key", g.key);
                  }}
                  onDragEnd={() => {
                    setDraggingGroupKey(null);
                    setDragOverCategoryHeaderKey(null);
                  }}
                  className="cursor-grab active:cursor-grabbing p-1 -ml-1 text-slate-800 dark:text-slate-200 hover:text-black dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-700/60 rounded transition-all"
                  title="Drag category up/down"
                >
                  <GripVertical className="size-4 stroke-[2.2]" />
                </div>

                {/* Category Quick Move Buttons */}
                <div className="flex items-center opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    type="button"
                    disabled={groupIdx === 0}
                    onClick={(e) => {
                      e.stopPropagation();
                      onMoveCategoryStep?.(g.key, "up");
                    }}
                    className="p-1 text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white disabled:opacity-20 rounded hover:bg-muted/60 transition-colors"
                    title="Move category up"
                  >
                    <ChevronUp className="size-3 stroke-[2.5]" />
                  </button>
                  <button
                    type="button"
                    disabled={groupIdx === groups.length - 1}
                    onClick={(e) => {
                      e.stopPropagation();
                      onMoveCategoryStep?.(g.key, "down");
                    }}
                    className="p-1 text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white disabled:opacity-20 rounded hover:bg-muted/60 transition-colors"
                    title="Move category down"
                  >
                    <ChevronDown className="size-3 stroke-[2.5]" />
                  </button>
                </div>

                {/* Toggle Group Button */}
                <button
                  type="button"
                  onClick={() => toggleGroup(g.key)}
                  className="flex items-center gap-2 min-w-0 text-left hover:text-primary transition-colors flex-1"
                >
                  {open ? <ChevronDown className="size-4 shrink-0" /> : <ChevronRight className="size-4 shrink-0" />}
                  <span className="font-display font-bold text-sm uppercase tracking-widest truncate">{g.label}</span>
                  <span className="text-[10px] font-mono uppercase text-muted-foreground ml-2 hidden sm:inline shrink-0">
                    {g.items.length} tasks{start ? ` · ${fmtDate(start)} – ${fmtDate(end)}` : ""}
                  </span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => onAddTask(g.key)}
                className="text-[10px] font-mono uppercase text-accent-yellow hover:underline inline-flex items-center gap-1 shrink-0 ml-2"
              >
                <Plus className="size-3" /> Add task
              </button>
            </div>

            {open && (
              <div
                className="divide-y divide-border"
                onDragOver={(e) => {
                  if (draggingTaskId) {
                    e.preventDefault();
                    setDragOverGroupKey(g.key);
                  }
                }}
              >
                {g.items.map((t, itemIdx) => {
                  const m = TASK_TYPE_META[t.task_type as keyof typeof TASK_TYPE_META];
                  const done = isScheduleTaskComplete(t);
                  const isTaskOver = dragOverTaskId === t.id && draggingTaskId !== t.id;
                  const isThisDragging = draggingTaskId === t.id;

                  return (
                    <div
                      key={t.id}
                      draggable
                      onDragStart={(e) => {
                        e.stopPropagation();
                        setDraggingTaskId(t.id);
                        e.dataTransfer.setData("text/task-id", t.id);
                      }}
                      onDragOver={(e) => {
                        if (draggingTaskId && draggingTaskId !== t.id) {
                          e.preventDefault();
                          e.stopPropagation();
                          setDragOverTaskId(t.id);
                          setDragOverGroupKey(g.key);
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverTaskId === t.id) setDragOverTaskId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (draggingTaskId && draggingTaskId !== t.id) {
                          onReorderTasks?.(draggingTaskId, t.id, g.key);
                        }
                        setDraggingTaskId(null);
                        setDragOverTaskId(null);
                        setDragOverGroupKey(null);
                      }}
                      onDragEnd={() => {
                        setDraggingTaskId(null);
                        setDragOverTaskId(null);
                        setDragOverGroupKey(null);
                      }}
                      className={cn(
                        "px-3 py-2 flex items-center gap-2.5 text-sm hover:bg-muted/10 group transition-all relative",
                        isThisDragging && "opacity-40 bg-muted/40",
                        isTaskOver && "border-t-2 border-t-primary bg-primary/5",
                      )}
                    >
                      {/* Task Drag Handle & Step Buttons */}
                      <div className="flex items-center gap-0.5 shrink-0">
                        <div
                          className="cursor-grab active:cursor-grabbing text-slate-800 dark:text-slate-200 hover:text-black dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-700/60 p-1 rounded transition-all"
                          title="Drag to reorder task"
                        >
                          <GripVertical className="size-3.5 stroke-[2.2]" />
                        </div>
                        <div className="flex flex-col -my-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button
                            type="button"
                            disabled={itemIdx === 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              onMoveTaskStep?.(t.id, "up");
                            }}
                            className="p-0.5 text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white disabled:opacity-20 rounded hover:bg-muted/60 transition-colors"
                            title="Move task up"
                          >
                            <ChevronUp className="size-2.5 stroke-[2.5]" />
                          </button>
                          <button
                            type="button"
                            disabled={itemIdx === g.items.length - 1}
                            onClick={(e) => {
                              e.stopPropagation();
                              onMoveTaskStep?.(t.id, "down");
                            }}
                            className="p-0.5 text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white disabled:opacity-20 rounded hover:bg-muted/60 transition-colors"
                            title="Move task down"
                          >
                            <ChevronDown className="size-2.5 stroke-[2.5]" />
                          </button>
                        </div>
                      </div>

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
                  <div
                    onDragOver={(e) => {
                      if (draggingTaskId) {
                        e.preventDefault();
                        setDragOverGroupKey(g.key);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (draggingTaskId) {
                        onReorderTasks?.(draggingTaskId, "", g.key);
                      }
                      setDraggingTaskId(null);
                      setDragOverTaskId(null);
                      setDragOverGroupKey(null);
                    }}
                    className={cn(
                      "px-4 py-6 text-xs text-muted-foreground text-center border-dashed transition-colors",
                      dragOverGroupKey === g.key && "bg-primary/10 border-primary text-primary font-medium",
                    )}
                  >
                    Drop task here to add to this category
                  </div>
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
  onLinkTasks,
}: {
  groups: Grouped[];
  tasks: ScheduleTask[];
  links: TaskLink[];
  modelContext?: ProjectModelContext | null;
  hasPhotosMap?: Record<string, boolean>;
  onOpen: (t: ScheduleTask) => void;
  onMove: (t: ScheduleTask, newStart: string, newDuration: number) => void;
  onLinkTasks?: (predecessorId: string, successorId: string) => void;
}) {
  const DAY_PX = 18;
  const ROW_H = 30;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; mode: "move" | "resize"; x0: number; delta: number } | null>(null);
  const [linkingFrom, setLinkingFrom] = useState<string | null>(null);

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
                          onPointerDown={(e) => {
                            if (linkingFrom && linkingFrom !== t.id) {
                              e.stopPropagation();
                              onLinkTasks?.(linkingFrom, t.id);
                              setLinkingFrom(null);
                              return;
                            }
                            onPointerDown(e, t, "move");
                          }}
                          onPointerMove={onPointerMove}
                          onPointerUp={() => onPointerUp(t)}
                          onDoubleClick={() => onOpen(t)}
                          className={cn(
                            "group/bar absolute rounded-sm border cursor-grab active:cursor-grabbing flex items-center px-1.5",
                            m?.barClass,
                            linkingFrom === t.id && "ring-2 ring-accent-yellow",
                            linkingFrom && linkingFrom !== t.id && "hover:ring-2 hover:ring-primary cursor-crosshair",
                            isScheduleTaskComplete(t) && "opacity-60",
                          )}
                          style={{ left, width: barW, top: 5, height: ROW_H - 16 }}
                          title={linkingFrom ? (linkingFrom === t.id ? "Click again to cancel linking" : "Click to set as dependent successor") : `${t.name} · ${fmtDate(t.start_date)} – ${fmtDate(t.end_date)}`}
                        >
                          <span className="text-[9px] text-white/90 truncate">{t.name}</span>
                          {onLinkTasks && (
                            <button
                              type="button"
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                setLinkingFrom((prev) => (prev === t.id ? null : t.id));
                              }}
                              title={linkingFrom === t.id ? "Cancel linking" : "Connect dependency to another task"}
                              className={cn(
                                "absolute -right-2.5 top-1/2 -translate-y-1/2 size-3 rounded-full border border-background bg-accent-yellow text-black text-[8px] font-bold flex items-center justify-center shadow-xs transition z-10",
                                linkingFrom === t.id ? "opacity-100 scale-110" : "opacity-0 group-hover/bar:opacity-100",
                              )}
                            >
                              +
                            </button>
                          )}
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
        <span>drag a bar to move · drag right edge to resize · hover bar &amp; click + dot to link dependencies</span>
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
