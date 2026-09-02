import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, Link } from "@tanstack/react-router";
import { Sparkles, Calendar as CalendarIcon, CheckCircle2, Trash2 } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { generateConstructionSchedule } from "@/lib/schedules.functions";
import { autoCreateOrAttachProject } from "@/lib/project-creation.functions";
import { useIsHomeowner } from "@/hooks/use-user-type";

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
  const [date, setDate] = useState<Date | undefined>(new Date());
  const navigate = useNavigate();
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

  const gen = useMutation({
    mutationFn: async () => {
      if (!estimateId) throw new Error("Attach an estimate first");
      if (!date) throw new Error("Pick a start date");
      const iso = format(date, "yyyy-MM-dd");
      return generateConstructionSchedule({ data: { estimateId, startDate: iso } });
    },
    onSuccess: async (res) => {
      toast.success(`Schedule generated · ${res.taskCount} tasks`);
      setOpen(false);
      qc.invalidateQueries({ queryKey: ["schedule_by_estimate", estimateId] });

      // Regeneration guard: if this estimate is already linked to a project,
      // make sure the freshly created schedule rolls up under it and route
      // back to that same project — never create a duplicate.
      try {
        const { data: userRes } = await supabase.auth.getUser();
        const userId = userRes?.user?.id;
        if (estimateId && userId) {
          const { data: estRow } = await supabase
            .from("estimates")
            .select("project_id")
            .eq("id", estimateId)
            .maybeSingle();
          const existingProjectId =
            (estRow as { project_id?: string | null } | null)?.project_id ?? null;

          if (existingProjectId) {
            // Link the new schedule to the existing project and skip creation.
            await supabase
              .from("schedules")
              .update({ project_id: existingProjectId } as never)
              .eq("id", res.scheduleId);
            navigate({
              to: "/projects/$projectId",
              params: { projectId: existingProjectId },
              search: { tab: "schedule" },
            });
            return;
          }

          const result = await autoCreateOrAttachProject({
            data: { estimateId, scheduleId: res.scheduleId, userId },
          });
          if ("projectId" in result && result.projectId) {
            navigate({
              to: "/projects/$projectId",
              params: { projectId: result.projectId },
              search: { tab: "schedule" },
            });
            return;
          }
          if ("error" in result) {
            console.error("[autoCreateOrAttachProject]", result.error);
          }
        }
      } catch (e) {
        console.error("[autoCreateOrAttachProject] threw", e);
      }

      navigate({ to: "/schedules/$scheduleId", params: { scheduleId: res.scheduleId } });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Failed"),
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
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const handleClick = () => {
    if (disabled) {
      if (disabledReason) toast.error(disabledReason);
      return;
    }
    if (existing) return; // banner has its own actions
    setOpen(true);
  };

  // EXISTING SCHEDULE BANNER
  if (existing) {
    return (
      <>
        <div className="w-full bg-emerald-500/10 border border-emerald-500/40 px-6 py-4 flex items-center gap-4">
          <div className="size-10 bg-emerald-500/20 border border-emerald-500/50 flex items-center justify-center shrink-0">
            <CheckCircle2 className="size-5 text-emerald-400" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-display font-bold text-sm uppercase tracking-widest text-emerald-300">
              Schedule Already Exists
            </div>
            <div className="text-xs text-muted-foreground mt-0.5">
              Generated {new Date(existing.created_at).toLocaleDateString()} · starts{" "}
              {new Date(existing.start_date + "T00:00:00Z").toLocaleDateString()}. Delete it to create a new one.
            </div>
          </div>
          <Link
            to="/schedules/$scheduleId"
            params={{ scheduleId: existing.id }}
            className="text-[10px] font-mono uppercase text-emerald-300 hover:underline whitespace-nowrap"
          >
            Open →
          </Link>
          <button
            onClick={() => setConfirmDelete(true)}
            className="inline-flex items-center gap-1 text-[10px] font-mono uppercase text-rose-400 hover:text-rose-300 whitespace-nowrap border border-rose-500/30 rounded px-2 py-1"
          >
            <Trash2 className="size-3" /> Delete
          </button>
        </div>

        <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Delete this schedule?</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              This permanently removes the schedule and all of its tasks (including draw requests).
              You can then generate a fresh one.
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

  // NO SCHEDULE YET — original create banner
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
            Generate {scheduleLabel}
          </div>
          <div className="text-xs text-muted-foreground mt-0.5">
            {disabled
              ? (disabledReason ?? "Attach an estimate to enable")
              : "Generate a construction schedule from this estimate in seconds"}
          </div>
        </div>
        <div className="text-[10px] font-mono uppercase text-accent-yellow whitespace-nowrap">
          Create Schedule →
        </div>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Generate Construction Schedule</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-sm text-muted-foreground">
              The scope and categories from the linked estimate will be sent to the
              Hivesta scheduling engine to produce a phased SFR construction schedule.
            </p>
            <div className="space-y-1.5">
              <Label>Project start date</Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className={cn(
                      "w-full justify-start text-left font-normal",
                      !date && "text-muted-foreground",
                    )}
                  >
                    <CalendarIcon className="mr-2 size-4" />
                    {date ? format(date, "PPP") : <span>Pick a date</span>}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={date}
                    onSelect={setDate}
                    autoFocus
                    className={cn("p-3 pointer-events-auto")}
                  />
                </PopoverContent>
              </Popover>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={gen.isPending}>
              Cancel
            </Button>
            <Button onClick={() => gen.mutate()} disabled={gen.isPending || !date}>
              <Sparkles className="size-3.5 mr-1.5" />
              {gen.isPending ? "Generating…" : "Generate schedule"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
