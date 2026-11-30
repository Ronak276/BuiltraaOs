import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { TopBar } from "@/components/app-shell";
import { CalendarDays, ArrowRight, Hammer, ClipboardList, Plus, Trash2, Building2, Link2, FileText, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { confirm } from "@/components/confirm-dialog";
import { deleteScheduleCascade } from "@/lib/delete-records";
import { Skeleton } from "@/components/ui/skeleton";
import { ScheduleBuilderChat } from "@/components/schedule-builder-chat";
import { AttachScheduleProjectDialog } from "@/components/attach-schedule-project-dialog";
import { isScheduleTaskComplete } from "@/lib/schedule-types";


export const Route = createFileRoute("/_authenticated/schedules/")({
  validateSearch: (search: Record<string, unknown>): { new?: "1" } =>
    search.new === "1" ? { new: "1" } : {},
  head: () => ({
    meta: [
      { title: "Builtraa — Build Schedule" },
      {
        name: "description",
        content: "Every construction and pre-development schedule you've built in Builtraa.",
      },
      { property: "og:title", content: "Builtraa — Build Schedule" },
      {
        property: "og:description",
        content: "Every construction and pre-development schedule you've built in Builtraa.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SchedulesIndex,
});

type ScheduleRow = {
  id: string;
  title: string;
  schedule_type: string;
  start_date: string;
  created_at: string;
  deal_id: string | null;
  project_id: string | null;
  estimate_id: string | null;
  project?: { id: string; name: string } | null;
};


function fmt(d: string) {
  return new Date(d + "T00:00:00Z").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function SchedulesIndex() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { new: newParam } = Route.useSearch();
  const [pickerOpen, setPickerOpen] = useState(newParam === "1");
  const [attachTarget, setAttachTarget] = useState<ScheduleRow | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  const { data: schedules, isLoading } = useQuery({
    queryKey: ["schedules-index"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("schedules")
        .select(
          "id, title, schedule_type, start_date, created_at, deal_id, project_id, estimate_id, project:projects!schedules_project_id_fkey(id,name)",
        )
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as ScheduleRow[];
    },
  });

  const filteredSchedules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return schedules ?? [];
    return (schedules ?? []).filter((s) => {
      const fullText = `${s.title} ${s.schedule_type} ${s.project?.name ?? ""}`.toLowerCase();
      return fullText.includes(q);
    });
  }, [schedules, searchQuery]);

  const removeSchedule = async (s: ScheduleRow) => {
    const ok = await confirm({
      title: `Delete "${s.title}"?`,
      description:
        "This removes the schedule and every task on it. The deal, estimate and project it's linked to stay put. This can't be undone.",
      confirmLabel: "Delete schedule",
      destructive: true,
    });
    if (!ok) return;
    setDeletingId(s.id);
    try {
      await deleteScheduleCascade(s.id);
      await qc.invalidateQueries({ queryKey: ["schedules-index"] });
      toast.success("Schedule deleted");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't delete the schedule");
    } finally {
      setDeletingId(null);
    }
  };


  const ids = (schedules ?? []).map((s) => s.id);
  const { data: counts = {} } = useQuery({
    queryKey: ["schedules-index-task-counts", ids],
    enabled: ids.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("schedule_tasks")
        .select("schedule_id, status, percent_complete")
        .in("schedule_id", ids)
        .limit(10000);
      if (error) throw error;
      const map: Record<string, { total: number; done: number }> = {};
      for (const t of data ?? []) {
        const row = (map[t.schedule_id] ??= { total: 0, done: 0 });
        row.total += 1;
        if (isScheduleTaskComplete(t)) row.done += 1;
      }
      return map;
    },
  });

  return (
    <>
      <TopBar title="Build Schedule" />
      <div className="p-4 md:p-8 w-full max-w-7xl">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search schedules by title, project..."
              className="h-9 pl-8 pr-7 text-xs font-mono bg-card"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5"
                title="Clear search"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
          <button
            onClick={() => setPickerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-display font-bold uppercase tracking-wider text-primary-foreground hover:bg-primary/90 transition ml-auto"
          >
            <Plus className="size-3.5" /> New Schedule
          </button>
        </div>
        {isLoading ? (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-40 w-full rounded-2xl" />
            ))}
          </div>
        ) : (schedules ?? []).length === 0 ? (
          <div className="bg-card border border-border rounded-2xl px-6 py-16 text-center">
            <CalendarDays className="size-8 mx-auto text-muted-foreground mb-3" />
            <h2 className="font-display font-bold text-base mb-1">No schedules yet</h2>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              Foreman can build one with you — tie it to a deal or estimate, upload
              your plans, or just answer a few questions about the build.
            </p>
            <button
              onClick={() => setPickerOpen(true)}
              className="inline-flex items-center gap-1.5 mt-5 text-[11px] font-mono uppercase text-accent-yellow hover:underline"
            >
              Build one with Foreman <ArrowRight className="size-3" />
            </button>
          </div>
        ) : searchQuery && filteredSchedules.length === 0 ? (
          <div className="bg-card border border-dashed border-border rounded-2xl px-6 py-12 text-center space-y-2">
            <Search className="size-6 mx-auto text-muted-foreground opacity-40" />
            <p className="font-display font-medium text-foreground">No schedules match "{searchQuery}"</p>
            <button
              onClick={() => setSearchQuery("")}
              className="text-xs text-primary hover:underline font-semibold font-mono"
            >
              Clear search filter
            </button>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredSchedules.map((s) => {
              const c = counts[s.id] ?? { total: 0, done: 0 };
              const pct = c.total ? Math.round((c.done / c.total) * 100) : 0;
              const isConstruction = s.schedule_type === "construction";
              return (
                <div
                  key={s.id}
                  className="group relative bg-card border border-border rounded-2xl p-6 hover:border-accent-yellow/40 transition min-w-0"
                >
                  <button
                    type="button"
                    aria-label={`Delete schedule ${s.title}`}
                    disabled={deletingId === s.id}
                    onClick={() => void removeSchedule(s)}
                    className="absolute right-3 top-3 inline-flex size-8 items-center justify-center rounded-md text-muted-foreground/60 transition hover:bg-destructive/10 hover:text-destructive disabled:opacity-40 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
                  >
                    <Trash2 className="size-4" />
                  </button>

                  <Link
                    to="/schedules/$scheduleId"
                    params={{ scheduleId: s.id }}
                    className="block"
                  >
                    <div className="flex items-start justify-between gap-3 mb-3 pr-8">
                      <h3 className="font-display font-bold text-base leading-tight truncate">
                        {s.title && s.title !== "Construction Schedule" && s.title !== "Schedule"
                          ? s.title
                          : (s.project?.name || s.title || "Construction Schedule")}
                      </h3>
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border border-primary/20 bg-primary/10 text-primary whitespace-nowrap">
                        {isConstruction ? (
                          <Hammer className="size-3" />
                        ) : (
                          <ClipboardList className="size-3" />
                        )}
                        {isConstruction ? "Construction" : "Pre-Dev"}
                      </span>
                    </div>

                    <div className="text-xs text-muted-foreground mb-4 tabular-nums">
                      Starts {fmt(s.start_date)} · {c.total} tasks
                    </div>

                    <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
                      <div className="h-full bg-accent-yellow" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="mt-2 flex justify-between text-[10px] font-mono text-muted-foreground tabular-nums">
                      <span>{pct}% complete</span>
                      <span>
                        {c.done}/{c.total}
                      </span>
                    </div>
                  </Link>

                  <div className="mt-4 border-t border-border pt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      {s.project ? (
                        <Link
                          to="/projects/$projectId"
                          params={{ projectId: s.project.id }}
                          className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-accent-yellow"
                        >
                          <Building2 className="size-3.5" />
                          <span className="truncate max-w-[140px]">{s.project.name}</span>
                        </Link>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setAttachTarget(s)}
                          className="inline-flex items-center gap-1.5 text-accent-yellow hover:underline"
                        >
                          <Link2 className="size-3.5" /> Attach to a project
                        </button>
                      )}
                    </div>
                    {s.estimate_id && (
                      <Link
                        to="/estimates/$estimateId"
                        params={{ estimateId: s.estimate_id }}
                        className="inline-flex items-center gap-1 text-[10px] font-mono uppercase text-muted-foreground hover:text-accent-yellow"
                        title="View linked estimate"
                      >
                        <FileText className="size-3" /> Estimate
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

      </div>

      <ScheduleBuilderChat
        open={pickerOpen}
        onOpenChange={(o) => {
          setPickerOpen(o);
          if (!o && newParam) navigate({ to: "/schedules", search: {} });
        }}
      />

      <AttachScheduleProjectDialog
        schedule={attachTarget}
        onClose={() => setAttachTarget(null)}
      />

    </>
  );
}
