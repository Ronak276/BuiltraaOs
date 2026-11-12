import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { CalendarDays, Hammer, Truck, ClipboardCheck, Star, ArrowRight, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { ScheduleBuilderChat } from "@/components/schedule-builder-chat";
import { isScheduleTaskComplete } from "@/lib/schedule-types";

type Task = {
  id: string;
  schedule_id: string;
  phase: string;
  name: string;
  task_type: "build" | "material_order" | "inspection" | "milestone";
  start_date: string;
  end_date: string;
  status: string;
  percent_complete: number | null;
};

const TYPE_META = {
  build:          { Icon: Hammer,         prefix: "",             chip: "bg-sky-500/15 text-sky-300 border-sky-500/30",       dot: "bg-sky-400" },
  material_order: { Icon: Truck,          prefix: "ORDER: ",      chip: "bg-amber-500/15 text-amber-300 border-amber-500/30", dot: "bg-amber-400" },
  inspection:     { Icon: ClipboardCheck, prefix: "INSPECTION: ", chip: "bg-rose-500/15 text-rose-300 border-rose-500/30",    dot: "bg-rose-400" },
  milestone:      { Icon: Star,           prefix: "",             chip: "bg-violet-500/15 text-violet-300 border-violet-500/30", dot: "bg-violet-400" },
} as const;

function fmt(d: string) {
  return new Date(d + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
}

function fmtFullDate(d: string | null | undefined) {
  if (!d) return "—";
  return new Date(d + (d.length === 10 ? "T00:00:00Z" : "")).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function AttachedSchedule({
  dealId,
  projectId,
}: { dealId?: string | null; projectId?: string | null }) {
  const [chatOpen, setChatOpen] = useState(false);
  const { data: schedules = [] } = useQuery({
    queryKey: ["attached-schedules", { dealId, projectId }],
    enabled: !!(dealId || projectId),
    queryFn: async () => {
      let q = supabase.from("schedules").select("*").order("created_at", { ascending: false });
      if (projectId) q = q.eq("project_id", projectId);
      else if (dealId) q = q.eq("deal_id", dealId);
      const { data, error } = await q;
      if (error) throw error;
      return data ?? [];
    },
  });

  const scheduleIds = schedules.map((s) => s.id);
  const { data: allTasks = [] } = useQuery({
    queryKey: ["attached-schedules-tasks", scheduleIds],
    enabled: scheduleIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("schedule_tasks")
        .select("id, schedule_id, phase, name, task_type, start_date, end_date, status, percent_complete")
        .in("schedule_id", scheduleIds)
        .order("start_date")
        .limit(5000);
      if (error) throw error;
      return (data ?? []) as unknown as Task[];
    },
  });

  const countsBySchedule = useMemo(() => {
    const map = new Map<string, { total: number; done: number; pct: number }>();
    for (const s of schedules) {
      const schedTasks = allTasks.filter((t) => t.schedule_id === s.id);
      const done = schedTasks.filter(isScheduleTaskComplete).length;
      const total = schedTasks.length;
      const pct = total ? Math.round((done / total) * 100) : 0;
      map.set(s.id, { total, done, pct });
    }
    return map;
  }, [schedules, allTasks]);

  const primarySchedule = schedules[0];
  const primaryTasks = useMemo(() => {
    if (!primarySchedule) return [];
    return allTasks.filter((t) => t.schedule_id === primarySchedule.id);
  }, [primarySchedule, allTasks]);

  // Phase progress for primary schedule
  const phases = useMemo(() => {
    const map = new Map<string, { total: number; done: number }>();
    for (const t of primaryTasks) {
      const p = t.phase || "General";
      const cur = map.get(p) ?? { total: 0, done: 0 };
      cur.total += 1;
      if (isScheduleTaskComplete(t)) cur.done += 1;
      map.set(p, cur);
    }
    return map;
  }, [primaryTasks]);

  const upcoming = useMemo(() => {
    return primaryTasks
      .filter((t) => !isScheduleTaskComplete(t))
      .slice(0, 5);
  }, [primaryTasks]);

  return (
    <div className="bg-card border border-border rounded-2xl p-6">
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-display font-bold text-xs uppercase tracking-widest text-muted-foreground">
          Attached Schedules
        </h2>
        <span className="text-[10px] font-mono text-muted-foreground">{schedules.length} attached</span>
      </div>

      {schedules.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-4 py-2">
          <p className="text-sm text-muted-foreground">
            No schedule attached to this deal yet. Generate one from raw land to CO with Foreman AI.
          </p>
          <button
            onClick={() => setChatOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-display font-bold uppercase tracking-wider bg-accent-yellow text-black hover:bg-accent-yellow/90 rounded transition font-semibold"
          >
            <Sparkles className="size-3.5" /> Generate Schedule
          </button>
        </div>
      ) : (
        <>
          <ul className="divide-y divide-border">
            {schedules.map((s) => {
              const stats = countsBySchedule.get(s.id) ?? { total: 0, done: 0, pct: 0 };
              return (
                <li key={s.id} className="py-2.5 flex items-center gap-3">
                  <CalendarDays className="size-4 text-muted-foreground shrink-0" />
                  <Link
                    to="/schedules/$scheduleId"
                    params={{ scheduleId: s.id }}
                    className="text-sm font-medium hover:text-accent-yellow truncate flex-1 text-foreground"
                  >
                    {s.title || "Construction Schedule"}
                  </Link>
                  <span className="text-[10px] font-mono text-muted-foreground capitalize">
                    {s.schedule_type ?? "construction"}
                  </span>
                  <span className="text-[10px] font-mono text-muted-foreground">
                    {stats.total} tasks · {stats.pct}% complete
                  </span>
                  <span className="text-[10px] font-mono text-muted-foreground">
                    {s.start_date
                      ? fmtFullDate(s.start_date)
                      : new Date(s.created_at).toLocaleDateString()}
                  </span>
                </li>
              );
            })}
          </ul>

          {/* Phase progress & upcoming breakdown */}
          <div className="mt-6 pt-5 border-t border-border space-y-6">
            <div className="space-y-3">
              <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground font-semibold">
                Phase progress
              </div>
              <div className="space-y-2">
                {[...phases.entries()].map(([phase, p]) => {
                  const pct = p.total > 0 ? Math.round((p.done / p.total) * 100) : 0;
                  return (
                    <div key={phase} className="flex items-center gap-3 text-xs group">
                      <span
                        className="w-56 sm:w-64 shrink-0 font-mono uppercase text-foreground/90 font-medium truncate"
                        title={phase}
                      >
                        {phase}
                      </span>
                      <div className="flex-1 h-2 bg-muted/60 border border-border/40 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-accent-yellow transition-all duration-300 rounded-full"
                          style={{ width: `${Math.max(pct, pct > 0 ? 3 : 0)}%` }}
                        />
                      </div>
                      <span className="w-16 text-right tabular-nums font-mono text-muted-foreground font-medium shrink-0">
                        {p.done}/{p.total}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Next upcoming */}
            <div className="space-y-3">
              <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground font-semibold">
                Next up
              </div>
              {upcoming.length === 0 ? (
                <p className="text-xs text-muted-foreground">All tasks completed.</p>
              ) : (
                <div className="border border-border rounded-lg divide-y divide-border overflow-hidden">
                  {upcoming.map((t: Task) => {
                    const m = TYPE_META[t.task_type as keyof typeof TYPE_META] ?? TYPE_META.build;
                    return (
                      <div key={t.id} className="px-3.5 py-2.5 flex items-center gap-2.5 text-xs hover:bg-muted/20 transition">
                        <span className={cn("size-1.5 rounded-full shrink-0", m.dot)} />
                        <m.Icon className="size-3 text-muted-foreground shrink-0" />
                        <span className="flex-1 truncate font-medium text-foreground">{m.prefix}{t.name}</span>
                        <span className="text-muted-foreground tabular-nums whitespace-nowrap font-mono text-[11px]">
                          {fmt(t.start_date)} → {fmt(t.end_date)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      <ScheduleBuilderChat
        open={chatOpen}
        onOpenChange={setChatOpen}
        preselectedDealId={dealId}
      />
    </div>
  );
}
