import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Activity, Sparkles, Loader2 } from "lucide-react";
import { EmptyState, SectionCard } from "./shared";
import { useTimeCompany } from "@/hooks/use-time-company";
import { generateTeamActivityReport, getTeamActivityReport } from "@/lib/team-activity.functions";
import {
  isLive, minutesLabel, relativeTime, summarizeSessions, type SessionRow,
} from "@/lib/time-tracking";

const RANGES = [
  { id: "7", label: "Last 7 days" },
  { id: "30", label: "Last 30 days" },
  { id: "90", label: "Last 90 days" },
] as const;

const startOf = (days: number) =>
  new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);

export function TeamActivityTab() {
  const qc = useQueryClient();
  const { data: ctx, isLoading: isCompanyLoading } = useTimeCompany();
  const companyId = ctx?.company?.id;
  const [range, setRange] = useState<(typeof RANGES)[number]["id"]>("30");
  const [running, setRunning] = useState(false);
  const runReport = useServerFn(generateTeamActivityReport);
  const fetchReportFn = useServerFn(getTeamActivityReport);

  const periodStart = startOf(Number(range));
  const periodEnd = new Date().toISOString().slice(0, 10);

  const { data: sessions = [], isLoading } = useQuery({
    queryKey: ["team-sessions", companyId, range],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("user_sessions")
        .select("user_id, display_name, started_at, last_seen_at, ended_at, page_views")
        .eq("company_id", companyId!)
        .gte("started_at", `${periodStart}T00:00:00Z`)
        .order("started_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as SessionRow[];
    },
  });

  const { data: report } = useQuery({
    queryKey: ["team-activity-report", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      try {
        const res = await fetchReportFn({ data: { companyId } });
        if (res) return res;
      } catch (err) {
        console.warn("[TeamActivityTab] Error loading report:", err);
      }
      return null;
    },
  });

  const members = useMemo(() => summarizeSessions(sessions), [sessions]);
  const liveNow = sessions.filter(isLive).length;

  const generate = async () => {
    setRunning(true);
    try {
      await runReport({ data: { periodStart, periodEnd, companyId } });
      void qc.invalidateQueries({ queryKey: ["team-activity-report"] });
      toast.success("Foreman finished the team review");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Foreman could not finish the review");
    } finally {
      setRunning(false);
    }
  };

  // While company is loading, show animated skeletons instead of flashing "Set up company first"
  if (isCompanyLoading) {
    return (
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <div className="h-9 w-64 bg-muted/40 animate-pulse rounded-lg" />
          <div className="h-9 w-32 bg-muted/40 animate-pulse rounded-lg" />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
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
        icon={Activity}
        title="Set up your company first"
        body="Once your company profile exists, we start tracking how your team uses the platform."
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {RANGES.map((r) => (
            <button
              key={r.id}
              onClick={() => setRange(r.id)}
              className={`h-9 px-3 rounded-lg text-sm font-medium border ${
                range === r.id
                  ? "bg-primary text-primary-foreground border-primary"
                  : "border-border hover:bg-muted/40"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
        <button
          onClick={() => void generate()}
          disabled={running}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-3.5 h-9 text-sm font-semibold hover:opacity-90 disabled:opacity-60"
        >
          {running ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
          {running ? "Reviewing…" : "Ask Foreman"}
        </button>
      </div>

      {report?.summary && (
        <SectionCard title="Foreman's read" description={`Covering ${report.period_start} to ${report.period_end}`}>
          <p className="text-sm leading-relaxed whitespace-pre-line">{report.summary}</p>
          {Array.isArray(report.highlights) && report.highlights.length > 0 && (
            <div className="mt-4 space-y-2">
              {(report.highlights as Array<{ person: string; note: string; tone: string }>).map((h, i) => (
                <div key={i} className="flex gap-3 items-start text-sm">
                  <span
                    className={`mt-1.5 size-2 rounded-full shrink-0 ${
                      h.tone === "strong" ? "bg-primary" : h.tone === "quiet" ? "bg-destructive/70" : "bg-muted-foreground/50"
                    }`}
                  />
                  <span><span className="font-semibold">{h.person}</span> — {h.note}</span>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      )}

      {isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => <div key={i} className="h-14 rounded-xl bg-muted/40 animate-pulse" />)}
        </div>
      ) : !members.length ? (
        <EmptyState
          icon={Activity}
          title="No activity recorded yet"
          body="We start tracking sign-ins and time on the platform from today. Check back after your team has been working."
        />
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: "People active", value: String(members.length) },
              { label: "Online now", value: String(liveNow) },
              { label: "Sign-ins", value: String(sessions.length) },
              {
                label: "Time on platform",
                value: minutesLabel(members.reduce((s, m) => s + m.totalMinutes, 0)),
              },
            ].map((s) => (
              <div key={s.label} className="rounded-xl border border-border bg-card p-3">
                <div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">{s.label}</div>
                <div className="text-lg font-display font-bold mt-1">{s.value}</div>
              </div>
            ))}
          </div>

          <div className="border border-border rounded-2xl overflow-x-auto bg-card">
            <table className="w-full text-sm min-w-[640px]">
              <thead>
                <tr className="border-b border-border/60 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                  <th className="text-left px-4 py-3">Team member</th>
                  <th className="text-right px-4 py-3">Sign-ins</th>
                  <th className="text-right px-4 py-3">Active days</th>
                  <th className="text-right px-4 py-3">Total time</th>
                  <th className="text-right px-4 py-3">Avg session</th>
                  <th className="text-right px-4 py-3">Last seen</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.userId} className="border-b border-border/40 last:border-0 hover:bg-muted/20">
                    <td className="px-4 py-3 font-medium">{m.name}</td>
                    <td className="px-4 py-3 text-right">{m.sessions}</td>
                    <td className="px-4 py-3 text-right">{m.activeDays}</td>
                    <td className="px-4 py-3 text-right font-semibold">{minutesLabel(m.totalMinutes)}</td>
                    <td className="px-4 py-3 text-right">{minutesLabel(m.avgMinutes)}</td>
                    <td className="px-4 py-3 text-right text-muted-foreground">{relativeTime(m.lastSeen)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
