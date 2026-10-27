import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Search } from "lucide-react";
import { TopBar } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DailyLogChat } from "@/components/daily-log-chat";
import { DailyLogFeed, useDailyLogs } from "@/components/daily-log-feed";
import { supabase } from "@/integrations/supabase/client";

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
  const [foremanOpen, setForemanOpen] = useState(false);
  const [logDate, setLogDate] = useState(new Date().toISOString().slice(0, 10));
  const [logNotes, setLogNotes] = useState("");
  const qc = useQueryClient();
  const createLog = useMutation({
    mutationFn: async () => {
      const notes = logNotes.trim();
      if (!notes) throw new Error("Enter the daily log note first.");
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) throw new Error("Sign in again to post a daily log.");
      const { data: profile } = await supabase.from("profiles").select("full_name, display_name").eq("id", user.id).maybeSingle();
      const authorName = profile?.full_name?.trim() || profile?.display_name?.trim() || user.email?.split("@")[0] || "Team member";
      const { error } = await supabase.from("daily_logs").insert({
        owner_id: user.id, project_id: null, deal_id: null, log_date: logDate,
        author_name: authorName, notes, structured: { work_completed: notes }, status: "posted",
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["daily-logs"] });
      setLogNotes("");
      setComposerOpen(false);
      toast.success("Daily log posted");
    },
    onError: (error: Error) => toast.error("Could not post daily log", { description: error.message }),
  });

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
          Post a field note directly, or use Foreman for guided follow-up questions and photo attachments.
        </p>
        <div className="mb-5 flex justify-end">
          <Button variant="outline" size="sm" onClick={() => setForemanOpen(true)}>Write with Foreman</Button>
        </div>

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

      <Dialog open={composerOpen} onOpenChange={setComposerOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Post a daily log</DialogTitle>
            <DialogDescription>Write the final field note and add it to the daily log feed.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2"><Label htmlFor="daily-log-date">Log date</Label><Input id="daily-log-date" type="date" value={logDate} onChange={(e) => setLogDate(e.target.value)} /></div>
            <div className="space-y-2"><Label htmlFor="daily-log-notes">Daily note</Label><Textarea id="daily-log-notes" rows={6} value={logNotes} onChange={(e) => setLogNotes(e.target.value)} placeholder="Work completed, deliveries, inspections, delays, safety, and next steps…" /></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setComposerOpen(false)}>Cancel</Button><Button disabled={!logNotes.trim() || createLog.isPending} onClick={() => createLog.mutate()}>{createLog.isPending ? "Posting…" : "Post log"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <DailyLogChat open={foremanOpen} onOpenChange={setForemanOpen} />
    </>
  );
}
