import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Building2, Plus } from "lucide-react";

export type ScheduleForAttach = {
  id: string;
  title: string;
  deal_id: string | null;
  estimate_id: string | null;
};

/**
 * Every schedule belongs to a project. This dialog links a schedule to an
 * existing project, or spins up a new one from the schedule's own details.
 */
export function AttachScheduleProjectDialog({
  schedule,
  onClose,
  onAttached,
}: {
  schedule: ScheduleForAttach | null;
  onClose: () => void;
  onAttached?: (projectId: string) => void;
}) {
  const qc = useQueryClient();
  const open = !!schedule;
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [selected, setSelected] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);

  const { data: projects = [], isLoading } = useQuery({
    queryKey: ["attachable-projects"],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("projects")
        .select("id, name, status")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  useEffect(() => {
    if (!open) return;
    setSelected(null);
    setNewName(schedule?.title?.replace(/\s+—\s+Construction Schedule$/i, "") ?? "");
    setMode(projects.length ? "existing" : "new");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, schedule?.id, projects.length === 0]);

  const attach = async () => {
    if (!schedule) return;
    setBusy(true);
    try {
      let projectId = selected;

      if (mode === "new") {
        const name = newName.trim();
        if (!name) {
          toast.error("Give the project a name first.");
          setBusy(false);
          return;
        }
        const { data: auth } = await supabase.auth.getUser();
        const userId = auth.user?.id;
        if (!userId) throw new Error("You're signed out — sign in again to continue.");
        const { data: created, error: createErr } = await supabase
          .from("projects")
          .insert({
            name,
            owner_id: userId,
            deal_id: schedule.deal_id,
            source_deal_id: schedule.deal_id,
            estimate_id: schedule.estimate_id,
          })
          .select("id")
          .single();
        if (createErr) throw new Error(createErr.message);
        projectId = created.id;
      }

      if (!projectId) {
        toast.error("Pick a project to attach this schedule to.");
        setBusy(false);
        return;
      }

      const { error } = await supabase
        .from("schedules")
        .update({ project_id: projectId })
        .eq("id", schedule.id);
      if (error) throw new Error(error.message);

      await Promise.all([
        qc.invalidateQueries({ queryKey: ["schedules-index"] }),
        qc.invalidateQueries({ queryKey: ["projects"] }),
      ]);
      toast.success("Schedule attached to project");
      onAttached?.(projectId);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't attach the schedule");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Attach to a project</DialogTitle>
          <DialogDescription>
            Every schedule lives under a project so the construction work stays tied to
            the property it belongs to.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="inline-flex rounded-lg border border-border bg-muted/40 p-1">
            {(["existing", "new"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`px-3 py-1.5 text-xs font-display font-bold uppercase tracking-wider rounded-md transition ${
                  mode === m
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {m === "existing" ? "Existing project" : "New project"}
              </button>
            ))}
          </div>

          {mode === "existing" ? (
            isLoading ? (
              <p className="text-sm text-muted-foreground py-6 text-center">Loading projects…</p>
            ) : projects.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">
                You don't have any projects yet — create one instead.
              </p>
            ) : (
              <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                {projects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelected(p.id)}
                    className={`w-full flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition ${
                      selected === p.id
                        ? "border-primary/60 bg-primary/5"
                        : "border-border bg-card hover:border-primary/30"
                    }`}
                  >
                    <Building2 className="size-4 shrink-0 text-muted-foreground" />
                    <span className="flex-1 truncate text-sm font-medium">{p.name}</span>
                    <span className="text-[10px] font-mono uppercase text-muted-foreground">
                      {p.status}
                    </span>
                  </button>
                ))}
              </div>
            )
          ) : (
            <div>
              <Label className="text-[10px] font-mono uppercase text-muted-foreground">
                Project name
              </Label>
              <Input
                className="mt-1"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="123 Main St"
              />
              <p className="mt-2 text-xs text-muted-foreground">
                We'll carry over the deal and estimate this schedule is already linked to.
              </p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void attach()} disabled={busy}>
            {mode === "new" ? (
              <>
                <Plus className="size-4" /> Create & attach
              </>
            ) : (
              "Attach schedule"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
