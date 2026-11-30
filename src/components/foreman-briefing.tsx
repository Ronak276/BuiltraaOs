import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { generateMyBriefing } from "@/lib/foreman-briefing.functions";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Info,
  HardHat,
  RefreshCw,
  Mail,
  CheckCircle2,
  Download,
} from "lucide-react";

type Alert = {
  severity: "critical" | "warning" | "info";
  entity_kind: "deal" | "schedule" | "estimate" | "project" | "portfolio";
  entity_id: string | null;
  entity_label: string;
  title: string;
  detail: string;
};

type Action = {
  priority: "high" | "medium" | "low";
  entity_kind: Alert["entity_kind"];
  entity_id: string | null;
  entity_label: string;
  action: string;
  why: string;
};

type BriefingRow = {
  id: string;
  briefing_date: string;
  status: string;
  greeting: string | null;
  summary: string | null;
  alerts: Alert[] | null;
  actions: Action[] | null;
  stats: Record<string, number> | null;
  error: string | null;
  created_at: string;
  completed_at: string | null;
  generated_by: string | null;
};

const easternToday = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

const prettyDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });

function entityLink(kind: Alert["entity_kind"], id: string | null) {
  if (!id) return null;
  switch (kind) {
    case "deal":
      return { to: "/deals/$dealId", params: { dealId: id } };
    case "project":
      return { to: "/projects/$projectId", params: { projectId: id } };
    case "estimate":
      return { to: "/estimates/$estimateId", params: { estimateId: id } };
    case "schedule":
      return { to: "/schedules/$scheduleId", params: { scheduleId: id } };
    default:
      return null;
  }
}

const severityStyle = {
  critical: {
    icon: CircleAlert,
    chip: "bg-red-500/15 text-red-600 border-red-500/25",
    label: "Critical",
  },
  warning: {
    icon: AlertTriangle,
    chip: "bg-accent-amber/15 text-accent-amber border-accent-amber/25",
    label: "Watch",
  },
  info: {
    icon: Info,
    chip: "bg-primary/10 text-primary border-primary/20",
    label: "FYI",
  },
} as const;

const priorityChip = {
  high: "bg-red-500/15 text-red-600",
  medium: "bg-accent-amber/15 text-accent-amber",
  low: "bg-muted text-muted-foreground",
} as const;

