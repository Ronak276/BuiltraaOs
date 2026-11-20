import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { resolveCompanyId } from "@/hooks/use-company-vendors";

export type RelatedContact = { id: string; name: string; email: string | null; phone: string | null; role: string | null };

export type Contact = {
  customer_status?: "active" | "inactive";
  customer_tags?: string[];
  archived_at?: string | null;
  access_user_ids?: string[] | null;
  related_contacts?: RelatedContact[];
  primary_contact_id?: string | null;
  linked_project_ids?: string[];
  primary_location_id?: string | null;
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
    if (error) throw new Error(error.message);
    invalidate();
    return data as unknown as Contact;
  };

  const createMany = async (rows: Array<Partial<Contact> & { name: string }>) => {
    const company_id = await resolveCompanyId();
    const { error } = await supabase.from("company_contacts")
      .insert(rows.map((row) => ({ ...row, company_id })) as never);
    if (error) throw new Error(error.message);
    await invalidate();
  };

  const update = async (id: string, patch: Partial<Contact>) => {
    const { error } = await supabase.from("company_contacts").update(patch as never).eq("id", id);
    if (error) throw new Error(error.message);
    await invalidate();
  };

  const remove = async (id: string) => {
    const { error } = await supabase.from("company_contacts").delete().eq("id", id);
    if (error) throw new Error(error.message);
    invalidate();
  };

  return { create, createMany, update, remove, invalidate };
}
