import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Building2,
  ClipboardList,
  Download,
  FileText,
  ImageIcon,
  Target,
  Trash2,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { confirm } from "@/components/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";

const BUCKET = "daily-log-files";

export type DailyLogRow = {
  id: string;
  log_date: string;
  author_name: string | null;
  notes: string;
  structured: Record<string, string | null> | null;
  created_at: string;
  project_id: string | null;
  deal_id: string | null;
  project?: { id: string; name: string } | null;
  deal?: { id: string; address: string; city: string | null; state: string | null } | null;
};

export type DailyLogFile = {
  id: string;
  log_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number | null;
};

const SELECT =
  "id, log_date, author_name, notes, structured, created_at, project_id, deal_id, project:projects!daily_logs_project_id_fkey(id,name), deal:deals!daily_logs_deal_id_fkey(id,address,city,state)";

export function useDailyLogs(opts: { projectId?: string; dealId?: string; limit?: number } = {}) {
  return useQuery({
    queryKey: ["daily-logs", opts.projectId ?? null, opts.dealId ?? null, opts.limit ?? null],
    queryFn: async () => {
      let q = supabase
        .from("daily_logs")
        .select(SELECT)
        .order("log_date", { ascending: false })
        .order("created_at", { ascending: false });

      if (opts.projectId && opts.dealId) {
        q = q.or(`project_id.eq.${opts.projectId},deal_id.eq.${opts.dealId}`);
      } else if (opts.projectId) {
        q = q.eq("project_id", opts.projectId);
      } else if (opts.dealId) {
        q = q.eq("deal_id", opts.dealId);
      }

      if (opts.limit) q = q.limit(opts.limit);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as unknown as DailyLogRow[];
    },
  });
}

function useLogFiles(logIds: string[]) {
  return useQuery({
    queryKey: ["daily-log-files", logIds],
    enabled: logIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("daily_log_files")
        .select("id, log_id, storage_path, file_name, mime_type, size_bytes")
        .in("log_id", logIds);
      if (error) throw error;
      const map: Record<string, DailyLogFile[]> = {};
      for (const f of (data ?? []) as DailyLogFile[]) (map[f.log_id] ??= []).push(f);
      return map;
    },
  });
}

function dayLabel(iso: string) {
  const today = new Date();
  const d = new Date(`${iso}T00:00:00`);
  const diff = Math.round(
    (new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - d.getTime()) /
      86_400_000,
  );
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: d.getFullYear() === today.getFullYear() ? undefined : "numeric",
  });
}

function initials(name: string | null) {
  if (!name) return "??";
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join("");
}

function jobLabel(log: DailyLogRow) {
  if (log.project) return log.project.name;
  if (log.deal) return [log.deal.address, log.deal.city, log.deal.state].filter(Boolean).join(", ");
  return null;
}

async function openFile(path: string) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 300);
  if (error || !data?.signedUrl) {
    toast.error(error?.message ?? "Couldn't open that file");
    return;
  }
  window.open(data.signedUrl, "_blank", "noopener,noreferrer");
}

