import { useState, useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { dedupeProjectsForPicker, type ProjectPickerRow } from "@/lib/project-picker";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Loader2, Calendar, User, FolderKanban, CheckCircle2 } from "lucide-react";

export interface CreateTaskDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (taskId: string) => void;
  defaultProjectId?: string;
}

export function CreateTaskDialog({
  open,
  onOpenChange,
  onCreated,
  defaultProjectId,
}: CreateTaskDialogProps) {
  const qc = useQueryClient();

  const [title, setTitle] = useState("");
  const [projectId, setProjectId] = useState<string>("");
  const [newProjectName, setNewProjectName] = useState("");
  const [isCreatingNewProject, setIsCreatingNewProject] = useState(false);
  const [assignee, setAssignee] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [status, setStatus] = useState<"todo" | "in_progress">("todo");
  const [submitting, setSubmitting] = useState(false);

  // Projects only — never union deals. Deal conversion creates a project
  // named after the address, so an unfiltered list looks like duplicates.
  const { data: projectRows = [], isLoading: projectsLoading } = useQuery({
    queryKey: ["projects", "create-task"],
    enabled: open,
    queryFn: async () => {
      const db = supabase as unknown as { from: (t: string) => any };
      const full = await db
        .from("projects")
        .select("id, name, status, deal_id, source_deal_id, created_at, parent_project_id, is_parent, lot_number")
        .order("name", { ascending: true });
      if (!full.error) return (full.data ?? []) as ProjectPickerRow[];

      const { data, error } = await supabase
        .from("projects")
        .select("id, name, status, deal_id, source_deal_id, created_at")
        .order("name", { ascending: true });
      if (error) throw error;
      return (data ?? []) as ProjectPickerRow[];
    },
  });

  const projects = useMemo(() => {
    const unique = dedupeProjectsForPicker(projectRows);
    if (defaultProjectId && !unique.some((p) => p.id === defaultProjectId)) {
      const extra = projectRows.find((p) => p.id === defaultProjectId);
      if (extra) return [extra, ...unique];
    }
    return unique;
  }, [projectRows, defaultProjectId]);

  // Fetch team members for assignee dropdown
  const { data: teamMembers = [] } = useQuery({
    queryKey: ["team-members-list"],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, full_name, display_name")
        .order("full_name", { ascending: true });
      if (error) return [];
      return (data ?? [])
        .map((p) => p.full_name || p.display_name || "")
        .filter(Boolean);
    },
  });

  // Initialize selected project
  useEffect(() => {
    if (!open) {
      setTitle("");
      setNewProjectName("");
      setIsCreatingNewProject(false);
      setAssignee("");
      setDueDate("");
      setStatus("todo");
      return;
    }

    if (defaultProjectId) {
      setProjectId(defaultProjectId);
      setIsCreatingNewProject(false);
    } else if (projects.length > 0 && (!projectId || !projects.some((p) => p.id === projectId))) {
      setProjectId(projects[0].id);
      setIsCreatingNewProject(false);
    } else if (projects.length === 0 && !projectsLoading) {
      setIsCreatingNewProject(true);
    }
  }, [open, defaultProjectId, projects, projectsLoading]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Please enter a task title");
      return;
    }

    setSubmitting(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("You must be signed in to create a task");

      let targetProjectId = projectId;

      // Create a project on the fly if needed
      if (isCreatingNewProject || !targetProjectId) {
        const pName = newProjectName.trim() || (title.trim() ? `${title.trim().slice(0, 30)} Project` : "New Project");
        const { data: newP, error: pErr } = await supabase
          .from("projects")
          .insert({
            name: pName,
            owner_id: user.id,
            status: "active",
          })
          .select()
          .single();

        if (pErr) throw pErr;
        targetProjectId = newP.id;
        qc.invalidateQueries({ queryKey: ["projects"] });
      }

      const { data: newTask, error: tErr } = await supabase
        .from("tasks")
        .insert({
          title: title.trim(),
          project_id: targetProjectId,
          owner_id: user.id,
          assignee: assignee.trim() || null,
          due_date: dueDate || null,
          status: status || "todo",
        })
        .select()
        .single();

      if (tErr) throw tErr;

      qc.invalidateQueries({ queryKey: ["tasks-all"] });
      qc.invalidateQueries({ queryKey: ["dash-checklist"] });
      qc.invalidateQueries({ queryKey: ["projects"] });

      toast.success("Task created successfully");
      onOpenChange(false);
      if (newTask?.id) {
        onCreated?.(newTask.id);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to create task");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px] p-6 rounded-2xl border-border bg-card">
        <DialogHeader className="space-y-1">
          <DialogTitle className="font-display font-bold text-xl flex items-center gap-2 text-foreground">
            <CheckCircle2 className="size-5 text-primary" />
            Create Task
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Add a roadmap or action item to your projects and track due dates.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          {/* Task Title */}
          <div className="space-y-1.5">
            <Label htmlFor="task-title" className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
              Task Title <span className="text-destructive">*</span>
            </Label>
            <Input
              id="task-title"
              placeholder="e.g. Order lumber package for framing"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={submitting}
              autoFocus
              className="bg-background"
            />
          </div>

          {/* Project Selection */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <FolderKanban className="size-3.5" /> Project
              </Label>
              {projects.length > 0 && (
                <button
                  type="button"
                  onClick={() => setIsCreatingNewProject(!isCreatingNewProject)}
                  className="text-[11px] font-mono text-primary hover:underline"
                >
                  {isCreatingNewProject ? "Choose existing" : "+ New project"}
                </button>
              )}
            </div>

            {isCreatingNewProject || projects.length === 0 ? (
              <Input
                placeholder="New project name..."
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                disabled={submitting}
                className="bg-background"
              />
            ) : (
              <Select
                value={projectId}
                onValueChange={(val) => {
                  if (val === "__new__") {
                    setIsCreatingNewProject(true);
                  } else {
                    setProjectId(val);
                  }
                }}
                disabled={submitting}
              >
                <SelectTrigger className="w-full bg-background">
                  <SelectValue placeholder="Select a project" />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                  <SelectItem value="__new__" className="text-primary font-medium">
                    + Create New Project
                  </SelectItem>
                </SelectContent>
              </Select>
            )}
          </div>

          {/* Assignee & Due Date row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Assignee */}
            <div className="space-y-1.5">
              <Label htmlFor="task-assignee" className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <User className="size-3.5" /> Assignee
              </Label>
              <Input
                id="task-assignee"
                placeholder="Name or email (optional)"
                value={assignee}
                onChange={(e) => setAssignee(e.target.value)}
                disabled={submitting}
                list="team-members-datalist"
                className="bg-background"
              />
              {teamMembers.length > 0 && (
                <datalist id="team-members-datalist">
                  {teamMembers.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              )}
            </div>

            {/* Due Date */}
            <div className="space-y-1.5">
              <Label htmlFor="task-due-date" className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Calendar className="size-3.5" /> Due Date
              </Label>
              <Input
                id="task-due-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                disabled={submitting}
                className="bg-background"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 pt-3 sm:pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submitting || !title.trim()}
              className="text-xs font-display font-bold uppercase tracking-wider"
            >
              {submitting ? (
                <>
                  <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                  Creating...
                </>
              ) : (
                <>
                  <Plus className="size-3.5 mr-1" />
                  Create Task
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
