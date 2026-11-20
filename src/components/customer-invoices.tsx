import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DealCustomer, useDealCustomer } from "@/components/deal-customer";
import { usePermissions } from "@/hooks/use-permissions";
import { supabase } from "@/integrations/supabase/client";

type CustomerInvoice = { id: string; deal_id: string; reference: string; total: number; amount_paid: number };
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function useCustomerInvoices(dealId?: string, enabled = true) {
  return useQuery({
    queryKey: ["customer-invoices", dealId ?? null],
    enabled,
    queryFn: async () => {
      let query = (supabase as any).from("customer_invoices").select("id,deal_id,reference,total,amount_paid").order("created_at", { ascending: false });
      if (dealId) query = query.eq("deal_id", dealId);
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as CustomerInvoice[];
    },
  });
}

export function CustomerInvoices({ dealId }: { dealId: string }) {
  const { can } = usePermissions();
  const customer = useDealCustomer(dealId);
  const invoices = useCustomerInvoices(dealId, !!customer && can.deal_financials);
  const qc = useQueryClient();
  const [reference, setReference] = useState("");
  const [total, setTotal] = useState("");
  const [saving, setSaving] = useState(false);
  if (!customer || !can.deal_financials) return null;
  return <section className="space-y-3 rounded-xl border bg-card p-4">
    <h2 className="font-semibold">Customer invoices</h2>
    <DealCustomer dealId={dealId} />
    {invoices.isError && <p role="alert">Invoices could not be loaded.</p>}
    {invoices.data?.map((invoice) => <article className="flex flex-wrap items-center gap-2 border-t py-2 text-sm" key={invoice.id}>
      <strong>{invoice.reference}</strong><span>{money.format(invoice.total)} · {money.format(invoice.total - invoice.amount_paid)} open</span>
      {can.edit && invoice.amount_paid < invoice.total && <Button size="sm" type="button" variant="outline" disabled={saving} onClick={async () => {
        setSaving(true);
        try {
          const { error } = await (supabase as any).from("customer_invoices").update({ amount_paid: invoice.total }).eq("id", invoice.id).select("id").single();
          if (error) throw error;
          await qc.invalidateQueries({ queryKey: ["customer-invoices"] });
        } catch { toast.error("Payment could not be recorded."); }
        finally { setSaving(false); }
      }}>Record full payment</Button>}
    </article>)}
    {can.edit && <form className="flex flex-wrap gap-2" onSubmit={async (event) => {
      event.preventDefault();
      setSaving(true);
      try {
        const { error } = await (supabase as any).from("customer_invoices").insert({ deal_id: dealId, reference: reference.trim(), total: Number(total) });
        if (error) throw error;
        setReference(""); setTotal("");
        await qc.invalidateQueries({ queryKey: ["customer-invoices"] });
      } catch { toast.error("Invoice could not be saved."); }
      finally { setSaving(false); }
    }}>
      <Input className="w-44" required aria-label="Invoice reference" placeholder="Invoice reference" value={reference} onChange={(event) => setReference(event.target.value)} />
      <Input className="w-32" type="number" required min="0.01" step="0.01" aria-label="Invoice total" placeholder="Total" value={total} onChange={(event) => setTotal(event.target.value)} />
      <Button disabled={saving}>Add invoice</Button>
    </form>}
  </section>;
}

export function CustomerReports() {
  const invoices = useCustomerInvoices();
  const deals = useQuery({
    queryKey: ["customer-report-deals"],
    queryFn: async () => {
      const { data, error } = await supabase.from("deals").select("id,customer_id").not("customer_id", "is", null);
      if (error) throw error;
      return data ?? [];
    },
  });
  const contacts = useQuery({
    queryKey: ["customer-report-contacts"],
    queryFn: async () => {
      const { data, error } = await supabase.from("company_contacts").select("id,name").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const dealCustomers = new Map(deals.data?.map((deal) => [deal.id, deal.customer_id]));
  const totals = new Map<string, { open: number; revenue: number }>();
  for (const invoice of invoices.data ?? []) {
    const customer = dealCustomers.get(invoice.deal_id);
    if (!customer) continue;
    const row = totals.get(customer) ?? { open: 0, revenue: 0 };
    row.open += Math.round((Number(invoice.total) - Number(invoice.amount_paid)) * 100);
    row.revenue += Math.round(Number(invoice.amount_paid) * 100);
    totals.set(customer, row);
  }
  const rows = (contacts.data ?? []).flatMap((customer) => {
    const total = totals.get(customer.id);
    return total ? [{ customer, open: total.open / 100, revenue: total.revenue / 100 }] : [];
  });
  const reports = [
    { key: "open", title: "Open balances" },
    { key: "revenue", title: "Revenue by customer" },
  ] as const;
  const loading = invoices.isLoading || deals.isLoading || contacts.isLoading;
  if (invoices.isError || deals.isError || contacts.isError) return <p role="alert">Customer reports could not be loaded.</p>;
  if (loading) return <p>Loading customer reports…</p>;
  return <div className="grid gap-4 md:grid-cols-2">
    {reports.map(({ key, title }) => <section className="space-y-3 rounded-xl border bg-card p-4" key={key}>
      <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">{title}</h2>
        <Button size="sm" variant="outline" onClick={async () => {
          try {
            const xlsx = await import("xlsx");
            const workbook = xlsx.utils.book_new();
            const sheet = xlsx.utils.aoa_to_sheet([["Customer", title], ...rows.filter((row) => row[key] > 0).map((row) => [row.customer.name, row[key]])]);
            xlsx.utils.book_append_sheet(workbook, sheet, title);
            xlsx.writeFile(workbook, `${title}.xlsx`);
          } catch { toast.error("Excel export failed."); }
        }}>Export Excel</Button>
      </div>
      <p className="text-xs text-muted-foreground">{key === "open" ? "Unpaid amounts on customer invoices" : "Payments recorded against customer invoices"}</p>
      <ul className="text-sm">
        {rows.filter((row) => row[key] > 0).map((row) => <li className="flex justify-between border-t py-2" key={row.customer.id}><span>{row.customer.name}</span><strong>{money.format(row[key])}</strong></li>)}
      </ul>
    </section>)}
  </div>;
}
