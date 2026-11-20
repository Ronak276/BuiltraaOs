import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { fetchVendorProjectAssignments } from "@/components/vendor-compliance-dashboard";
import { useCompanyVendors } from "@/hooks/use-company-vendors";
import { getVendorPaymentDecision } from "@/lib/vendor-payment-compliance";

export function ProjectVendorComplianceFlag({ projectId }: { projectId: string }) {
  const { data: projects } = useQuery({
    queryKey: ["vendor-assignments", "project-compliance"],
    queryFn: fetchVendorProjectAssignments,
  });
  const { data: vendors = [] } = useCompanyVendors();
  const assigned = new Set(projects?.find((project) => project.id === projectId)?.vendorIds);
  const flagged = vendors.filter((vendor) => assigned.has(vendor.id)).flatMap((vendor) => {
    const { issues } = getVendorPaymentDecision(vendor, projectId);
    return issues.length ? [{ vendor, issues }] : [];
  });

  if (!flagged.length) return null;
  return (
    <section className="rounded-lg border border-red-500/35 bg-red-500/5 p-3 text-sm" aria-label="Vendor compliance issues">
      <h2 className="flex items-center gap-2 font-semibold text-red-700 dark:text-red-300">
        <AlertTriangle className="size-4 shrink-0" /> Vendor compliance issues
      </h2>
      <ul className="mt-1.5 space-y-1 pl-6">
        {flagged.map(({ vendor, issues }) => (
          <li key={vendor.id}><strong>{vendor.name}</strong> · {issues.join(" · ")}</li>
        ))}
      </ul>
    </section>
  );
}
