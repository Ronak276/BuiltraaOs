import { useState, useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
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
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Building2, Plus, Loader2 } from "lucide-react";

export interface CreateProjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (projectId: string) => void;
}

const PHASES = ["Pre-Construction", "Horizontal", "Vertical", "Closeout"] as const;

export function CreateProjectDialog({
  open,
  onOpenChange,
  onCreated,
}: CreateProjectDialogProps) {
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [name, setName] = useState("");
  const [phase, setPhase] = useState<string>("Pre-Construction");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) {
      setName("");
      setPhase("Pre-Construction");
      setDescription("");
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Please enter a project name");
      return;
    }

    setSubmitting(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("You must be signed in to create a project");

      const { data, error } = await supabase
        .from("projects")
        .insert({
          name: name.trim(),
          owner_id: user.id,
          current_phase: phase,
          description: description.trim() || null,
          status: "active",
          progress_pct: 0,
        })
        .select()
        .single();

      if (error) throw error;

      qc.invalidateQueries({ queryKey: ["projects"] });
      toast.success("Project created successfully");
      onOpenChange(false);

      if (data?.id) {
        if (onCreated) {
          onCreated(data.id);
        } else {
          navigate({ to: "/projects/$projectId", params: { projectId: data.id } });
        }
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to create project");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px] p-6 rounded-2xl border-border bg-card">
        <DialogHeader className="space-y-1">
          <DialogTitle className="font-display font-bold text-xl flex items-center gap-2 text-foreground">
            <Building2 className="size-5 text-primary" />
            New Project
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Set up a construction project to coordinate schedules, documents, and budgets.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          {/* Project Name */}
          <div className="space-y-1.5">
            <Label htmlFor="project-name" className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
              Project Name <span className="text-destructive">*</span>
            </Label>
            <Input
              id="project-name"
              placeholder="e.g. 742 Evergreen Terrace or Modern Farmhouse"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={submitting}
              autoFocus
              className="bg-background"
            />
          </div>

          {/* Current Phase */}
          <div className="space-y-1.5">
            <Label className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
              Current Phase
            </Label>
            <Select value={phase} onValueChange={setPhase} disabled={submitting}>
              <SelectTrigger className="w-full bg-background">
                <SelectValue placeholder="Select phase" />
              </SelectTrigger>
              <SelectContent>
                {PHASES.map((p) => (
                  <SelectItem key={p} value={p}>
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <Label htmlFor="project-desc" className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
              Description (Optional)
            </Label>
            <Textarea
              id="project-desc"
              placeholder="Brief summary of the build scope or address..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={submitting}
              rows={3}
              className="bg-background resize-none"
            />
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
              disabled={submitting || !name.trim()}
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
                  Create Project
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
