import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Loader2, Plus, RotateCcw, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import {
  usePipelineStages,
  useStageActions,
  stageAccent,
  deduplicateStages,
  isValidStageName,
  type PipelineStageRow,
} from "@/hooks/use-pipeline-stages";

export function PipelineStageEditor({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { stages, isLoading, error, refetch } = usePipelineStages();
  const { create, rename, reorder, remove, resetToDefaults } = useStageActions();
  const [draft, setDraft] = useState<PipelineStageRow[]>([]);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);

  // Key off a stable signature so an empty/refetched list can't re-trigger
  // setState on every render.
  const stageSignature = stages.map((s) => `${s.id}:${s.name}:${s.position}`).join("|");
  useEffect(() => {
    if (open) setDraft(deduplicateStages(stages));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, stageSignature]);


  const run = async (fn: () => Promise<void>, okMsg?: string) => {
    setBusy(true);
    try {
      await fn();
      if (okMsg) toast.success(okMsg);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const move = (idx: number, dir: -1 | 1) => {
    const next = [...draft];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    setDraft(next);
    void run(() => reorder(next));
  };

  const handleDelete = async (stage: PipelineStageRow) => {
    const stageName = stage.name.trim();
    const { count } = await supabase
      .from("deals")
      .select("id", { count: "exact", head: true })
      .eq("status", stageName);
    const others = draft.filter((s) => s.name.trim().toLowerCase() !== stageName.toLowerCase());
    if (others.length === 0) {
      toast.error("You need at least one stage.");
      return;
    }
    let moveTo: string | null = null;
    if ((count ?? 0) > 0) {
      moveTo = others[0].name;
      const ok = window.confirm(
        `${count} deal${count === 1 ? "" : "s"} are in "${stageName}". They'll be moved to "${moveTo}". Continue?`,
      );
      if (!ok) return;
    }
    // Optimistically update draft
    const prevDraft = draft;
    setDraft(others);
    try {
      await run(() => remove(stage, moveTo), "Stage removed");
    } catch {
      setDraft(prevDraft);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display">Manage deal stages</DialogTitle>
          <DialogDescription>
            Rename, reorder, add or remove the stages in your pipeline. Deals move with their stage.
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="py-8 flex justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : error ? (
          <div className="py-6 text-center space-y-3">
            <p className="text-sm text-muted-foreground">
              We couldn't load your pipeline stages just now.
            </p>
            <Button variant="secondary" onClick={() => void refetch()}>
              Try again
            </Button>
          </div>
        ) : (

          <div className="space-y-2 max-h-[45vh] overflow-y-auto pr-1">
            {draft.map((stage, i) => (
              <div key={stage.id} className="flex items-center gap-2 rounded-lg border border-border bg-card px-2 py-1.5">
                <span className={`size-2.5 shrink-0 rounded-full ${stageAccent(stage.name, i)}`} />
                <Input
                  defaultValue={stage.name}
                  disabled={busy}
                  className="h-8 border-0 bg-transparent px-1 shadow-none focus-visible:ring-1"
                  onBlur={(e) => {
                    const v = e.target.value.trim();
                    if (v && v !== stage.name) {
                      if (!isValidStageName(v)) {
                        toast.error("Please enter a valid stage name (not a property address or invalid format).");
                        e.target.value = stage.name;
                        return;
                      }
                      setDraft((prev) => prev.map((s) => (s.id === stage.id ? { ...s, name: v } : s)));
                      void run(() => rename(stage.id, stage.name, v), "Stage renamed");
                    } else e.target.value = stage.name;
                  }}
                />
                <button
                  aria-label="Move up"
                  disabled={busy || i === 0}
                  onClick={() => move(i, -1)}
                  className="p-1.5 rounded-md hover:bg-accent/60 disabled:opacity-30"
                >
                  <ArrowUp className="size-3.5" />
                </button>
                <button
                  aria-label="Move down"
                  disabled={busy || i === draft.length - 1}
                  onClick={() => move(i, 1)}
                  className="p-1.5 rounded-md hover:bg-accent/60 disabled:opacity-30"
                >
                  <ArrowDown className="size-3.5" />
                </button>
                <button
                  aria-label="Delete stage"
                  disabled={busy}
                  onClick={() => void handleDelete(stage)}
                  className="p-1.5 rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-30"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2 pt-1">
          <Input
            value={newName}
            disabled={busy}
            placeholder="New stage name"
            className="h-9"
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && newName.trim()) {
                const clean = newName.trim();
                if (!isValidStageName(clean)) {
                  toast.error("Please enter a valid stage name (not a property address or invalid format).");
                  return;
                }
                if (draft.some((s) => s.name.trim().toLowerCase() === clean.toLowerCase())) {
                  toast.error(`A stage named "${clean}" already exists.`);
                  return;
                }
                void run(() => create(clean, draft.length), "Stage added").then(() => setNewName(""));
              }
            }}
          />
          <Button
            variant="secondary"
            disabled={busy || !newName.trim()}
            onClick={() => {
              const clean = newName.trim();
              if (!isValidStageName(clean)) {
                toast.error("Please enter a valid stage name (not a property address or invalid format).");
                return;
              }
              if (draft.some((s) => s.name.trim().toLowerCase() === clean.toLowerCase())) {
                toast.error(`A stage named "${clean}" already exists.`);
                return;
              }
              void run(() => create(clean, draft.length), "Stage added").then(() => setNewName(""));
            }}
          >
            <Plus className="size-4" /> Add
          </Button>
        </div>

        <DialogFooter className="sm:justify-between">
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              if (!window.confirm("Reset to the Builtraa default stages?")) return;
              void run(() => resetToDefaults(), "Stages reset");
            }}
          >
            <RotateCcw className="size-4" /> Reset to defaults
          </Button>
          <Button onClick={() => onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
