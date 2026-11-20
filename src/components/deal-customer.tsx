import { useState } from "react";
import { toast } from "sonner";
import { usePermissions } from "@/hooks/use-permissions";
import { Button } from "@/components/ui/button";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useContacts } from "@/hooks/use-contacts";
import { supabase } from "@/integrations/supabase/client";

export function useDealCustomer(dealId?: string | null, estimateId?: string) {
  const contacts = useContacts();
  const deal = useQuery({
    queryKey: ["deal-customer", dealId ?? null, estimateId ?? null],
    enabled: Boolean(dealId || estimateId),
    queryFn: async () => {
      let id = dealId;
      if (!id && estimateId) {
        const { data, error } = await supabase.from("estimates").select("deal_id,project_id").eq("id", estimateId).single();
        if (error) throw error;
        id = data.deal_id;
        if (!id && data.project_id) {
          const { data: project, error: projectError } = await supabase.from("projects").select("deal_id,source_deal_id").eq("id", data.project_id).single();
          if (projectError) throw projectError;
          id = project.deal_id || project.source_deal_id;
        }
      }
      if (!id) return null;
      const { data, error } = await supabase.from("deals").select("customer_id").eq("id", id).maybeSingle();
      if (error) throw error;
      return data?.customer_id ?? null;
    },
  });
  return contacts.data?.find((contact) => contact.id === deal.data);
}

export function DealCustomer({ dealId, estimateId }: { dealId?: string | null; estimateId?: string }) {
  const customer = useDealCustomer(dealId, estimateId);
  if (!customer) return null;
  const primary = customer.related_contacts?.find((contact) => contact.id === customer.primary_contact_id);
  return <div className="text-sm text-muted-foreground">
    Customer <Link className="font-medium text-primary" to="/contacts/$contactId" params={{ contactId: customer.id }}>{customer.name}</Link>
    {primary && <span> · Primary contact {primary.name}{primary.email && ` (${primary.email})`}</span>}
  </div>;
}

export function AssignDealCustomer({ dealId, customerId }: { dealId: string; customerId?: string | null }) {
  const { can } = usePermissions();
  const { data: contacts } = useContacts();
  const qc = useQueryClient();
  const [selected, setSelected] = useState("");
  const [saving, setSaving] = useState(false);
  if (!can.edit || customerId || !contacts) return null;
  return <form className="flex flex-wrap items-center gap-2" onSubmit={async (event) => {
    event.preventDefault();
    if (!selected) return;
    setSaving(true);
    try {
      const { error } = await supabase.from("deals").update({ customer_id: selected }).eq("id", dealId)
        .is("customer_id", null).select("id").single();
      if (error) throw error;
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["deal", dealId] }),
        qc.invalidateQueries({ queryKey: ["deals"] }),
        qc.invalidateQueries({ queryKey: ["deal-customer"] }),
        qc.invalidateQueries({ queryKey: ["customer-deals"] }),
      ]);
    } catch { toast.error("Customer could not be linked. Refresh and try again."); }
    finally { setSaving(false); }
  }}>
    <select aria-label="Customer to link" className="h-9 rounded-md border bg-background px-2 text-sm" value={selected} onChange={(event) => setSelected(event.target.value)}>
      <option value="">Select a customer</option>
      {contacts.filter((contact) => ["client", "prospect"].includes(contact.contact_type) && !contact.archived_at).map((contact) => <option key={contact.id} value={contact.id}>{contact.name}</option>)}
    </select>
    <Button type="submit" size="sm" variant="outline" disabled={saving || !selected}>Link customer</Button>
  </form>;
}