import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Sparkles, CheckCircle2, Trash2, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useIsHomeowner } from "@/hooks/use-user-type";
import { ScheduleBuilderChat } from "@/components/schedule-builder-chat";

export function ScheduleTrigger({
  estimateId,
  disabled,
  disabledReason,
}: {
  estimateId: string | null;
  disabled?: boolean;
  disabledReason?: string;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isHomeowner = useIsHomeowner();
  const scheduleLabel = isHomeowner ? "Your Build Timeline" : "Project Schedule";

  const { data: existing } = useQuery({
    queryKey: ["schedule_by_estimate", estimateId],
    enabled: !!estimateId,
    queryFn: async () => {
      const { data } = await supabase
        .from("schedules")
        .select("id, title, start_date, created_at")
        .eq("estimate_id", estimateId!)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      return data;
    },
  });

  const del = useMutation({
    mutationFn: async () => {
      if (!existing) return;
      const { error } = await supabase.from("schedules").delete().eq("id", existing.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Schedule deleted");
      setConfirmDelete(false);
      qc.invalidateQueries({ queryKey: ["schedule_by_estimate", estimateId] });
      qc.invalidateQueries({ queryKey: ["schedules-index"] });
      qc.invalidateQueries({ queryKey: ["attached-schedules"] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Failed to delete"),
  });

  const handleClick = () => {
    if (disabled) {
      if (disabledReason) toast.error(disabledReason);
      return;
    }
    setOpen(true);
  };

  // EXISTING SCHEDULE BANNER
  if (existing) {
    return (
      <>
        <div className="w-full bg-emerald-500/10 border border-emerald-500/40 px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="size-10 bg-emerald-500/20 border border-emerald-500/50 flex items-center justify-center shrink-0">
              <CheckCircle2 className="size-5 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <div className="font-display font-bold text-sm uppercase tracking-widest text-emerald-300">
                Schedule Linked to Estimate
              </div>
              <div className="text-xs text-muted-foreground mt-0.5">
                Generated {new Date(existing.created_at).toLocaleDateString()} · starts{" "}
                {new Date(existing.start_date + "T00:00:00Z").toLocaleDateString(undefined, { timeZone: "UTC" })}.
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/schedules/$scheduleId"
              params={{ scheduleId: existing.id }}
              className="inline-flex items-center gap-1.5 text-xs font-mono font-medium uppercase bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 px-3 py-1.5 rounded transition"
            >
              Open Schedule →
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setOpen(true)}
              className="text-xs font-mono uppercase h-8"
              title="Regenerate with Foreman"
            >
              <RefreshCw className="size-3 mr-1" /> Regenerate
            </Button>
            <button
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1 text-[10px] font-mono uppercase text-rose-400 hover:text-rose-300 whitespace-nowrap border border-rose-500/30 rounded px-2 py-1.5"
            >
              <Trash2 className="size-3" /> Delete
            </button>
          </div>
        </div>

        <ScheduleBuilderChat
          open={open}
          onOpenChange={setOpen}
          preselectedEstimateId={estimateId}
        />

        <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Delete this schedule?</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              This permanently removes the schedule and all of its tasks (including draw requests).
              You can then generate a fresh one with Foreman.
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirmDelete(false)} disabled={del.isPending}>
                Cancel
              </Button>
              <Button variant="destructive" onClick={() => del.mutate()} disabled={del.isPending}>
                {del.isPending ? "Deleting…" : "Delete schedule"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  // NO SCHEDULE YET — Foreman schedule create banner
  return (
    <>
      <button
        onClick={handleClick}
        className={cn(
          "w-full text-left bg-accent-yellow/10 hover:bg-accent-yellow/15 border border-accent-yellow/40 px-6 py-4 flex items-center gap-4 transition-colors",
          disabled && "opacity-60 cursor-not-allowed hover:bg-accent-yellow/10",
        )}
      >
        <div className="size-10 bg-accent-yellow/20 border border-accent-yellow/50 flex items-center justify-center shrink-0">
          <Sparkles className="size-5 text-accent-yellow" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-display font-bold text-sm uppercase tracking-widest text-accent-yellow">
            Generate {scheduleLabel} with Foreman
          </div>
          <div className="text-xs text-muted-foreground mt-0.5">
            {disabled
              ? (disabledReason ?? "Attach an estimate to enable")
              : "Generate a complete construction schedule from raw land to CO utilizing Foreman AI & your estimate"}
          </div>
        </div>
        <div className="text-[10px] font-mono uppercase text-accent-yellow whitespace-nowrap">
          Build Schedule →
        </div>
      </button>

      <ScheduleBuilderChat
        open={open}
        onOpenChange={setOpen}
        preselectedEstimateId={estimateId}
      />
    </>
  );
}
