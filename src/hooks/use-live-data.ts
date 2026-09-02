import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/**
 * Keeps a screen's react-query cache in sync with the database in real time.
 *
 * Any insert/update/delete on the given tables invalidates every cached query
 * except the ones listed in `exclude` (the Foreman daily briefing is generated
 * once a day and must not be refetched on every row change).
 *
 * A slow interval + tab-focus refresh acts as a safety net for environments
 * where realtime delivery is unavailable.
 */
export function useLiveData(options?: {
  tables?: string[];
  exclude?: string[];
  intervalMs?: number;
}) {
  const qc = useQueryClient();
  const tables = options?.tables ?? DEFAULT_TABLES;
  const exclude = options?.exclude ?? [];
  const intervalMs = options?.intervalMs ?? 60_000;

  const tablesKey = tables.join(",");
  const excludeKey = exclude.join(",");

  useEffect(() => {
    const excluded = excludeKey ? excludeKey.split(",") : [];
    const refresh = () => {
      qc.invalidateQueries({
        predicate: (query) => {
          const head = query.queryKey?.[0];
          return typeof head === "string" ? !excluded.includes(head) : true;
        },
      });
    };

    const channel = supabase.channel(`live-data-${tablesKey}`);
    for (const table of tablesKey.split(",")) {
      channel.on(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        "postgres_changes" as any,
        { event: "*", schema: "public", table },
        refresh,
      );
    }
    channel.subscribe();

    const timer = window.setInterval(refresh, intervalMs);
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      void supabase.removeChannel(channel);
    };
  }, [qc, tablesKey, excludeKey, intervalMs]);
}

export const DEFAULT_TABLES = [
  "deals",
  "projects",
  "estimates",
  "estimate_items",
  "schedules",
  "schedule_tasks",
  "tasks",
  "deal_checklist_items",
  "orders",
  "daily_logs",
];
