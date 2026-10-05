import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getCompanyConfig,
  saveCompanyConfig,
  type CompanyConfiguration,
  DEFAULT_COMPANY_CONFIG,
} from "@/lib/company-profile.functions";
import { useTimeCompany } from "@/hooks/use-time-company";

export type { CompanyConfiguration };
export { DEFAULT_COMPANY_CONFIG };

/**
 * Returns the company configuration spine for the current user's active company.
 * Automatically resolves the company ID and falls back gracefully.
 */
export function useCompanyConfiguration(overrideCompanyId?: string | null) {
  const { data: timeCompany } = useTimeCompany();
  const companyId = overrideCompanyId || timeCompany?.company?.id;

  const query = useQuery({
    queryKey: ["company-configuration", companyId],
    queryFn: async () => {
      if (!companyId) return null;
      const res = await getCompanyConfig({ data: { companyId } });
      return res.config;
    },
    enabled: !!companyId,
    staleTime: 60_000,
  });

  return {
    companyId,
    config: query.data ?? (companyId ? { company_id: companyId, ...DEFAULT_COMPANY_CONFIG } : null),
    isLoading: query.isLoading,
    refetch: query.refetch,
  };
}

/**
 * Mutation hook to update the active company configuration.
 */
export function useUpdateCompanyConfiguration() {
  const qc = useQueryClient();
  const { data: timeCompany } = useTimeCompany();

  return useMutation({
    mutationFn: async ({
      companyId,
      config,
    }: {
      companyId?: string;
      config: Partial<CompanyConfiguration>;
    }) => {
      const targetCompanyId = companyId || timeCompany?.company?.id;
      if (!targetCompanyId) throw new Error("No company found to update configuration.");
      const res = await saveCompanyConfig({
        data: {
          companyId: targetCompanyId,
          config,
        },
      });
      return res.config;
    },
    onSuccess: (updatedConfig) => {
      if (updatedConfig?.company_id) {
        qc.setQueryData(["company-configuration", updatedConfig.company_id], updatedConfig);
        qc.invalidateQueries({ queryKey: ["company-configuration", updatedConfig.company_id] });
      }
      qc.invalidateQueries({ queryKey: ["company-configuration"] });
      qc.invalidateQueries({ queryKey: ["company-cost-codes"] });
    },
  });
}
