import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type CompanyVendor = {
  id: string;
  owner_id: string;
  company_id: string | null;
  name: string;
  category: string | null;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  website: string | null;
  license_number: string | null;
  payment_terms: string | null;
  deposit_pct: number | null;
  net_days: number | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export const VENDORS_QUERY_KEY = ["company-vendors"] as const;

/** The company the current user belongs to (first membership / owned company). */
export async function resolveCompanyId(): Promise<string | null> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.id) return null;

  const { data: owned } = await supabase
    .from("companies")
    .select("id")
    .eq("owner_id", user.id)
    .order("created_at", { ascending: false })
    .limit(1);

  if (owned?.length) return owned[0].id;

  const { data: member } = await supabase
    .from("company_members")
    .select("company_id")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1);

  return member?.[0]?.company_id ?? null;
}

export function useCompanyVendors(opts?: { activeOnly?: boolean }) {
  const activeOnly = opts?.activeOnly ?? false;
  return useQuery({
    queryKey: [...VENDORS_QUERY_KEY, { activeOnly }],
    queryFn: async () => {
      let q = supabase.from("company_vendors").select("*").order("name");
      if (activeOnly) q = q.eq("is_active", true);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as CompanyVendor[];
    },
  });
}

export function useVendorActions() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: VENDORS_QUERY_KEY });

  const create = async (patch: Partial<CompanyVendor> & { name: string }) => {
    const company_id = patch.company_id ?? (await resolveCompanyId());
    const { data, error } = await supabase
      .from("company_vendors")
      .insert({ ...patch, company_id } as never)
      .select("*")
      .single();
    if (error) throw error;
    invalidate();
    return data as CompanyVendor;
  };

  const update = async (id: string, patch: Partial<CompanyVendor>) => {
    const { error } = await supabase.from("company_vendors").update(patch as never).eq("id", id);
    if (error) throw error;
    invalidate();
  };

  const remove = async (id: string) => {
    const { error } = await supabase.from("company_vendors").delete().eq("id", id);
    if (error) throw error;
    invalidate();
  };

  return { create, update, remove, invalidate };
}
