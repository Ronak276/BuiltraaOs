import { useState, useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Link2, Search, X, Building2, FolderKanban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export type AttachedKind = "deal" | "project" | null;

type DealLite = { id: string; address: string; city: string | null; state: string | null };
type ProjectLite = { id: string; name: string };

export function EstimateAttach({
  estimateId,
  dealId,
  projectId,
  onChanged,
}: {
  estimateId: string;
  dealId: string | null;
  projectId: string | null;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");

  const { data: deals = [] } = useQuery({
    queryKey: ["attach-deals"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deals")
        .select("id, address, city, state")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as DealLite[];
    },
  });
  const { data: projects = [] } = useQuery({
    queryKey: ["attach-projects"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("projects")
        .select("id, name")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as ProjectLite[];
    },
  });

  const attachedDeal = useMemo(() => deals.find((d) => d.id === dealId) ?? null, [deals, dealId]);
  const attachedProject = useMemo(() => projects.find((p) => p.id === projectId) ?? null, [projects, projectId]);
  const isAttached = !!attachedDeal || !!attachedProject;

  const term = q.trim().toLowerCase();
  const filteredDeals = term
    ? deals.filter((d) => `${d.address} ${d.city ?? ""} ${d.state ?? ""}`.toLowerCase().includes(term))
    : deals.slice(0, 12);
  const filteredProjects = term
    ? projects.filter((p) => p.name.toLowerCase().includes(term))
    : projects.slice(0, 12);

  const handleAttach = async (kind: "deal" | "project", id: string) => {
    const patch = kind === "deal" ? { deal_id: id, project_id: null } : { project_id: id, deal_id: null };
    const { error } = await supabase.from("estimates").update(patch).eq("id", estimateId);
    if (error) return toast.error(error.message);
    if (kind === "deal") {
      const { data: deal } = await supabase.from("deals").select("*").eq("id", id).single();
      if (deal) await inheritFromDeal(estimateId, deal as never);
    } else {
      const { data: project } = await supabase.from("projects").select("*").eq("id", id).single();
      if (project) await inheritFromProject(estimateId, project as never);
    }
    toast.success("Attached · pulled in available fields");
    setOpen(false);
    onChanged();
  };

  const handleDetach = async () => {
    const { error } = await supabase
      .from("estimates")
      .update({ deal_id: null, project_id: null })
      .eq("id", estimateId);
    if (error) return toast.error(error.message);
    toast.success("Detached");
    onChanged();
  };

  return (
    <div className="flex items-center gap-2 flex-wrap">
      {attachedDeal ? (
        <Link
          to="/deals/$dealId"
          params={{ dealId: attachedDeal.id }}
          className="inline-flex items-center gap-1.5 text-[11px] font-mono px-2.5 py-1 rounded-full border border-accent-yellow/40 bg-accent-yellow/5 text-accent-yellow hover:bg-accent-yellow/10"
        >
          <Building2 className="size-3" />
          Deal · {attachedDeal.address}
        </Link>
      ) : attachedProject ? (
        <Link
          to="/projects/$projectId"
          params={{ projectId: attachedProject.id }}
          className="inline-flex items-center gap-1.5 text-[11px] font-mono px-2.5 py-1 rounded-full border border-accent-yellow/40 bg-accent-yellow/5 text-accent-yellow hover:bg-accent-yellow/10"
        >
          <FolderKanban className="size-3" />
          Project · {attachedProject.name}
        </Link>
      ) : (
        <span className="inline-flex items-center gap-1.5 text-[11px] font-mono px-2.5 py-1 rounded-full border border-border text-muted-foreground">
          Unattached
        </span>
      )}

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button size="sm" variant="outline" className="h-7 text-[11px] gap-1.5">
            <Link2 className="size-3" />
            {isAttached ? "Change" : "Attach to…"}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80 p-0">
          <div className="p-2 border-b border-border">
            <div className="relative">
              <Search className="size-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search deals or projects…"
                className="h-8 pl-7 text-xs"
              />
            </div>
          </div>
          <div className="max-h-80 overflow-y-auto p-1">
            <div className="px-2 pt-2 pb-1 text-[10px] font-mono uppercase text-muted-foreground">Deals</div>
            {filteredDeals.length === 0 ? (
              <div className="px-2 py-1.5 text-xs text-muted-foreground">No matches</div>
            ) : filteredDeals.map((d) => (
              <button
                key={d.id}
                onClick={() => handleAttach("deal", d.id)}
                className={`w-full text-left px-2 py-1.5 rounded text-xs hover:bg-muted flex items-center gap-2 ${d.id === dealId ? "bg-accent-yellow/10 text-accent-yellow" : ""}`}
              >
                <Building2 className="size-3 shrink-0" />
                <span className="truncate">{d.address}</span>
                <span className="ml-auto text-[10px] text-muted-foreground">{[d.city, d.state].filter(Boolean).join(", ")}</span>
              </button>
            ))}
            <div className="px-2 pt-3 pb-1 text-[10px] font-mono uppercase text-muted-foreground">Projects</div>
            {filteredProjects.length === 0 ? (
              <div className="px-2 py-1.5 text-xs text-muted-foreground">No matches</div>
            ) : filteredProjects.map((p) => (
              <button
                key={p.id}
                onClick={() => handleAttach("project", p.id)}
                className={`w-full text-left px-2 py-1.5 rounded text-xs hover:bg-muted flex items-center gap-2 ${p.id === projectId ? "bg-accent-yellow/10 text-accent-yellow" : ""}`}
              >
                <FolderKanban className="size-3 shrink-0" />
                <span className="truncate">{p.name}</span>
              </button>
            ))}
          </div>
          {isAttached && (
            <div className="p-2 border-t border-border">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => { handleDetach(); setOpen(false); }}
                className="w-full h-7 text-[11px] text-muted-foreground hover:text-destructive gap-1.5"
              >
                <X className="size-3" /> Detach (make standalone)
              </Button>
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}

// ---------- Inheritance helpers ----------
// Only fill blanks; never overwrite user-entered values.

type DealRow = {
  address: string; city: string | null; state: string | null;
  max_buildable_sf: number | null; arv_estimate: number | null;
  zoning_code: string | null; strategy: string | null;
};

type ProjectRow = {
  name: string; budget_allocated: number | null; source_deal_id: string | null;
};

async function inheritFromDeal(estimateId: string, deal: DealRow) {
  // 1) Fill blanks in estimate.params (region, total_sf for future regenerations).
  const { data: est } = await supabase
    .from("estimates")
    .select("params")
    .eq("id", estimateId)
    .single();
  const params: Record<string, unknown> = { ...((est?.params as Record<string, unknown> | null) ?? {}) };
  let dirty = false;
  if (!params.region && (deal.city || deal.state)) {
    params.region = [deal.city, deal.state].filter(Boolean).join(", ");
    dirty = true;
  }
  if (!params.total_sf && deal.max_buildable_sf) {
    params.total_sf = Number(deal.max_buildable_sf);
    dirty = true;
  }
  if (!params.zoning && deal.zoning_code) { params.zoning = deal.zoning_code; dirty = true; }
  if (!params.strategy && deal.strategy) { params.strategy = deal.strategy; dirty = true; }
  if (dirty) {
    await supabase.from("estimates").update({ params: params as never }).eq("id", estimateId);
  }

  // 2) Fill dev-metrics blanks in localStorage (Buildable SF, ARV).
  try {
    const key = `dev-metrics:${estimateId}`;
    const cur = JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, number | undefined>;
    const next = { ...cur };
    let changed = false;
    if (!cur.buildable_sf && deal.max_buildable_sf) { next.buildable_sf = Number(deal.max_buildable_sf); changed = true; }
    if (!cur.arv && deal.arv_estimate) { next.arv = Number(deal.arv_estimate); changed = true; }
    if (changed) localStorage.setItem(key, JSON.stringify(next));
  } catch { /* noop */ }
}

async function inheritFromProject(estimateId: string, project: ProjectRow) {
  try {
    const key = `dev-metrics:${estimateId}`;
    const cur = JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, number | undefined>;
    const next = { ...cur };
    let changed = false;
    if (!cur.dev_budget && project.budget_allocated) { next.dev_budget = Number(project.budget_allocated); changed = true; }
    if (changed) localStorage.setItem(key, JSON.stringify(next));
  } catch { /* noop */ }

  // If the project came from a deal, inherit the deal's site/ARV data too.
  if (project.source_deal_id) {
    const { data: deal } = await supabase
      .from("deals")
      .select("address, city, state, max_buildable_sf, arv_estimate, zoning_code, strategy")
      .eq("id", project.source_deal_id)
      .single();
    if (deal) await inheritFromDeal(estimateId, deal as DealRow);
  }
}
