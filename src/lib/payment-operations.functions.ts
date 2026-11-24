import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { paymentReceipt } from "@/lib/payment-receipt";
import { sendEmail } from "@/lib/email.service";
import type { Contact } from "@/hooks/use-contacts";

export const sendProjectPaymentEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        projectId: z.string().uuid(),
        rowId: z.string().uuid(),
        kind: z.enum(["receipt", "retainer"]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const { data: access } = await db.rpc("project_payment_capabilities", {
      project_key: data.projectId,
    });
    if (!access?.edit) throw new Error("Payment edit permission required.");
    const { data: project } = await db
      .from("projects")
      .select("name, deal_id, source_deal_id")
      .eq("id", data.projectId)
      .single();
    const dealId = project?.deal_id ?? project?.source_deal_id;
    if (!project || !dealId) throw new Error("Link the project to a customer first.");
    const { data: deal } = await db.from("deals").select("customer_id").eq("id", dealId).single();
    if (!deal?.customer_id) throw new Error("Set a customer for this project.");
    const { data: record } = await db
      .from("company_contacts")
      .select("*")
      .eq("id", deal.customer_id)
      .single();
    if (!record) throw new Error("Project customer is unavailable.");
    const customer = record as unknown as Contact;
    const primary = customer.related_contacts?.find(
      (person) => person.id === customer.primary_contact_id,
    );
    const recipient = z
      .string()
      .email()
      .safeParse(primary ? primary.email : customer.email);
    if (!recipient.success) throw new Error("Add a valid primary contact email first.");

    if (data.kind === "receipt") {
      const { data: payment } = await db
        .from("project_payments")
        .select("*")
        .eq("project_id", data.projectId)
        .eq("id", data.rowId)
        .eq("direction", "received")
        .is("void_reason", null)
        .single();
      if (!payment) throw new Error("Received payment is unavailable.");
      const pdf = await paymentReceipt(payment, project.name);
      const result = await sendEmail({
        to: recipient.data,
        subject: "Payment receipt",
        html: "<p>Your payment receipt is attached.</p>",
        attachments: [
          {
            filename: "payment-receipt.pdf",
            contentType: "application/pdf",
            content: Buffer.from(pdf.output("arraybuffer")),
          },
        ],
      });
      if (!result.success || !["smtp", "resend"].includes(result.provider))
        throw new Error("Receipt email could not be sent.");
    } else {
      const { data: retainer } = await db
        .from("project_retainers")
        .select("*")
        .eq("project_id", data.projectId)
        .eq("id", data.rowId)
        .single();
      if (!retainer) throw new Error("Retainer is unavailable.");
      const escape = (value: string) =>
        value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const amount = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
        retainer.amount,
      );
      const result = await sendEmail({
        to: recipient.data,
        subject: "Retainer payment request",
        html: `<p>Retainer requested for ${escape(project.name)}.</p><p>${escape(retainer.label)} · ${amount}</p>`,
      });
      if (!result.success || !["smtp", "resend"].includes(result.provider))
        throw new Error("Retainer email could not be sent.");
      const { error } = await db
        .from("project_retainers")
        .update({ sent_at: new Date().toISOString() })
        .eq("id", retainer.id);
      if (error) throw new Error("Email was sent, but the sent date could not be saved.");
    }
    return { sent: true };
  });
