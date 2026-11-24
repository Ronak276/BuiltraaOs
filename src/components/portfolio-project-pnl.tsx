import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ProjectPnl, PROJECT_PNL_COLUMNS } from "@/components/project-pnl";
import { usePermissions } from "@/hooks/use-permissions";
import { supabase } from "@/integrations/supabase/client";

export function PortfolioProjectPnl({ searchQuery }: { searchQuery: string }) {
  const { ready, role, can } = usePermissions();
  const allowed = can.portfolio_reporting && can.deal_financials;
  const projects = useQuery({
    queryKey: ["projects", "portfolio"],
    enabled: ready && allowed,
    queryFn: async () => {
      const { data, error } = await supabase.from("projects")
        .select("id, name, estimate_id, deal_id, source_deal_id, budget_allocated, contract_value")
        .order("name");
      if (error) throw error;
      return data;
    },
  });

  if (ready && !allowed) return null;

  const search = searchQuery.trim().toLowerCase();
  const matchingProjects = (projects.data ?? []).filter((project) =>
    project.name.toLowerCase().includes(search),
  );

  return (
    <section aria-labelledby="portfolio-project-pnl" className="space-y-4 px-4 pb-8 pt-6 sm:px-6 lg:px-8">
      <h2 id="portfolio-project-pnl" className="font-display text-xl font-bold">Project P&amp;L</h2>
      {!ready || projects.isLoading ? <p role="status">Loading portfolio…</p>
        : projects.isError ? (
          <div role="alert" className="flex flex-wrap items-center gap-3">
            <p>Could not load portfolio projects.</p>
            <button type="button" className="text-primary underline" onClick={() => void projects.refetch()}>Try again</button>
          </div>
        ) : !matchingProjects.length ? <p>{search ? "No projects match your search." : "No projects yet."}</p>
        : (
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                <tr>
                  <th scope="col" className="p-3 text-left">Project</th>
                  {PROJECT_PNL_COLUMNS.map((label) => (
                    <th key={label} scope="col" className="p-3 text-right whitespace-nowrap">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {matchingProjects.map((project) => (
                  <tr key={project.id}>
                    <th scope="row" className="p-3 text-left">
                      <Link to="/projects/$projectId" params={{ projectId: project.id }}
                        className="font-semibold text-primary hover:underline">
                        {project.name}
                      </Link>
                    </th>
                    <ProjectPnl project={project} row showMargin={role !== "owner"} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </section>
  );
}
