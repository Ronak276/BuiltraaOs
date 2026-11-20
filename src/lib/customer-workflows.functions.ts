import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { sendEmail } from "@/lib/email.service";
import type { Contact } from "@/hooks/use-contacts";

const customerEmailSchema = z.object({
  customerId: z.string().uuid(),
  subject: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(10000),
});

export const sendCustomerEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => customerEmailSchema.parse(input))
  .handler(async ({ data, context }: { data: z.infer<typeof customerEmailSchema>; context: { supabase: SupabaseClient<Database> } }) => {
    const db = context.supabase;
    const { data: row } = await db.from("company_contacts").select("*").eq("id", data.customerId).maybeSingle();
    if (!row) throw new Error("Customer is unavailable.");
    const { data: allowed } = await db.rpc("cu_workspace_permission", { resource_owner: row.owner_id, permission_key: "edit" });
    if (!allowed) throw new Error("Customer email permission required.");
    const customer = row as unknown as Contact;
    const primary = customer.related_contacts?.find((contact) => contact.id === customer.primary_contact_id);
    const to = z.string().email().parse(primary ? primary.email : customer.email);
    const html = data.body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r?\n/g, "<br>");
    const result = await sendEmail({ to, subject: data.subject, html });
    if (!result.success || !["smtp", "resend"].includes(result.provider)) throw new Error("Email could not be sent.");
    const { error } = await (db as any).from("company_contact_activity").insert({
      contact_id: customer.id, activity_type: "email", title: data.subject, details: data.body,
    });
    return { logged: !error };
  });
