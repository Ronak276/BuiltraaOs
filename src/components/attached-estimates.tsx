import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { FileText } from "lucide-react";

export function AttachedEstimates({
  dealId,
  projectId,
}: {
  dealId?: string | null;
  projectId?: string | null;
}) {
  const { data: estimates = [] } = useQuery({
    queryKey: ["attached-estimates", dealId ?? null, projectId ?? null],
    enabled: !!(dealId || projectId),
    queryFn: async () => {
      const filters: string[] = [];
      if (dealId) filters.push(`deal_id.eq.${dealId}`);
      if (projectId) filters.push(`project_id.eq.${projectId}`);
      const { data, error } = await supabase
        .from("estimates")
        .select("id, name, status, estimate_type, created_at")
        .or(filters.join(","))
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  return (
    <div className="bg-card border border-border rounded-2xl p-6">
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-display font-bold text-xs uppercase tracking-widest text-muted-foreground">
          Attached Estimates
        </h2>
        <span className="text-[10px] font-mono text-muted-foreground">{estimates.length} attached</span>
      </div>
      {estimates.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No estimates attached yet. Create one from the Estimates &amp; Budgets page, then click <span className="font-mono">Attach to…</span> on its detail page.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {estimates.map((e) => (
            <li key={e.id} className="py-2 flex items-center gap-3">
              <FileText className="size-4 text-muted-foreground shrink-0" />
              <Link
                to="/estimates/$estimateId"
                params={{ estimateId: e.id }}
                className="text-sm font-medium hover:text-accent-yellow truncate flex-1"
              >
                {e.name}
              </Link>
              <span className="text-[10px] font-mono text-muted-foreground capitalize">{e.estimate_type ?? "general"}</span>
              <span className="text-[10px] font-mono text-muted-foreground capitalize">{e.status}</span>
              <span className="text-[10px] font-mono text-muted-foreground">{new Date(e.created_at).toLocaleDateString()}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
