import type { CompanyVendor } from "@/hooks/use-company-vendors";
import { evaluateVendorCompliance, evaluateVendorEnforcement } from "@/lib/vendor-onboarding";

export function getVendorPaymentDecision(vendor: CompanyVendor, projectId?: string | null) {
  const compliance = evaluateVendorCompliance({ ...vendor, project_id: projectId });
  const enforcement = evaluateVendorEnforcement({
    ...vendor,
    documents: vendor.documents?.filter((document) => !document.is_archived),
  });
  const issues = [...compliance.expired, ...compliance.missing.map((document) => `Missing ${document}`)];
  if (!issues.length && enforcement.primaryIssue && enforcement.daysExpired > 0) {
    issues.push(enforcement.primaryIssue);
  }
  const blocked = enforcement.isPaymentBlocked && enforcement.enforcementMode === "hard_stop";
  return { blocked, issues };
}
