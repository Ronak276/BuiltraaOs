import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { CalendarDays, Hammer, Truck, ClipboardCheck, Star, ArrowRight, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { ScheduleBuilderChat } from "@/components/schedule-builder-chat";

type Task = {
  id: string;
  phase: string;
  name: string;
  task_type: "build" | "material_order" | "inspection" | "milestone";
  start_date: string;
  end_date: string;
  status: string;
};

const TYPE_META = {
  build:          { Icon: Hammer,         prefix: "",             chip: "bg-sky-500/15 text-sky-300 border-sky-500/30",       dot: "bg-sky-400" },
  material_order: { Icon: Truck,          prefix: "ORDER: ",      chip: "bg-amber-500/15 text-amber-300 border-amber-500/30", dot: "bg-amber-400" },
  inspection:     { Icon: ClipboardCheck, prefix: "INSPECTION: ", chip: "bg-rose-500/15 text-rose-300 border-rose-500/30",    dot: "bg-rose-400" },
  milestone:      { Icon: Star,           prefix: "",             chip: "bg-violet-500/15 text-violet-300 border-violet-500/30", dot: "bg-violet-400" },
} as const;

function fmt(d: string) {
  return new Date(d + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric" });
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
  const schedule = schedules[0];

  const { data: tasks = [] } = useQuery({
    queryKey: ["attached-schedule-tasks", schedule?.id],
    enabled: !!schedule,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("schedule_tasks").select("id, phase, name, task_type, start_date, end_date, status")
        .eq("schedule_id", schedule!.id).order("start_date");
      if (error) throw error;
      return (data ?? []) as Task[];
    },
  });

  if (!schedule) {
    return (
      <>
        <div className="bg-card border border-border p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="size-9 bg-accent-yellow/15 border border-accent-yellow/30 flex items-center justify-center rounded">
              <CalendarDays className="size-4 text-accent-yellow" />
            </div>
            <div>
              <h4 className="font-display font-bold text-xs uppercase tracking-wider text-foreground">
                Project Schedule
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                No schedule attached to this deal yet. Generate one from raw land to CO with Foreman AI.
              </p>
            </div>
          </div>
          <button
            onClick={() => setChatOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-display font-bold uppercase tracking-wider bg-accent-yellow text-black hover:bg-accent-yellow/90 rounded transition"
          >
            <Sparkles className="size-3.5" /> Generate Schedule
          </button>
        </div>
        <ScheduleBuilderChat
          open={chatOpen}
          onOpenChange={setChatOpen}
          preselectedDealId={dealId}
        />
      </>
    );
  }

  // Phase progress
  const phases = new Map<string, { total: number; done: number }>();
  for (const t of tasks) {
    const cur = phases.get(t.phase) ?? { total: 0, done: 0 };
    cur.total += 1;
    if (t.status === "Completed") cur.done += 1;
    phases.set(t.phase, cur);
  }

  const upcoming = tasks
    .filter((t) => t.status !== "Completed")
    .slice(0, 5);

  const completed = tasks.filter((t) => t.status === "Completed").length;
  const overallPct = tasks.length ? Math.round((completed / tasks.length) * 100) : 0;

  return (
    <div className="bg-card border border-border">
      <div className="px-6 py-4 border-b border-border flex justify-between items-center">
        <div className="flex items-center gap-3">
          <CalendarDays className="size-4 text-accent-yellow" />
          <h3 className="font-display font-bold text-sm uppercase tracking-widest">Schedule</h3>
          <span className="text-[10px] font-mono uppercase text-muted-foreground">
            {tasks.length} tasks · {overallPct}% complete
          </span>
        </div>
        <Link
          to="/schedules/$scheduleId" params={{ scheduleId: schedule.id }}
          className="text-[10px] font-mono uppercase text-accent-yellow hover:underline inline-flex items-center gap-1"
        >
          Open schedule <ArrowRight className="size-3" />
        </Link>
      </div>

      <div className="p-6 space-y-5">
        {/* Phase progress */}
        <div className="space-y-2">
          <div className="text-[10px] font-mono uppercase text-muted-foreground">Phase progress</div>
          <div className="space-y-1.5">
            {[...phases.entries()].map(([phase, p]) => {
              const pct = Math.round((p.done / p.total) * 100);
              return (
                <div key={phase} className="flex items-center gap-3 text-xs">
                  <span className="w-44 truncate font-mono uppercase">{phase}</span>
                  <div className="flex-1 h-1.5 bg-muted/30 rounded-full overflow-hidden">
                    <div className="h-full bg-accent-yellow" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="w-16 text-right tabular-nums text-muted-foreground">{p.done}/{p.total}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Next upcoming */}
        <div className="space-y-2">
          <div className="text-[10px] font-mono uppercase text-muted-foreground">Next up</div>
          {upcoming.length === 0 ? (
            <p className="text-xs text-muted-foreground">All tasks completed.</p>
          ) : (
            <div className="border border-border rounded divide-y divide-border">
              {upcoming.map((t) => {
                const m = TYPE_META[t.task_type];
                return (
                  <div key={t.id} className="px-3 py-2 flex items-center gap-2.5 text-xs">
                    <span className={cn("size-1.5 rounded-full shrink-0", m.dot)} />
                    <m.Icon className="size-3 text-muted-foreground shrink-0" />
                    <span className="flex-1 truncate">{m.prefix}{t.name}</span>
                    <span className="text-muted-foreground tabular-nums whitespace-nowrap">
                      {fmt(t.start_date)} → {fmt(t.end_date)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
