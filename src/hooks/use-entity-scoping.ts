import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  listCompanyEntities,
  createCompanyEntity,
  verifyProjectAccess,
  type CompanyEntity,
} from "@/lib/entity-scoping.functions";
import { useTimeCompany } from "@/hooks/use-time-company";
import type { RoleCapabilities, CompanyRole } from "@/lib/permissions";

export type { CompanyEntity };

/**
 * Lists operating entities for the company (e.g. Personal Portfolio vs Opportunity Fund I).
 */
export function useCompanyEntities(overrideCompanyId?: string | null) {
  const { data: timeCompany } = useTimeCompany();
  const companyId = overrideCompanyId || timeCompany?.company?.id;

  const query = useQuery({
    queryKey: ["company-entities", companyId],
    queryFn: async () => {
      if (!companyId) return [];
      const res = await listCompanyEntities({ data: { companyId } });
      return res.entities;
    },
    enabled: !!companyId,
    staleTime: 60_000,
  });

  return {
    entities: query.data || [],
    isLoading: query.isLoading,
    refetch: query.refetch,
    companyId,
  };
}

/**
 * Mutation to add a new entity (e.g. Fund I, Joint Venture, Personal Portfolio).
 */
export function useCreateCompanyEntity() {
  const qc = useQueryClient();
  const { data: timeCompany } = useTimeCompany();

  return useMutation({
    mutationFn: async ({
      name,
      code,
      entityType,
      companyId,
    }: {
      name: string;
      code: string;
      entityType?: "personal" | "fund" | "joint_venture" | "operations";
      companyId?: string;
    }) => {
      const targetCompanyId = companyId || timeCompany?.company?.id;
      if (!targetCompanyId) throw new Error("No active company found");
      const res = await createCompanyEntity({
        data: {
          companyId: targetCompanyId,
          name,
          code,
          entityType,
        },
      });
      return res.entity;
    },
    onSuccess: (entity) => {
      if (entity?.company_id) {
        qc.invalidateQueries({ queryKey: ["company-entities", entity.company_id] });
      }
      qc.invalidateQueries({ queryKey: ["company-entities"] });
    },
  });
}

/**
 * Server-Side Access Verification Hook for a Project (Task X2).
 * Refuses access if the user attempts to view a project outside their entity scope.
 */
export function useProjectAccessGuard(projectId: string) {
  return useQuery({
    queryKey: ["project-access-guard", projectId],
    queryFn: async () => {
      if (!projectId) return null;
      return verifyProjectAccess({ data: { projectId } });
    },
    enabled: !!projectId,
    staleTime: 30_000,
  });
}
