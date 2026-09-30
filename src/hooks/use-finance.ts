import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { loadDealFinance, type DealFinance } from "@/lib/finance/deal-facts";
import { loadCompanyBranding } from "@/lib/company-branding";

export type DealOption = { id: string; label: string };

export function useFinanceDeals() {
  return useQuery({
    queryKey: ["finance-deals"],
    queryFn: async (): Promise<DealOption[]> => {
      const { data, error } = await supabase
        .from("deals")
        .select("id, address, city, state")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []).map((d) => ({
        id: d.id,
        label:
          [d.address, [d.city, d.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ") ||
          "Untitled deal",
      }));
    },
  });
}

export function useDealFinance(dealId: string | null) {
  return useQuery({
    queryKey: ["finance-deal", dealId],
    enabled: !!dealId,
    queryFn: () => loadDealFinance(dealId as string),
  });
}

/** All deals loaded for portfolio / company scope. Parallel load with Promise.allSettled for instant rendering. */
export function useAllDealFinance(enabled: boolean) {
  const deals = useFinanceDeals();
  return useQuery({
    queryKey: ["finance-all", (deals.data ?? []).map((d) => d.id).join(",")],
    enabled: enabled && !!deals.data?.length,
    queryFn: async (): Promise<DealFinance[]> => {
      const dealList = deals.data ?? [];
      const results = await Promise.allSettled(dealList.map((d) => loadDealFinance(d.id)));
      const out: DealFinance[] = [];
      results.forEach((res) => {
        if (res.status === "fulfilled" && res.value) {
          out.push(res.value);
        }
      });
      return out;
    },
  });
}

export function useCompanyBranding() {
  return useQuery({ queryKey: ["company-branding"], staleTime: 300_000, queryFn: loadCompanyBranding });
}

export type SavedReport = {
  id: string;
  name: string;
  scope: string;
  template: string;
  deal_id: string | null;
  params: Record<string, unknown>;
  created_at: string;
};

export function useSavedReports() {
  return useQuery({
    queryKey: ["finance-saved-reports"],
    queryFn: async (): Promise<SavedReport[]> => {
      const { data, error } = await supabase
        .from("finance_saved_reports")
        .select("id, name, scope, template, deal_id, params, created_at")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as SavedReport[];
    },
  });
}

export function useSaveReport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      name: string;
      scope: string;
      template: string;
      dealId: string | null;
      params: Record<string, unknown>;
    }) => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Not signed in");
      const { error } = await supabase.from("finance_saved_reports").insert({
        owner_id: user.id,
        name: input.name,
        scope: input.scope,
        template: input.template,
        deal_id: input.dealId,
        params: input.params as never,
      });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["finance-saved-reports"] }),
  });
}

export function useDeleteReport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("finance_saved_reports").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["finance-saved-reports"] }),
  });
}