export function DailyLogFeed({
  logs,
  isLoading,
  compact = false,
  emptyTitle = "No daily logs yet",
  emptyBody = "Field notes you write with Foreman show up here, newest first — who was on site, what got done, deliveries, inspections and delays.",
}: {
  logs: DailyLogRow[];
  isLoading: boolean;
  compact?: boolean;
  emptyTitle?: string;
  emptyBody?: string;
}) {
  const qc = useQueryClient();
  const logIds = useMemo(() => logs.map((l) => l.id), [logs]);
  const { data: filesByLog = {} } = useLogFiles(logIds);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const removeLog = async (log: DailyLogRow) => {
    const ok = await confirm({
      title: `Delete the log for ${dayLabel(log.log_date).toLowerCase()}?`,
      description:
        "The note and any attached photos or documents are removed. Field logs are your record of the job, so this can't be undone.",
      confirmLabel: "Delete log",
      destructive: true,
    });
    if (!ok) return;
    setDeletingId(log.id);
    try {
      const paths = (filesByLog[log.id] ?? []).map((f) => f.storage_path);
      if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
      const { error } = await supabase.from("daily_logs").delete().eq("id", log.id);
      if (error) throw new Error(error.message);
      await qc.invalidateQueries({ queryKey: ["daily-logs"] });
      toast.success("Log deleted");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't delete the log");
    } finally {
      setDeletingId(null);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-28 w-full rounded-2xl" />
        ))}
      </div>
    );
  }

  if (logs.length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-card px-6 py-14 text-center">
        <ClipboardList className="mx-auto mb-3 size-8 text-muted-foreground" />
        <h3 className="mb-1 font-display text-base font-bold">{emptyTitle}</h3>
        <p className="mx-auto max-w-md text-sm text-muted-foreground">{emptyBody}</p>
      </div>
    );
  }

  // Group by date, preserving the newest-first ordering.
  const groups: { date: string; items: DailyLogRow[] }[] = [];
  for (const log of logs) {
    const last = groups[groups.length - 1];
    if (last && last.date === log.log_date) last.items.push(log);
    else groups.push({ date: log.log_date, items: [log] });
  }

  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <section key={g.date}>
          <div className="mb-2 flex items-center gap-2">
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-muted-foreground">
              {dayLabel(g.date)}
            </h2>
            <span className="h-px flex-1 bg-border" />
          </div>

          <div className="space-y-3">
            {g.items.map((log) => {
              const files = filesByLog[log.id] ?? [];
              const label = jobLabel(log);
              return (
                <article
                  key={log.id}
                  className="group rounded-2xl border border-border bg-card p-4 sm:p-5"
                >
                  <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-[10px] font-display font-bold text-primary">
                        {initials(log.author_name)}
                      </span>
                      <span className="truncate text-sm font-display font-bold">
                        {log.author_name ?? "Team member"}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {label && !compact && (
                        log.project ? (
                          <Link
                            to="/projects/$projectId"
                            params={{ projectId: log.project.id }}
                            className="inline-flex max-w-[220px] items-center gap-1.5 truncate text-xs font-mono uppercase tracking-wider text-accent-yellow hover:underline"
                          >
                            <Building2 className="size-3 shrink-0" />
                            <span className="truncate">{label}</span>
                          </Link>
                        ) : log.deal ? (
                          <Link
                            to="/deals/$dealId"
                            params={{ dealId: log.deal.id }}
                            className="inline-flex max-w-[220px] items-center gap-1.5 truncate text-xs font-mono uppercase tracking-wider text-accent-yellow hover:underline"
                          >
                            <Target className="size-3 shrink-0" />
                            <span className="truncate">{label}</span>
                          </Link>
                        ) : null
                      )}
                      <button
                        type="button"
                        aria-label="Delete daily log"
                        disabled={deletingId === log.id}
                        onClick={() => void removeLog(log)}
                        className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground/60 transition hover:bg-destructive/10 hover:text-destructive disabled:opacity-40 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </div>

                  <div className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
                    {log.notes}
                  </div>

                  {log.structured && (
                    <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border/60 pt-2.5">
                      {(
                        [
                          ["crew_on_site", "Crew"],
                          ["weather", "Weather"],
                          ["deliveries", "Deliveries"],
                          ["inspections", "Inspections"],
                          ["safety", "Safety"],
                          ["delays", "Delays"],
                        ] as const
                      )
                        .map(([k, label]) => ({ k, label, val: log.structured?.[k] }))
                        .flatMap((entry) =>
                          typeof entry.val === "string" && entry.val.trim().length > 0
                            ? [{ k: entry.k, label: entry.label, val: entry.val }]
                            : []
                        )
                        .map(({ k, label, val }) => {
                          const isUnknown = val.trim().toLowerCase() === "unknown";
                          return (
                            <span
                              key={k}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-mono ${
                                isUnknown
                                  ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                  : "border-border bg-muted/30 text-muted-foreground"
                              }`}
                            >
                              <span className="opacity-75">{label}:</span>
                              <span className="font-semibold">{val}</span>
                            </span>
                          );
                        })}
                    </div>
                  )}

                  {files.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border pt-3">
                      {files.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => void openFile(f.storage_path)}
                          className="inline-flex max-w-[220px] items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-1 text-xs transition hover:border-primary/40 hover:text-primary"
                        >
                          {f.mime_type?.startsWith("image/") ? (
                            <ImageIcon className="size-3 shrink-0" />
                          ) : (
                            <FileText className="size-3 shrink-0" />
                          )}
                          <span className="truncate">{f.file_name}</span>
                          <Download className="size-3 shrink-0 opacity-60" />
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
