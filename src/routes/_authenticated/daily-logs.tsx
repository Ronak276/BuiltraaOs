import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import { TopBar } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DailyLogChat } from "@/components/daily-log-chat";
import { DailyLogFeed, useDailyLogs } from "@/components/daily-log-feed";

export const Route = createFileRoute("/_authenticated/daily-logs")({
  head: () => ({
    meta: [
      { title: "BuildOS — Daily Logs" },
      {
        name: "description",
        content:
          "Daily field logs for every job — written with Foreman, who asks for the details you leave out so each day's record is complete.",
      },
      { property: "og:title", content: "BuildOS — Daily Logs" },
      {
        property: "og:description",
        content: "A complete day-by-day field record for every project, captured in a short chat with Foreman.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DailyLogsPage,
});

function DailyLogsPage() {
  const { data: logs = [], isLoading } = useDailyLogs();
  const [q, setQ] = useState("");
  const [composerOpen, setComposerOpen] = useState(false);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return logs;
    return logs.filter((l) =>
      [
        l.notes,
        l.author_name ?? "",
        l.project?.name ?? "",
        l.deal ? [l.deal.address, l.deal.city, l.deal.state].filter(Boolean).join(" ") : "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(term),
    );
  }, [logs, q]);

  return (
    <>
      <TopBar
        title="Daily Logs"
        action={
          <Button size="sm" onClick={() => setComposerOpen(true)}>
            <Plus className="size-4" />
            <span className="hidden sm:inline">New log</span>
          </Button>
        }
      />

      <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 lg:px-8">
        <p className="mb-5 text-sm text-muted-foreground">
          Write the day's note however you want — field work, design, permitting, whatever
          happened. Foreman asks follow-ups about what you actually wrote and reads any photos
          you attach.
        </p>

        {logs.length > 0 && (
          <div className="relative mb-5">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search logs by job, person or what happened…"
              className="pl-9"
            />
          </div>
        )}

        <DailyLogFeed
          logs={filtered}
          isLoading={isLoading}
          emptyTitle={q ? "No logs match that search" : "No daily logs yet"}
          emptyBody={
            q
              ? "Try a different job name, person or keyword."
              : "Start today's log and Foreman will interview you for the details — who was on site, what got done, deliveries, inspections, delays and next steps."
          }
        />
      </div>

      <DailyLogChat open={composerOpen} onOpenChange={setComposerOpen} />
    </>
  );
}
