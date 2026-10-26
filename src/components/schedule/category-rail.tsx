import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Plus, Trash2, FolderPlus, Layers, ChevronUp, ChevronDown } from "lucide-react";
import { CATEGORY_COLORS, CATEGORY_COLOR_CLASS, type ScheduleCategory } from "@/lib/schedule-types";

/**
 * Sticky category rail — always reachable while the schedule scrolls, so a user
 * can create their own categories and drop tasks into them at any time.
 */
export function CategoryRail({
  categories, counts, scheduleId, ownerId, activeId, onSelect, onAddTask, totalTasks,
}: {
  categories: ScheduleCategory[];
  counts: Record<string, number>;
  scheduleId: string;
  ownerId: string;
  activeId: string | "all";
  onSelect: (id: string | "all") => void;
  onAddTask: (categoryId: string | null) => void;
  totalTasks?: number;
}) {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");

  const refresh = () => qc.invalidateQueries({ queryKey: ["schedule_categories", scheduleId] });

  const moveStep = async (idx: number, direction: "up" | "down") => {
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= categories.length) return;
    const catA = categories[idx];
    const catB = categories[targetIdx];
    const posA = catA.position ?? idx;
    const posB = catB.position ?? targetIdx;

    if (posA !== posB) {
      await Promise.all([
        supabase.from("schedule_categories").update({ position: posB } as never).eq("id", catA.id),
        supabase.from("schedule_categories").update({ position: posA } as never).eq("id", catB.id),
      ]);
    } else {
      const reordered = [...categories];
      const [moved] = reordered.splice(idx, 1);
      reordered.splice(targetIdx, 0, moved);
      await Promise.all(
        reordered.map((c, i) =>
          supabase.from("schedule_categories").update({ position: i * 10 } as never).eq("id", c.id)
        )
      );
    }
    refresh();
  };

  const create = async () => {
    const n = name.trim();
    if (!n) return;
    const { error } = await supabase.from("schedule_categories").insert({
      owner_id: ownerId,
      schedule_id: scheduleId,
      name: n,
      color: CATEGORY_COLORS[categories.length % CATEGORY_COLORS.length],
      position: categories.length,
    } as never);
    if (error) return toast.error(error.message);
    setName("");
    setAdding(false);
    refresh();
    toast.success(`Category "${n}" created`);
  };

  const remove = async (id: string) => {
    const { error } = await supabase.from("schedule_categories").delete().eq("id", id);
    if (error) return toast.error(error.message);
    refresh();
    qc.invalidateQueries({ queryKey: ["schedule_tasks", scheduleId] });
  };

  const total = totalTasks ?? Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <aside className="lg:sticky lg:top-20 lg:self-start w-full lg:w-[230px] shrink-0">
      <div className="border border-border rounded-lg bg-card overflow-hidden">
        <div className="px-3 py-2.5 border-b border-border flex items-center gap-2">
          <Layers className="size-3.5 text-muted-foreground" />
          <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Categories</span>
        </div>

        <div className="max-h-[45vh] lg:max-h-[55vh] overflow-y-auto">
          <button
            onClick={() => onSelect("all")}
            className={cn(
              "w-full px-3 py-2 flex items-center justify-between text-xs hover:bg-muted/20",
              activeId === "all" && "bg-accent-yellow/10 text-accent-yellow",
            )}
          >
            <span>All tasks</span>
            <span className="font-mono tabular-nums text-muted-foreground">{total}</span>
          </button>

          {categories.map((c, idx) => (
            <div
              key={c.id}
              className={cn(
                "group px-3 py-2 flex items-center gap-2 text-xs hover:bg-muted/20",
                activeId === c.id && "bg-accent-yellow/10",
              )}
            >
              <span className={cn("size-2 rounded-full shrink-0", CATEGORY_COLOR_CLASS[c.color] ?? "bg-slate-500")} />
              <button onClick={() => onSelect(c.id)} className="flex-1 text-left truncate">
                {c.name}
              </button>
              <span className="font-mono tabular-nums text-muted-foreground">{counts[c.id] ?? 0}</span>
              <div className="flex items-center opacity-0 group-hover:opacity-100 transition-opacity">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveStep(idx, "up")}
                  className="text-muted-foreground hover:text-foreground disabled:opacity-20 p-0.5"
                  title="Move category up"
                >
                  <ChevronUp className="size-3" />
                </button>
                <button
                  type="button"
                  disabled={idx === categories.length - 1}
                  onClick={() => moveStep(idx, "down")}
                  className="text-muted-foreground hover:text-foreground disabled:opacity-20 p-0.5"
                  title="Move category down"
                >
                  <ChevronDown className="size-3" />
                </button>
              </div>
              <button
                onClick={() => onAddTask(c.id)}
                className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-accent-yellow"
                title="Add task in this category"
              >
                <Plus className="size-3" />
              </button>
              <button
                onClick={() => remove(c.id)}
                className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive"
                title="Delete category"
              >
                <Trash2 className="size-3" />
              </button>
            </div>
          ))}
        </div>

        <div className="p-2 border-t border-border space-y-2">
          {adding ? (
            <div className="space-y-2">
              <Input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") create();
                  if (e.key === "Escape") { setAdding(false); setName(""); }
                }}
                placeholder="Category name"
                className="h-8 text-xs"
              />
              <div className="flex gap-2">
                <Button size="sm" className="flex-1" onClick={create}>Create</Button>
                <Button size="sm" variant="ghost" onClick={() => { setAdding(false); setName(""); }}>Cancel</Button>
              </div>
            </div>
          ) : (
            <>
              <Button size="sm" variant="outline" className="w-full" onClick={() => setAdding(true)}>
                <FolderPlus className="size-3.5 mr-1.5" /> New category
              </Button>
              <Button size="sm" variant="ghost" className="w-full" onClick={() => onAddTask(activeId === "all" ? null : activeId)}>
                <Plus className="size-3.5 mr-1.5" /> New task
              </Button>
            </>
          )}
        </div>
      </div>
    </aside>
  );
}
