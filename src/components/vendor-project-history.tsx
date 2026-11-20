import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import type {
  VendorBillItem,
  VendorEstimateItemAssignment,
  VendorScheduleTaskAssignment,
} from "@/hooks/use-vendor-detail";

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

interface ProjectHistory {
  name: string;
  projectId?: string;
  dealId?: string;
  lines: VendorEstimateItemAssignment[];
  tasks: VendorScheduleTaskAssignment[];
  bills: VendorBillItem[];
}

export function VendorProjectHistory({
  lines = [],
  tasks = [],
  bills = [],
  loading,
  failed,
}: {
  lines?: VendorEstimateItemAssignment[];
  tasks?: VendorScheduleTaskAssignment[];
  bills?: VendorBillItem[];
  loading: boolean;
  failed: boolean;
}) {
  const postedBills = bills.filter((bill) =>
    bill.source === "estimate_bill" &&
    !["void", "committed", "po", "subcontract"].includes(bill.status.toLowerCase()),
  );
  const records = [...lines, ...tasks, ...postedBills];
  const projectIds = [...new Set(records.flatMap((record) => record.project_id ? [record.project_id] : []))].sort();
  const dealIds = [...new Set(records.flatMap((record) => record.deal_id ? [record.deal_id] : []))].sort();
  const { data: projects = [], isLoading, isError } = useQuery({
    queryKey: ["vendor-history-projects", projectIds, dealIds],
    enabled: projectIds.length > 0 || dealIds.length > 0,
    queryFn: async () => {
      const results = await Promise.all([
        projectIds.length
          ? supabase.from("projects").select("id, name, source_deal_id").in("id", projectIds)
          : null,
        dealIds.length
          ? supabase.from("projects").select("id, name, source_deal_id").in("source_deal_id", dealIds)
          : null,
      ]);
      for (const result of results) {
        if (result?.error) throw result.error;
      }
      const rows = results.flatMap((result) => result?.data ?? []);
      return [...new Map(rows.map((project) => [project.id, project])).values()];
    },
  });

  if (loading || isLoading) return <p className="text-sm text-muted-foreground">Loading project history…</p>;

  const projectsById = new Map(projects.map((project) => [project.id, project]));
  const projectsByDeal = new Map<string, string | null>();
  function associateDeal(dealId: string, projectId: string) {
    const existing = projectsByDeal.get(dealId);
    projectsByDeal.set(dealId, existing === undefined || existing === projectId ? projectId : null);
  }
  for (const project of projects) {
    if (!project.source_deal_id) continue;
    associateDeal(project.source_deal_id, project.id);
  }

  for (const record of records) {
    if (record.deal_id && record.project_id) associateDeal(record.deal_id, record.project_id);
  }

  const history = new Map<string, ProjectHistory>();
  function group(
    record: { project_id?: string | null; deal_id?: string | null },
    fallbackKey: string,
    name: string,
  ) {
    const dealId = record.deal_id ?? undefined;
    const projectId = record.project_id ?? projectsByDeal.get(dealId ?? "") ?? undefined;
    const key = projectId ? `project:${projectId}` : dealId ? `deal:${dealId}` : fallbackKey;
    let entry = history.get(key);
    if (!entry) {
      const project = projectId ? projectsById.get(projectId) : undefined;
      entry = { name: project?.name ?? name, projectId, dealId, lines: [], tasks: [], bills: [] };
      history.set(key, entry);
    }
    return entry;
  }

  for (const line of lines) {
    group(line, `estimate:${line.estimate_id}`, line.deal_address || line.estimate_name).lines.push(line);
  }
  for (const task of tasks) {
    group(task, `schedule:${task.schedule_id}`, task.deal_address || task.schedule_title).tasks.push(task);
  }
  for (const bill of postedBills) {
    const key = bill.estimate_id ? `estimate:${bill.estimate_id}` : "unlinked";
    group(bill, key, bill.estimate_id || bill.deal_id ? bill.project_title || "Unnamed project" : "Unlinked bills").bills.push(bill);
  }

  return (
    <div className="space-y-4">
      {(failed || isError) && <p role="status" className="text-sm text-muted-foreground">Some project history could not be loaded.</p>}
      {history.size === 0 && !failed && !isError && <p className="text-sm text-muted-foreground">No project history for this vendor yet.</p>}
      {[...history].sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([key, project]) => (
        <section key={key} className="space-y-4 rounded-xl border border-border p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-semibold">
              {project.projectId && projectsById.has(project.projectId) ? (
                <Link className="hover:underline" to="/projects/$projectId" params={{ projectId: project.projectId }}>{project.name}</Link>
              ) : project.dealId ? (
                <Link className="hover:underline" to="/deals/$dealId" params={{ dealId: project.dealId }}>{project.name}</Link>
              ) : project.name}
            </h3>
            <p className="text-sm text-muted-foreground">
              Billed <strong className="text-foreground">{currency.format(project.bills.reduce((total, bill) => total + bill.amount, 0))}</strong>
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <h4 className="text-xs font-semibold">Estimate lines ({project.lines.length})</h4>
              {project.lines.length === 0 && <p className="text-xs text-muted-foreground">No assigned lines</p>}
              <ul className="divide-y divide-border text-xs">
                {project.lines.map((line) => (
                  <li key={line.id} className="flex justify-between gap-2 py-2">
                    <Link className="hover:underline" to="/estimates/$estimateId" params={{ estimateId: line.estimate_id }}>{line.description}</Link>
                    <span className="shrink-0">{currency.format(line.total_amount)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="text-xs font-semibold">Schedule tasks ({project.tasks.length})</h4>
              {project.tasks.length === 0 && <p className="text-xs text-muted-foreground">No assigned tasks</p>}
              <ul className="divide-y divide-border text-xs">
                {project.tasks.map((task) => (
                  <li key={task.id} className="py-2">
                    <Link className="hover:underline" to="/schedules/$scheduleId" params={{ scheduleId: task.schedule_id }}>{task.name}</Link>
                    <p className="text-muted-foreground">
                      {task.start_date || task.end_date ? `${task.start_date || "—"} – ${task.end_date || "—"}` : "Unscheduled"}
                      {task.amount != null && ` · ${currency.format(task.amount)}`}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      ))}
    </div>
  );
}
