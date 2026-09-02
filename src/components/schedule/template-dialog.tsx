import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Loader2, LayoutTemplate, Save } from "lucide-react";
import { addDays } from "@/lib/schedule-graph";
import { CATEGORY_COLORS, type ScheduleCategory, type ScheduleTask } from "@/lib/schedule-types";

type TemplateRow = {
  id: string;
  name: string;
  description: string | null;
  is_builtin: boolean;
};

export function TemplateDialog({
  open, onOpenChange, scheduleId, ownerId, scheduleStart, tasks, categories, onImported,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  scheduleId: string;
  ownerId: string;
  scheduleStart: string;
  tasks: ScheduleTask[];
  categories: ScheduleCategory[];
  onImported: () => void;
}) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<"import" | "save">("import");
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saveDesc, setSaveDesc] = useState("");

  const { data: templates = [], isLoading } = useQuery({
    queryKey: ["schedule_templates"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("schedule_templates")
        .select("id, name, description, is_builtin")
        .order("is_builtin", { ascending: false })
        .order("name");
      if (error) throw error;
      return (data ?? []) as TemplateRow[];
    },
    enabled: open,
  });

  const importTemplate = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const { data: rows, error } = await supabase
        .from("schedule_template_tasks")
        .select("*")
        .eq("template_id", selected)
        .order("sort_order");
      if (error) throw error;
      if (!rows?.length) throw new Error("This template has no tasks.");

      // Ensure a category exists for every category name in the template.
      const byName = new Map(categories.map((c) => [c.name.toLowerCase(), c.id]));
      const missing = [...new Set(rows.map((r) => r.category_name))].filter(
        (n) => !byName.has(n.toLowerCase()),
      );
      if (missing.length) {
        const { data: created, error: cErr } = await supabase
          .from("schedule_categories")
          .insert(
            missing.map((name, i) => ({
              owner_id: ownerId,
              schedule_id: scheduleId,
              name,
              color: CATEGORY_COLORS[(categories.length + i) % CATEGORY_COLORS.length],
              position: categories.length + i,
            })) as never,
          )
          .select("id, name");
        if (cErr) throw cErr;
        for (const c of created ?? []) byName.set(c.name.toLowerCase(), c.id);
      }

      let sort = tasks.length;
      const inserts = rows.map((r) => {
        const start = addDays(scheduleStart, r.offset_days);
        return {
          schedule_id: scheduleId,
          owner_id: ownerId,
          category_id: byName.get(r.category_name.toLowerCase()) ?? null,
          phase: r.category_name,
          name: r.name,
          description: r.description,
          cost_code: r.cost_code,
          task_type: r.task_type,
          start_date: start,
          end_date: addDays(start, Math.max(1, r.duration_days) - 1),
          duration_days: Math.max(1, r.duration_days),
          status: "Open",
          sort_order: sort++,
        };
      });

      const { error: iErr } = await supabase.from("schedule_tasks").insert(inserts as never);
      if (iErr) throw iErr;

      toast.success(`Imported ${inserts.length} tasks`);
      onImported();
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Import failed");
    } finally {
      setBusy(false);
    }
  };

  const saveAsTemplate = async () => {
    const name = saveName.trim();
    if (!name) return toast.error("Name your template first");
    if (!tasks.length) return toast.error("This schedule has no tasks to save");
    setBusy(true);
    try {
      const { data: tpl, error } = await supabase
        .from("schedule_templates")
        .insert({ owner_id: ownerId, name, description: saveDesc.trim() || null } as never)
        .select("id")
        .single();
      if (error) throw error;

      const catName = (id: string | null, phase: string) =>
        categories.find((c) => c.id === id)?.name ?? phase ?? "General";

      const rows = tasks.map((t, i) => ({
        template_id: tpl.id,
        owner_id: ownerId,
        category_name: catName(t.category_id, t.phase),
        name: t.name,
        description: t.description,
        cost_code: t.cost_code,
        task_type: t.task_type,
        duration_days: t.duration_days,
        offset_days: Math.max(
          0,
          Math.round(
            (new Date(t.start_date + "T00:00:00Z").getTime() -
              new Date(scheduleStart + "T00:00:00Z").getTime()) /
              86400000,
          ),
        ),
        sort_order: i,
      }));
      const { error: tErr } = await supabase.from("schedule_template_tasks").insert(rows as never);
      if (tErr) throw tErr;

      qc.invalidateQueries({ queryKey: ["schedule_templates"] });
      toast.success(`Saved "${name}" as a template`);
      setSaveName("");
      setSaveDesc("");
      setTab("import");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save template");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display uppercase tracking-widest text-base">
            Schedule templates
          </DialogTitle>
          <DialogDescription>
            Start from a saved schedule, or save this one to reuse on the next build.
          </DialogDescription>
        </DialogHeader>

        <div className="inline-flex border border-border rounded self-start">
          {(["import", "save"] as const).map((k) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={cn(
                "px-3 py-1.5 text-xs font-mono uppercase",
                tab === k ? "bg-accent-yellow/15 text-accent-yellow" : "text-muted-foreground",
              )}
            >
              {k === "import" ? "Import" : "Save current"}
            </button>
          ))}
        </div>

        {tab === "import" ? (
          <div className="space-y-2 max-h-[45vh] overflow-y-auto">
            {isLoading && <div className="text-sm text-muted-foreground">Loading templates…</div>}
            {!isLoading && templates.length === 0 && (
              <div className="text-sm text-muted-foreground">
                No templates yet — save this schedule as one to get started.
              </div>
            )}
            {templates.map((t) => (
              <button
                key={t.id}
                onClick={() => setSelected(t.id)}
                className={cn(
                  "w-full text-left border rounded-lg p-3 hover:border-accent-yellow/50",
                  selected === t.id ? "border-accent-yellow bg-accent-yellow/5" : "border-border",
                )}
              >
                <div className="flex items-center gap-2">
                  <LayoutTemplate className="size-3.5 text-muted-foreground" />
                  <span className="text-sm font-medium">{t.name}</span>
                  {t.is_builtin && (
                    <span className="text-[9px] font-mono uppercase border border-border rounded px-1.5 py-0.5 text-muted-foreground">
                      BuildOS
                    </span>
                  )}
                </div>
                {t.description && (
                  <p className="text-xs text-muted-foreground mt-1">{t.description}</p>
                )}
              </button>
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            <Input
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder="Template name (e.g. Single-family slab build)"
            />
            <Textarea
              value={saveDesc}
              onChange={(e) => setSaveDesc(e.target.value)}
              placeholder="What is this template for?"
              rows={3}
            />
            <p className="text-xs text-muted-foreground">
              Saves {tasks.length} tasks with their categories, durations, and offsets from the
              schedule start date.
            </p>
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          {tab === "import" ? (
            <Button onClick={importTemplate} disabled={!selected || busy}>
              {busy && <Loader2 className="size-3.5 mr-1.5 animate-spin" />} Import tasks
            </Button>
          ) : (
            <Button onClick={saveAsTemplate} disabled={busy}>
              {busy ? <Loader2 className="size-3.5 mr-1.5 animate-spin" /> : <Save className="size-3.5 mr-1.5" />}
              Save template
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
