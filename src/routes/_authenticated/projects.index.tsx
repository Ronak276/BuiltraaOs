import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { TopBar, PrimaryButton } from "@/components/app-shell";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/projects/")({
  head: () => ({ meta: [{ title: "BuildOS — Projects" }] }),
  component: ProjectsIndex,
});


function ProjectsIndex() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: projects = [] } = useQuery({
    queryKey: ["projects"],
    queryFn: async () => {
      const { data, error } = await supabase.from("projects").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const create = async () => {
    const name = window.prompt("Project name?");
    if (!name) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { data, error } = await supabase.from("projects").insert({ name, owner_id: user.id }).select().single();
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["projects"] });
    if (data) navigate({ to: "/projects/$projectId", params: { projectId: data.id } });
  };

  return (
    <>
      <TopBar title="Projects" action={<PrimaryButton onClick={create}>NEW PROJECT</PrimaryButton>} />
      <div className="p-8 max-w-7xl">
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((p) => (
            <Link
              key={p.id}
              to="/projects/$projectId"
              params={{ projectId: p.id }}
              className="bg-card border border-border rounded-2xl p-6 hover:border-accent-yellow/40 transition"
            >
              <div className="flex justify-between items-start mb-2">
                <h3 className="font-display font-bold text-lg">{p.name}</h3>
                <span className="text-[10px] font-mono uppercase text-accent-yellow">{p.status}</span>
              </div>
              <span className="inline-block text-[10px] font-mono px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20 mb-3">
                {p.phase ?? "Pre-Construction"}
              </span>
              <p className="text-sm text-muted-foreground line-clamp-2 mb-4">{p.description || "No description."}</p>
              <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
                <div className="h-full bg-accent-yellow" style={{ width: `${p.progress_pct}%` }} />
              </div>
              <div className="mt-2 flex justify-between text-[10px] font-mono text-muted-foreground">
                <span>{p.progress_pct}%</span>
                <span>${Number(p.budget_allocated).toLocaleString()}</span>
              </div>
            </Link>
          ))}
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
