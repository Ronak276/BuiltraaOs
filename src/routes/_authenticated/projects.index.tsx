import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { TopBar, PrimaryButton } from "@/components/app-shell";
import { useState } from "react";
import { CreateProjectDialog } from "@/components/create-project-dialog";
import { formatUSD } from "@/lib/formatters";
import { Layers, MoreVertical, Trash2, AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/projects/")({
  head: () => ({ meta: [{ title: "BuildOS — Projects" }] }),
  component: ProjectsIndex,
});


function ProjectsIndex() {
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState<{ id: string; name: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const { data: projects = [] } = useQuery({
    queryKey: ["projects"],
    queryFn: async () => {
      const { data, error } = await supabase.from("projects").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const handleDeleteProject = async () => {
    if (!projectToDelete) return;
    setIsDeleting(true);
    try {
      // 1. Clean up or disassociate dependent rows where project_id foreign key may not cascade
      await supabase.from("tasks").delete().eq("project_id", projectToDelete.id);
      await supabase.from("daily_logs").delete().eq("project_id", projectToDelete.id);
      await supabase.from("time_entries").delete().eq("project_id", projectToDelete.id);
      await supabase.from("schedules").delete().eq("project_id", projectToDelete.id);
      await supabase.from("estimates").update({ project_id: null }).eq("project_id", projectToDelete.id);
      await supabase.from("deals").update({ project_id: null }).eq("project_id", projectToDelete.id);
      await (supabase.from("projects") as any).update({ parent_project_id: null }).eq("parent_project_id", projectToDelete.id);

      // 2. Delete the project record
      const { error } = await supabase.from("projects").delete().eq("id", projectToDelete.id);
      if (error) throw error;

      toast.success(`Project "${projectToDelete.name}" deleted successfully.`);
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      setProjectToDelete(null);
    } catch (err: any) {
      console.error("Failed to delete project:", err);
      toast.error(err?.message || "Failed to delete project. Please try again.");
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      <TopBar title="Projects" action={<PrimaryButton onClick={() => setCreateOpen(true)}>NEW PROJECT</PrimaryButton>} />
      <CreateProjectDialog open={createOpen} onOpenChange={setCreateOpen} />

      {/* Delete Confirmation Alert Dialog */}
      <AlertDialog open={!!projectToDelete} onOpenChange={(open) => !open && !isDeleting && setProjectToDelete(null)}>
        <AlertDialogContent className="max-w-md rounded-2xl border-border bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display font-bold text-lg text-foreground flex items-center gap-2">
              <AlertTriangle className="size-5 text-destructive shrink-0" />
              Delete Project
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-muted-foreground pt-1 leading-relaxed">
              Are you sure you want to delete <strong className="text-foreground">{projectToDelete?.name}</strong>?
              This will remove the project and its associated tasks, logs, and schedules. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 pt-2">
            <AlertDialogCancel disabled={isDeleting} className="text-xs">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleDeleteProject();
              }}
              disabled={isDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90 text-xs font-semibold gap-1.5"
            >
              {isDeleting ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" /> Deleting…
                </>
              ) : (
                <>
                  <Trash2 className="size-3.5" /> Delete Project
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className="w-full px-6 lg:px-8 py-6 max-w-[1600px]">
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {projects.map((p) => {
            const dealId = (p as any).deal_id ?? (p as any).source_deal_id ?? null;
            return (
              <div
                key={p.id}
                className="bg-card border border-border rounded-2xl p-6 hover:border-accent-yellow/40 transition flex flex-col justify-between"
              >
                <div>
                  <div className="flex justify-between items-start mb-2 gap-2">
                    <Link to="/projects/$projectId" params={{ projectId: p.id }} className="hover:underline flex-1 min-w-0">
                      <h3 className="font-display font-bold text-lg truncate">{p.name}</h3>
                    </Link>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] font-mono uppercase text-accent-yellow">{p.status}</span>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-7 text-muted-foreground hover:text-foreground -mr-1"
                            title="Project options"
                          >
                            <MoreVertical className="size-4" />
                            <span className="sr-only">Project options</span>
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-40">
                          <DropdownMenuItem
                            onClick={() => setProjectToDelete({ id: p.id, name: p.name })}
                            className="text-destructive focus:text-destructive focus:bg-destructive/10 cursor-pointer gap-2"
                          >
                            <Trash2 className="size-4" />
                            <span>Delete Project</span>
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 mb-3 flex-wrap">
                    <span className="inline-block text-[10px] font-mono px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                      {p.phase ?? "Pre-Construction"}
                    </span>
                    {(p as any).is_parent && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 font-semibold">
                        <Layers className="size-3" /> Master Subdivision
                      </span>
                    )}
                    {(p as any).parent_project_id && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                        {(p as any).lot_number || "Lot Child"}
                      </span>
                    )}
                    {dealId && (
                      <Link
                        to="/deals/$dealId"
                        params={{ dealId }}
                        className="text-[10px] font-mono uppercase tracking-wider text-primary/80 hover:text-primary hover:underline"
                      >
                        Deal Hub →
                      </Link>
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground line-clamp-2 mb-4">{p.description || "No description."}</p>
                </div>
                <div>
                  <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
                    <div className="h-full bg-accent-yellow" style={{ width: `${p.progress_pct}%` }} />
                  </div>
                  <div className="mt-2 flex justify-between text-[10px] font-mono text-muted-foreground items-center">
                    <span>{p.progress_pct}%</span>
                    <div className="flex items-center gap-3">
                      <span>{formatUSD(Number(p.budget_allocated), { decimals: 0 })}</span>
                      <Link
                        to="/projects/$projectId"
                        params={{ projectId: p.id }}
                        className="text-xs font-display font-bold text-foreground hover:text-primary transition"
                      >
                        Open Project →
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          {projects.length === 0 && (
            <div className="col-span-full text-center py-16 text-muted-foreground text-sm">
              No projects yet. Create your first one.
            </div>
          )}
        </div>
      </div>
    </>
  );
}
