import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { resolveCompanyId } from "@/hooks/use-company-vendors";

export type Contact = {
  id: string;
  owner_id: string;
  company_id: string | null;
  name: string;
  contact_type: string;
  company_name: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  state: string | null;
  notes: string | null;
  deal_id: string | null;
  created_at: string;
  updated_at: string;
};

export const CONTACT_TYPES = [
  { value: "client", label: "Client" },
  { value: "prospect", label: "Prospect" },
  { value: "lender", label: "Lender" },
  { value: "architect", label: "Architect / Engineer" },
  { value: "agent", label: "Agent / Broker" },
  { value: "inspector", label: "Inspector / Official" },
  { value: "other", label: "Other" },
] as const;

export const CONTACTS_QUERY_KEY = ["company-contacts"] as const;

export function useContacts() {
  return useQuery({
    queryKey: CONTACTS_QUERY_KEY,
    queryFn: async () => {
      const { data, error } = await supabase.from("company_contacts").select("*").order("name");
      if (error) throw error;
      return (data ?? []) as unknown as Contact[];
    },
  });
}

export function useContactActions() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: CONTACTS_QUERY_KEY });

  const create = async (patch: Partial<Contact> & { name: string }) => {
    const company_id = patch.company_id ?? (await resolveCompanyId());
    const { data, error } = await supabase
      .from("company_contacts")
      .insert({ ...patch, company_id } as never)
      .select("*")
      .single();
    if (error) throw error;
    invalidate();
    return data as unknown as Contact;
  };

  const update = async (id: string, patch: Partial<Contact>) => {
    const { error } = await supabase.from("company_contacts").update(patch as never).eq("id", id);
    if (error) throw error;
    invalidate();
  };

  const remove = async (id: string) => {
    const { error } = await supabase.from("company_contacts").delete().eq("id", id);
    if (error) throw error;
    invalidate();
  };

  return { create, update, remove, invalidate };
}
