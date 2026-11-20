import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/hooks/use-permissions";
import { supabase } from "@/integrations/supabase/client";
import type { Contact } from "@/hooks/use-contacts";

export function CustomerAccessPanel({ contact, onSaved }: { contact: Contact; onSaved: () => Promise<unknown> }) {
  const { userId, can } = usePermissions();
  const allowed = can.edit && (can.team_manage || userId === contact.owner_id);
  const [restricted, setRestricted] = useState(contact.access_user_ids != null);
  const [ids, choose] = useState(contact.access_user_ids ?? []);
  const [saving, setSaving] = useState(false);
  const members = useQuery({
    queryKey: ["customer-access-members", contact.company_id],
    enabled: allowed && !!contact.company_id,
    queryFn: async () => {
      const { data, error } = await supabase.from("company_members").select("user_id,display_name,email")
        .eq("company_id", contact.company_id!).eq("status", "active").not("user_id", "is", null);
      if (error) throw error;
      return data ?? [];
    },
  });
  if (!allowed || !contact.company_id) return null;
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-5">
      <h2 className="text-lg font-semibold">Customer access</h2>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={restricted} onChange={(e) => setRestricted(e.target.checked)} /> Restrict to selected workspace users</label>
      {restricted && (
        <fieldset className="space-y-2 text-sm">
          <legend className="text-muted-foreground">The record owner and company admins retain access.</legend>
          {members.data?.map((member) => member.user_id && <label key={member.user_id} className="flex items-center gap-2">
            <input type="checkbox" checked={ids.includes(member.user_id)} onChange={(e) => {
              const id = member.user_id!;
              choose((current) => e.target.checked ? [...current, id] : current.filter((user) => user !== id));
            }} />{member.display_name || member.email}
          </label>)}
        </fieldset>
      )}
      {members.isError && <p role="alert" className="text-sm text-destructive">Workspace users could not be loaded.</p>}
      <Button type="button" variant="outline" disabled={saving || (restricted && (members.isLoading || members.isError))} onClick={async () => {
        setSaving(true);
        try {
          const { error } = await supabase.from("company_contacts").update({ access_user_ids: restricted ? ids : null }).eq("id", contact.id).select("id").single();
          if (error) throw error;
          await onSaved();
          toast.success("Customer access saved.");
        } catch { toast.error("Could not save customer access."); }
        finally { setSaving(false); }
      }}>Save access</Button>
    </section>
  );
}
