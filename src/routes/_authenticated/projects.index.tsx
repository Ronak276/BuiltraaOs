import { projectPhaseLabel } from "@/lib/project-phase-label";
import type { Database } from "@/integrations/supabase/types";
import { usePermissions } from "@/hooks/use-permissions";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { TopBar, PrimaryButton } from "@/components/app-shell";
import { useState, useMemo } from "react";
import { CreateProjectDialog } from "@/components/create-project-dialog";
import { formatUSD } from "@/lib/formatters";
import {
  Layers,
  MoreVertical,
  Trash2,
  AlertTriangle,
  Loader2,
  Search,
  LayoutList,
  LayoutGrid,
  X,
  ExternalLink,
  Building2,
  ArrowUpDown,
  Eye,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  head: () => ({ meta: [{ title: "Builtraa — Projects" }] }),
  component: ProjectsIndex,
});

function ProjectsIndex() {
  const { can, ready } = usePermissions();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState<{ id: string; name: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Search, filter, and view toggles
  const [searchQuery, setSearchQuery] = useState("");
  const [phaseFilter, setPhaseFilter] = useState("all");
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");

  const { data: projects = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["projects", "index", can.deal_financials ? "full" : "overview"],
    enabled: ready,
    queryFn: async () => {
      type Project = Database["public"]["Tables"]["projects"]["Row"] & {
        effectivePhase?: string;
        effectiveBudget?: number;
      };
      if (!can.deal_financials) {
        const overview = await supabase.rpc("cu_project_overviews");
        if (!overview.error) return (overview.data ?? []) as unknown as Project[];
        // Fallback if cu_project_overviews RPC hasn't been migrated yet
        const { data: fallback, error: fbErr } = await supabase
          .from("projects")
          .select("*")
          .order("created_at", { ascending: false });
        if (fbErr) throw fbErr;
        return (fallback ?? []) as unknown as Project[];
      }

      const { data: full, error } = await supabase
        .from("projects")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      const projs = (full ?? []) as unknown as Project[];
      if (!projs.length) {
        return [];
      }

      const estimateIds = projs.map((p) => p.estimate_id).filter((id): id is string => !!id);
      const dealIds = projs.map((p) => p.deal_id || p.source_deal_id).filter((id): id is string => !!id);

      const [estimatesRes, dealsRes] = await Promise.all([
        estimateIds.length > 0
          ? supabase.from("estimates").select("id, params").in("id", estimateIds)
          : Promise.resolve({ data: [] }),
        dealIds.length > 0
          ? supabase.from("deals").select("id, lifecycle, status, arv_estimate").in("id", dealIds)
          : Promise.resolve({ data: [] }),
      ]);

      const estMap = new Map((estimatesRes.data || []).map((e: any) => [e.id, e]));
      const dealMap = new Map((dealsRes.data || []).map((d: any) => [d.id, d]));

      const estItemsSums = new Map<string, number>();
      if (estimateIds.length > 0) {
        try {
          const { data: items } = await supabase
            .from("estimate_items")
            .select("estimate_id, unit_cost, quantity, markup_pct")
            .in("estimate_id", estimateIds);
          for (const it of items || []) {
            const qty = Number(it.quantity) || 1;
            const cost = Number(it.unit_cost) || 0;
            const markup = 1 + (Number(it.markup_pct) || 0) / 100;
            const line = qty * cost * markup;
            estItemsSums.set(it.estimate_id, (estItemsSums.get(it.estimate_id) || 0) + line);
          }
        } catch {}
      }

      return projs.map((p) => {
        const est = p.estimate_id ? estMap.get(p.estimate_id) : null;
        const dealId = p.deal_id || p.source_deal_id;
        const deal = dealId ? dealMap.get(dealId) : null;

        let effectivePhase = projectPhaseLabel(p.current_phase || p.phase || "Predevelopment");
        if (effectivePhase === "Predevelopment" && deal?.lifecycle && deal.lifecycle !== "pipeline") {
          const LIFECYCLE_MAP: Record<string, string> = {
            preconstruction: "Predevelopment",
            permitting: "Permitting",
            construction: "Under Construction",
            disposition: "Disposition",
            completed: "Completed",
          };
          effectivePhase = LIFECYCLE_MAP[deal.lifecycle] || effectivePhase;
        }

        let budget = Number(p.budget_allocated) || 0;
        if (budget === 0 && p.estimate_id) {
          const itemsSum = estItemsSums.get(p.estimate_id) || 0;
          if (itemsSum > 0) {
            budget = Math.round(itemsSum);
          } else if (est) {
            const params = (est.params || {}) as Record<string, any>;
            budget = Number(params.total_cost || params.totalCost || params.grand_total || 0);
          }
        }
        if (budget === 0 && p.contract_value) {
          budget = Number(p.contract_value);
        }

        return {
          ...p,
          phase: effectivePhase,
          effectivePhase,
          effectiveBudget: budget,
        };
      });
    },
  });

  // Standard phases list plus any custom ones in DB
  const STANDARD_PHASES = ["Predevelopment", "Permitting", "Horizontal", "Vertical", "Closeout"];
  const availablePhases = useMemo(() => {
    const set = new Set<string>(STANDARD_PHASES);
    projects.forEach((p) => {
      if (p.phase) set.add(projectPhaseLabel(p.phase));
    });
    return Array.from(set);
  }, [projects]);

  // Filtered projects
  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      const effectivePhase = p.effectivePhase ?? projectPhaseLabel(p.current_phase || p.phase || "Predevelopment");
      const matchesSearch =
        !q ||
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.description && p.description.toLowerCase().includes(q)) ||
        (effectivePhase && effectivePhase.toLowerCase().includes(q)) ||
        (p.status && p.status.toLowerCase().includes(q)) ||
        ((p as any).lot_number && String((p as any).lot_number).toLowerCase().includes(q));

      const matchesPhase =
        phaseFilter === "all" ||
        effectivePhase.toLowerCase() === phaseFilter.toLowerCase();

      return matchesSearch && matchesPhase;
    });
  }, [projects, searchQuery, phaseFilter]);

  if (!ready || isLoading || isError) {
    return (
      <>
        <TopBar title="Projects" />
        <main className="space-y-3 p-6">
          {isError ? (
            <div role="alert" className="flex items-center gap-3">
              <p>Could not load projects.</p>
              <Button variant="outline" size="sm" onClick={() => void refetch()}>Try again</Button>
            </div>
          ) : <p role="status">Loading projects…</p>}
        </main>
      </>
    );
  }

  if (!can.deal_financials || !can.edit) {
    return (
      <>
        <TopBar title="Projects" action={can.edit ? <PrimaryButton onClick={() => setCreateOpen(true)}>NEW PROJECT</PrimaryButton> : undefined} />
        {can.edit && <CreateProjectDialog open={createOpen} onOpenChange={setCreateOpen} />}
        <main className="space-y-3 p-6">
          <Input aria-label="Search projects" placeholder="Search projects" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} />
          {!projects.length && <p>No projects yet.</p>}
          {(projects as Array<{ id: string; name: string; status?: string; current_phase?: string }>).filter((project) =>
            project.name.toLowerCase().includes(searchQuery.toLowerCase())
          ).map((project) => <Link key={project.id} to="/projects/$projectId" params={{ projectId: project.id }} className="block rounded-lg border p-4">
            <strong>{project.name}</strong>
            <span className="ml-2 text-sm text-muted-foreground">{[project.status, project.current_phase && projectPhaseLabel(project.current_phase)].filter(Boolean).join(" · ")}</span>
          </Link>)}
        </main>
      </>
    );
  }

  const handleDeleteProject = async () => {
    if (!can.edit || !can.deal_financials) return;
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
      <TopBar title="Projects" action={can.edit ? <PrimaryButton onClick={() => setCreateOpen(true)}>NEW PROJECT</PrimaryButton> : undefined} />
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

      <div className="w-full px-6 lg:px-8 py-6 max-w-[1600px] space-y-4">
        {/* Search, Filter & View Controls Bar (Houzz Pro Style) */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-card border border-border rounded-xl p-3 shadow-xs">
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            {/* Search Bar */}
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <Input
                placeholder="Search all projects by name, phase, lot..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 pr-8 h-9 text-xs bg-background/50 border-border focus-visible:ring-1"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            {/* Phase / Status Filter */}
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Filter by Phase"
                value={phaseFilter}
                onChange={(e) => setPhaseFilter(e.target.value)}
                className="h-9 rounded-md border border-border bg-background px-3 py-1 text-xs text-foreground font-medium focus:outline-none focus:ring-1 focus:ring-ring cursor-pointer shadow-xs hover:border-foreground/30 transition-colors"
              >
                <option value="all">Phase: All</option>
                {availablePhases.map((phase) => (
                  <option key={phase} value={phase}>
                    {phase}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Counts & View Switcher */}
          <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
            <span className="text-xs text-muted-foreground font-mono">
              {filteredProjects.length} of {projects.length} project{projects.length === 1 ? "" : "s"}
            </span>

            <div className="flex items-center border border-border rounded-lg p-0.5 bg-muted/30">
              <Button
                variant={viewMode === "table" ? "secondary" : "ghost"}
                size="sm"
                onClick={() => setViewMode("table")}
                className="h-7 px-2.5 text-xs gap-1.5 font-medium shadow-none"
                title="List / Table View"
              >
                <LayoutList className="size-3.5" />
                <span>List</span>
              </Button>
              <Button
                variant={viewMode === "grid" ? "secondary" : "ghost"}
                size="sm"
                onClick={() => setViewMode("grid")}
                className="h-7 px-2.5 text-xs gap-1.5 font-medium shadow-none"
                title="Grid / Tiles View"
              >
                <LayoutGrid className="size-3.5" />
                <span>Tiles</span>
              </Button>
            </div>
          </div>
        </div>

        {/* View Content: Table/List View or Grid/Tiles View */}
        {viewMode === "table" ? (
          <div className="bg-card border border-border rounded-xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                    <th className="py-3 px-4 font-semibold">Project Name</th>
                    <th className="py-3 px-4 font-semibold">Phase</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold">Budget</th>
                    <th className="py-3 px-4 font-semibold w-40">Progress</th>
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-xs">
                  {filteredProjects.map((p) => {
                    const dealId = (p as any).deal_id ?? (p as any).source_deal_id ?? null;
                    const effectivePhase = p.effectivePhase ?? projectPhaseLabel(p.current_phase || p.phase || "Predevelopment");
                    return (
                      <tr
                        key={p.id}
                        onClick={() => navigate({ to: "/projects/$projectId", params: { projectId: p.id } })}
                        className="hover:bg-muted/50 transition-colors group cursor-pointer"
                      >
                        {/* Project Name & Subtitle */}
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            <div className="size-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                              <Building2 className="size-4" />
                            </div>
                            <div className="min-w-0">
                              <span className="font-display font-semibold text-sm text-foreground group-hover:text-primary transition truncate block">
                                {p.name}
                              </span>
                              <div className="flex items-center gap-2 mt-0.5 text-[11px] text-muted-foreground">
                                {(p as any).is_parent && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-500 font-semibold border border-amber-500/30">
                                    <Layers className="size-2.5" /> Master Subdivision
                                  </span>
                                )}
                                {(p as any).lot_number && (
                                  <span className="text-muted-foreground font-mono">
                                    Lot: {(p as any).lot_number}
                                  </span>
                                )}
                                {p.description && (
                                  <span className="truncate max-w-sm text-muted-foreground">{p.description}</span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Phase */}
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className="inline-flex items-center text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 font-medium">
                            {effectivePhase}
                          </span>
                        </td>

                        {/* Status */}
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className="inline-flex items-center text-[10px] font-mono uppercase px-2 py-0.5 rounded font-semibold text-amber-500 bg-amber-500/10 border border-amber-500/20">
                            {p.status || "active"}
                          </span>
                        </td>

                        {/* Budget */}
                        <td className="py-3 px-4 whitespace-nowrap font-mono text-xs font-semibold text-foreground">
                          {formatUSD(Number((p as any).effectiveBudget ?? p.budget_allocated), { decimals: 0 })}
                        </td>

                        {/* Progress */}
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="space-y-1">
                            <div className="flex justify-between text-[10px] font-mono text-muted-foreground">
                              <span>Progress</span>
                              <span className="font-semibold text-foreground">{p.progress_pct}%</span>
                            </div>
                            <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                              <div className="h-full bg-primary rounded-full transition-all" style={{ width: `${p.progress_pct}%` }} />
                            </div>
                          </div>
                        </td>

                        {/* Actions */}
                        <td className="py-3 px-4 whitespace-nowrap text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-2">
                            {dealId && (
                              <Link
                                to="/deals/$dealId"
                                params={{ dealId }}
                                onClick={(e) => e.stopPropagation()}
                                className="text-[11px] font-mono text-muted-foreground hover:text-primary transition flex items-center gap-1 px-2 py-1 rounded hover:bg-muted"
                                title="View Deal Hub"
                              >
                                Deal Hub <ExternalLink className="size-3" />
                              </Link>
                            )}

                            {/* Open button commented out: click anywhere on row or 3-dot view option */}
                            {/*
                            <Link
                              to="/projects/$projectId"
                              params={{ projectId: p.id }}
                              className="text-xs font-medium px-2.5 py-1 rounded-md bg-secondary hover:bg-secondary/80 text-foreground transition inline-flex items-center gap-1 border border-border"
                            >
                              Open →
                            </Link>
                            */}

                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  onClick={(e) => e.stopPropagation()}
                                  className="size-7 text-muted-foreground hover:text-foreground hover:bg-muted"
                                  title="Project options"
                                >
                                  <MoreVertical className="size-4" />
                                  <span className="sr-only">Project options</span>
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-40">
                                <DropdownMenuItem
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    navigate({ to: "/projects/$projectId", params: { projectId: p.id } });
                                  }}
                                  className="cursor-pointer gap-2"
                                >
                                  <Eye className="size-4" />
                                  <span>View Project</span>
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setProjectToDelete({ id: p.id, name: p.name });
                                  }}
                                  className="text-destructive focus:text-destructive focus:bg-destructive/10 cursor-pointer gap-2"
                                >
                                  <Trash2 className="size-4" />
                                  <span>Delete Project</span>
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </td>
                      </tr>
                    );

                  })}
                </tbody>
              </table>
            </div>

            {filteredProjects.length === 0 && (
              <div className="text-center py-16 text-muted-foreground text-sm">
                {projects.length === 0 ? "No projects yet. Create your first one." : "No projects match your search or filter."}
              </div>
            )}
          </div>
        ) : (
          /* Grid / Tiles View */
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filteredProjects.map((p) => {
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
                        {p.effectivePhase ?? projectPhaseLabel(p.current_phase || p.phase || "Predevelopment")}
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
            {filteredProjects.length === 0 && (
              <div className="col-span-full text-center py-16 text-muted-foreground text-sm">
                {projects.length === 0 ? "No projects yet. Create your first one." : "No projects match your search or filter."}
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