export function ForemanBriefingSection({ liveOpenItems }: { liveOpenItems?: number } = {}) {
  const queryClient = useQueryClient();
  const runBriefing = useServerFn(generateMyBriefing);
  const [today, setToday] = useState(easternToday);
  const [offset, setOffset] = useState(0); // 0 always opens the newest report
  const [running, setRunning] = useState(false);
  const autoAttemptedDate = useRef<string | null>(null);

  // Advance the view at Eastern midnight even if the dashboard stays open.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const nextDate = easternToday();
      setToday((currentDate) => currentDate === nextDate ? currentDate : nextDate);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // A day change should always return the panel to the newest report.
  useEffect(() => setOffset(0), [today]);

  const { data: briefings, isLoading } = useQuery({
    queryKey: ["foreman-briefings", today],
    queryFn: async (): Promise<BriefingRow[]> => {
      const { data, error } = await supabase
        .from("foreman_briefings")
        .select("*")
        .order("briefing_date", { ascending: false })
        .limit(30);
      if (error) throw error;
      return (data ?? []) as unknown as BriefingRow[];
    },
    // Pick up the scheduled morning report without requiring a browser reload.
    refetchInterval: 5 * 60_000,
  });

  const list = briefings ?? [];
  const todayBriefing = list.find((briefing) => briefing.briefing_date === today) ?? null;
  const previousBriefings = list.filter((briefing) => briefing.briefing_date < today);
  // Never present yesterday as today's latest report while today's generation
  // is pending. Older reports remain available through the previous-day arrow.
  const current = offset === 0
    ? todayBriefing
    : previousBriefings[Math.min(offset - 1, previousBriefings.length - 1)] ?? null;
  const isToday = current?.briefing_date === today;
  const isLatest = offset === 0 && isToday;

  // Create today's briefing once the list loads. Previously this ran only when
  // at least one older briefing existed, and failures were swallowed, leaving
  // the dashboard stuck on the last archived report without an explanation.
  useEffect(() => {
    if (isLoading) return;
    if (autoAttemptedDate.current === today) return;
    if (todayBriefing && todayBriefing.status !== "failed") return;

    autoAttemptedDate.current = today;
    setRunning(true);
    runBriefing({ data: { force: true } })
      .then(async (res) => {
        if (res.ok) {
          await queryClient.invalidateQueries({ queryKey: ["foreman-briefings", today] });
        } else {
          await queryClient.invalidateQueries({ queryKey: ["foreman-briefings", today] });
          toast.error("Foreman couldn't create today's briefing", { description: res.error });
        }
      })
      .catch((err: any) => {
        toast.error("Foreman couldn't create today's briefing", { description: String(err?.message ?? err) });
      })
      .finally(() => setRunning(false));
  }, [isLoading, list, today, runBriefing, queryClient]);

  const alerts = useMemo(() => (current?.alerts ?? []) as Alert[], [current]);
  const actions = useMemo(() => (current?.actions ?? []) as Action[], [current]);
  const ordered = useMemo(
    () => [
      ...alerts.filter((a) => a.severity === "critical"),
      ...alerts.filter((a) => a.severity === "warning"),
      ...alerts.filter((a) => a.severity === "info"),
    ],
    [alerts],
  );
  const topAlerts = useMemo(() => ordered.slice(0, 3), [ordered]);
  const topActions = useMemo(() => {
    const rank = { high: 0, medium: 1, low: 2 } as Record<string, number>;
    return [...actions]
      .sort((a, b) => (rank[a.priority] ?? 3) - (rank[b.priority] ?? 3))
      .slice(0, 3);
  }, [actions]);

  async function handleDownload() {
    if (!current) return;
    try {
      const { exportBriefingToPdf } = await import("@/lib/briefing-export");
      await exportBriefingToPdf({
        briefing_date: current.briefing_date,
        greeting: current.greeting,
        summary: current.summary,
        alerts: ordered.length ? ordered : alerts,
        actions,
        stats: current.stats,
        completed_at: current.completed_at,
      });
    } catch (err: any) {
      toast.error("Couldn't build the PDF", { description: String(err?.message ?? err) });
    }
  }

  const triggerManualRun = async () => {
    if (running) return;
    setRunning(true);
    const toastId = toast.loading("Generating today's portfolio briefing…");
    try {
      const res = await runBriefing({ data: { force: true } });
      if (res.ok) {
        toast.success("Today's briefing updated successfully", { id: toastId });
      } else {
        toast.error("Failed to generate briefing", { id: toastId, description: res.error });
      }
      await queryClient.invalidateQueries({ queryKey: ["foreman-briefings", today] });
    } catch (err: any) {
      toast.error("Error generating briefing", { id: toastId, description: String(err?.message ?? err) });
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-display font-bold text-lg tracking-tight">Foreman's Daily Briefing</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Foreman prepares a new portfolio review each day. This opens on the latest report; use the arrows to review previous days.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* Manual Run Now / Refresh Button */}
          <button
            onClick={triggerManualRun}
            disabled={running}
            aria-label="Run briefing now"
            title="Generate or refresh today's briefing now"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-border bg-card hover:bg-muted/60 text-foreground transition disabled:opacity-50"
          >
            <RefreshCw className={`size-3.5 ${running ? "animate-spin text-primary" : "text-muted-foreground"}`} />
            <span>{running ? "Generating…" : "Run Now"}</span>
          </button>

          {previousBriefings.length > 0 && (
            <div className="flex items-center gap-1">
              <button
                onClick={() => setOffset((currentOffset) => Math.min(currentOffset + 1, previousBriefings.length))}
                disabled={offset >= previousBriefings.length}
                aria-label="Previous day's briefing"
                title="Previous day's briefing"
                className="size-8 grid place-items-center rounded-lg border border-border bg-card hover:border-primary/40 disabled:opacity-40"
              >
                <ChevronLeft className="size-4" />
              </button>
              <button
                onClick={() => setOffset((currentOffset) => Math.max(currentOffset - 1, 0))}
                disabled={offset === 0}
                aria-label="Next newer briefing"
                title="Next newer briefing"
                className="size-8 grid place-items-center rounded-lg border border-border bg-card hover:border-primary/40 disabled:opacity-40"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="bg-card border border-border rounded-2xl p-6 shadow-sm space-y-3">
          <Skeleton className="h-5 w-56" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : !current ? (
        <EmptyBriefing running={running} onRunNow={triggerManualRun} />
      ) : (
        <article className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
          {/* Email header */}
          <header className="border-b border-border bg-gradient-to-r from-primary/5 via-transparent to-accent-amber/5 px-5 sm:px-6 py-4">
            <div className="flex items-start gap-3">
              <div className="size-10 shrink-0 grid place-items-center rounded-xl bg-primary/10 text-primary">
                <HardHat className="size-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-display font-bold text-sm">Foreman</span>
                  <span className="text-[11px] text-muted-foreground font-mono">
                    foreman@builtraa
                  </span>
                {isToday ? (
                    <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600">
                      Today
                    </span>
                ) : (
                  <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                    Previous report
                  </span>
                )}
                </div>
                <div className="text-[11px] text-muted-foreground mt-0.5">to: your team</div>
                <h3 className="font-display font-bold text-base mt-2 leading-snug">
                  Daily Portfolio Review — {prettyDate(current.briefing_date)}
                </h3>
              </div>
              <div className="text-right shrink-0 hidden sm:block">
                <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                  {current.completed_at
                    ? new Date(current.completed_at).toLocaleTimeString("en-US", {
                        hour: "numeric",
                        minute: "2-digit",
                        timeZone: "America/New_York",
                      }) + " ET"
                    : "—"}
                </div>
              </div>
            </div>
          </header>

          <div className="px-5 sm:px-6 py-5 space-y-6">
            {current.status === "failed" ? (
              <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-4">
                <p className="text-sm font-semibold text-red-600">Foreman couldn't complete this review.</p>
                <p className="text-xs text-muted-foreground mt-1 break-words">{current.error}</p>
              </div>
            ) : (
              <>
                {current.greeting && (
                  <p className="text-sm leading-relaxed">{current.greeting}</p>
                )}
                {current.summary && (
                  <p className="text-sm leading-relaxed text-muted-foreground">{current.summary}</p>
                )}

                {current.stats && <StatStrip stats={current.stats} liveOpenItems={isLatest ? liveOpenItems : undefined} />}

                {/* Alerts */}
                <div className="space-y-3">
                  <h4 className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                    Top alerts {alerts.length > 0 && `(${Math.min(alerts.length, 3)} of ${alerts.length})`}
                  </h4>
                  {alerts.length === 0 ? (
                    <div className="flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3">
                      <CheckCircle2 className="size-4 text-emerald-600 shrink-0" />
                      <p className="text-xs text-emerald-700">
                        Nothing needs attention today — the book looks clean.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {topAlerts.map((a, i) => (
                        <AlertRow key={i} alert={a} />
                      ))}
                    </div>
                  )}
                </div>

                {/* Actions */}
                {actions.length > 0 && (
                  <div className="space-y-3">
                    <h4 className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                      Top suggested actions{" "}
                      {actions.length > 3 && `(3 of ${actions.length})`}
                    </h4>
                    <ol className="space-y-2">
                      {topActions.map((a, i) => {
                        const link = entityLink(a.entity_kind, a.entity_id);
                        const body = (
                          <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-background px-4 py-3 hover:border-primary/40 transition">
                            <span className="mt-0.5 size-5 shrink-0 grid place-items-center rounded-md bg-muted text-[10px] font-mono font-bold">
                              {i + 1}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-medium leading-snug">{a.action}</span>
                                <span
                                  className={`text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded ${priorityChip[a.priority] ?? priorityChip.low}`}
                                >
                                  {a.priority}
                                </span>
                              </div>
                              <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                                {a.why}
                              </p>
                              {a.entity_label && (
                                <p className="text-[10px] font-mono text-muted-foreground mt-1 truncate">
                                  {a.entity_label}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                        return (
                          <li key={i}>
                            {link ? (
                              <Link to={link.to} params={link.params as any} className="block">
                                {body}
                              </Link>
                            ) : (
                              body
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}

                <div className="rounded-xl border border-border/60 bg-background px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Foreman audited every deal, schedule and estimate — {alerts.length} alert
                    {alerts.length === 1 ? "" : "s"} and {actions.length} action
                    {actions.length === 1 ? "" : "s"} in the full review.
                  </p>
                  <button
                    onClick={handleDownload}
                    className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-primary text-primary-foreground text-[11px] font-display font-bold uppercase tracking-wider hover:bg-primary/90"
                  >
                    <Download className="size-3.5" />
                    Download full portfolio review by Foreman
                  </button>
                </div>
              </>
            )}

            <footer className="border-t border-border/60 pt-4 flex items-center gap-2">
              <Mail className="size-3.5 text-muted-foreground" />
              <p className="text-[11px] text-muted-foreground">
                Sent by Foreman · Underwritten on Builtraa.
              </p>
            </footer>
          </div>
        </article>
      )}
    </section>
  );
}

function StatStrip({ stats, liveOpenItems }: { stats: Record<string, number>; liveOpenItems?: number }) {
  const openItemsVal = liveOpenItems != null ? liveOpenItems : (stats.open_checklist_items ?? 0) + (stats.open_project_tasks ?? 0);
  const cells: { label: string; value: string }[] = [
    ...(stats.projects != null && stats.projects > 0
      ? [{ label: "Projects", value: String(stats.projects) }]
      : []),
    { label: "Deals", value: String(stats.deals ?? 0) },
    { label: "Schedules", value: String(stats.schedules ?? 0) },
    { label: "Estimates", value: String(stats.estimates ?? 0) },
    { label: "Overdue tasks", value: String(stats.overdue_schedule_tasks ?? 0) },
    { label: "Open items", value: String(openItemsVal) },
  ];
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
      {cells.map((c) => (
        <div key={c.label} className="rounded-xl border border-border/60 bg-background px-3 py-2">
          <div className="font-mono text-lg font-bold leading-none">{c.value}</div>
          <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground mt-1 truncate">
            {c.label}
          </div>
        </div>
      ))}
    </div>
  );
}

function AlertRow({ alert }: { alert: Alert }) {
  const style = severityStyle[alert.severity] ?? severityStyle.info;
  const Icon = style.icon;
  const link = entityLink(alert.entity_kind, alert.entity_id);
  const body = (
    <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-background px-4 py-3 hover:border-primary/40 transition">
      <Icon
        className={`size-4 mt-0.5 shrink-0 ${
          alert.severity === "critical"
            ? "text-red-600"
            : alert.severity === "warning"
              ? "text-accent-amber"
              : "text-primary"
        }`}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-semibold leading-snug">{alert.title}</span>
          <span className={`text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded border ${style.chip}`}>
            {style.label}
          </span>
        </div>
        <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{alert.detail}</p>
        {alert.entity_label && (
          <p className="text-[10px] font-mono text-muted-foreground mt-1 truncate">
            {alert.entity_kind} · {alert.entity_label}
          </p>
        )}
      </div>
    </div>
  );
  return link ? (
    <Link to={link.to} params={link.params as any} className="block">
      {body}
    </Link>
  ) : (
    body
  );
}

function EmptyBriefing({ running, onRunNow }: { running: boolean; onRunNow: () => void }) {
  return (
    <div className="bg-card border border-border rounded-2xl p-6 shadow-sm text-center">
      <div className="size-11 mx-auto grid place-items-center rounded-xl bg-primary/10 text-primary">
        <HardHat className="size-5" />
      </div>
      <h3 className="font-display font-bold text-sm mt-3">{running ? "Preparing today's briefing…" : "Today's briefing is on its way"}</h3>
      <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto leading-relaxed">
        Foreman reviews your current deals, projects, schedules and estimates automatically each day. Click below to generate or refresh your briefing immediately.
      </p>
      <div className="mt-4">
        <button
          onClick={onRunNow}
          disabled={running}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition shadow-sm disabled:opacity-50"
        >
          <RefreshCw className={`size-3.5 ${running ? "animate-spin" : ""}`} />
          <span>{running ? "Generating Report…" : "Generate Today's Briefing Now"}</span>
        </button>
      </div>
    </div>
  );
}
