import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { VendorDetailSheet } from "@/components/vendor-detail-sheet";
import { useCompanyVendors } from "@/hooks/use-company-vendors";
import { supabase } from "@/integrations/supabase/client";
import { evaluateVendorCompliance } from "@/lib/vendor-onboarding";

type ProjectSource = { project_id: string | null; deal_id: string | null };

export async function fetchVendorProjectAssignments() {
  const { data: projects, error } = await supabase
    .from("projects")
    .select("id, name, source_deal_id")
    .order("name");
  if (error) throw error;

  const projectIds = new Set(projects.map((project) => project.id));
  const projectIdsByDeal = new Map<string, string[]>();
  for (const project of projects) {
    if (!project.source_deal_id) continue;
    const ids = projectIdsByDeal.get(project.source_deal_id) ?? [];
    ids.push(project.id);
    projectIdsByDeal.set(project.source_deal_id, ids);
  }

  const vendorsByProject = new Map<string, Set<string>>();
  function add(vendorId: string | null, parent: ProjectSource | null) {
    if (!vendorId || !parent) return;
    const matched = parent.project_id
      ? [parent.project_id]
      : projectIdsByDeal.get(parent.deal_id ?? "") ?? [];
    // A deal-only assignment can be resolved when its project is unambiguous.
    if (matched.length !== 1 || !projectIds.has(matched[0])) return;
    const projectId = matched[0];
    const vendorIds = vendorsByProject.get(projectId) ?? new Set<string>();
    vendorIds.add(vendorId);
    vendorsByProject.set(projectId, vendorIds);
  }

  const pageSize = 500;
  for (let offset = 0, moreLines = true, moreTasks = true; moreLines || moreTasks; offset += pageSize) {
    const [lines, tasks] = await Promise.all([
      moreLines
        ? supabase.from("estimate_items")
            .select("vendor_id, estimates!estimate_items_estimate_id_fkey(project_id, deal_id)")
            .not("vendor_id", "is", null)
            .order("id").range(offset, offset + pageSize - 1)
        : null,
      moreTasks
        ? supabase.from("schedule_tasks")
            .select("assignee_member_id, schedules!schedule_tasks_schedule_id_fkey(project_id, deal_id)")
            .eq("assignee_kind", "vendor")
            .not("assignee_member_id", "is", null)
            .order("id").range(offset, offset + pageSize - 1)
        : null,
    ]);
    if (lines?.error) throw lines.error;
    if (tasks?.error) throw tasks.error;
    for (const line of lines?.data ?? []) add(line.vendor_id, line.estimates);
    for (const task of tasks?.data ?? []) add(task.assignee_member_id, task.schedules);
    moreLines = (lines?.data?.length ?? 0) === pageSize;
    moreTasks = (tasks?.data?.length ?? 0) === pageSize;
  }

  return projects.map((project) => ({ ...project, vendorIds: [...(vendorsByProject.get(project.id) ?? [])] }));
}

export function VendorComplianceDashboard() {
  const [projectId, setProjectId] = useState("");
  const [vendorId, setVendorId] = useState<string | null>(null);
  const vendors = useCompanyVendors();
  const projects = useQuery({
    queryKey: ["vendor-assignments", "project-compliance"],
    queryFn: fetchVendorProjectAssignments,
  });

  const vendorsById = new Map(vendors.data?.map((vendor) => [vendor.id, vendor]));
  const rows = (projects.data ?? [])
    .filter((project) => !projectId || project.id === projectId)
    .flatMap((project) => project.vendorIds.flatMap((id) => {
      const vendor = vendorsById.get(id);
      if (!vendor) return [];
      const result = evaluateVendorCompliance({ ...vendor, project_id: project.id });
      if (result.isApproved) return [];
      return [{
        project,
        vendor,
        status: result.expired.length ? "Expired" : "Missing documents",
        issues: [...result.expired, ...result.missing.map((document) => `Missing ${document}`)],
      }];
    }))
    .sort((a, b) => a.project.name.localeCompare(b.project.name) || a.vendor.name.localeCompare(b.vendor.name));

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-xl font-semibold">Vendor Compliance</h2>
        <label className="space-y-1 text-sm font-medium">
          <span className="block">Project</span>
          <select
            className="h-9 min-w-48 rounded-md border border-input bg-background px-3 text-sm"
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
          >
            <option value="">All projects</option>
            {projects.data?.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
        </label>
      </div>
      {vendors.isLoading || projects.isLoading ? (
        <p role="status" className="text-sm text-muted-foreground">Loading vendor compliance…</p>
      ) : vendors.isError || projects.isError ? (
        <p role="alert" className="text-sm text-destructive">Vendor compliance could not be loaded.</p>
      ) : rows.length === 0 ? (
        <p className="rounded-lg border border-border p-4 text-sm text-muted-foreground">No non-compliant vendors found for this selection.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/40 text-muted-foreground">
              <tr>
                {["Project", "Vendor", "Status", "Document issue"].map((label) => (
                  <th key={label} scope="col" className="px-4 py-3 font-medium">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map(({ project, vendor, status, issues }) => (
                <tr key={`${project.id}:${vendor.id}`}>
                  <td className="px-4 py-3 align-top">{project.name}</td>
                  <td className="px-4 py-3 align-top">
                    <button type="button" className="text-left font-medium text-primary hover:underline" onClick={() => setVendorId(vendor.id)}>
                      {vendor.name}
                    </button>
                  </td>
                  <td className="px-4 py-3 align-top">{status}</td>
                  <td className="px-4 py-3 align-top">
                    <ul className="list-disc space-y-1 pl-4">
                      {issues.map((issue) => <li key={issue}>{issue}</li>)}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <VendorDetailSheet vendorId={vendorId} open={!!vendorId} onOpenChange={(open) => { if (!open) setVendorId(null); }} />
    </section>
  );
}
