import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { TopBar, PrimaryButton } from "@/components/app-shell";
import { useState } from "react";
import { CreateProjectDialog } from "@/components/create-project-dialog";
import { formatUSD } from "@/lib/formatters";
import { Layers } from "lucide-react";

export const Route = createFileRoute("/_authenticated/projects/")({
  head: () => ({ meta: [{ title: "BuildOS — Projects" }] }),
  component: ProjectsIndex,
});


function ProjectsIndex() {
  const [createOpen, setCreateOpen] = useState(false);
  const { data: projects = [] } = useQuery({
    queryKey: ["projects"],
    queryFn: async () => {
      const { data, error } = await supabase.from("projects").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  return (
    <>
      <TopBar title="Projects" action={<PrimaryButton onClick={() => setCreateOpen(true)}>NEW PROJECT</PrimaryButton>} />
      <CreateProjectDialog open={createOpen} onOpenChange={setCreateOpen} />
      <div className="p-8 max-w-7xl">
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((p) => {
            const dealId = (p as any).deal_id ?? (p as any).source_deal_id ?? null;
            return (
              <div
                key={p.id}
                className="bg-card border border-border rounded-2xl p-6 hover:border-accent-yellow/40 transition flex flex-col justify-between"
              >
                <div>
                  <div className="flex justify-between items-start mb-2">
                    <Link to="/projects/$projectId" params={{ projectId: p.id }} className="hover:underline">
                      <h3 className="font-display font-bold text-lg">{p.name}</h3>
                    </Link>
                    <span className="text-[10px] font-mono uppercase text-accent-yellow">{p.status}</span>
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
