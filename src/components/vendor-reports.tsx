import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useCompanyVendors } from "@/hooks/use-company-vendors";
import { supabase } from "@/integrations/supabase/client";
import { vendorExpiryRows, vendorSpendRows, type SpendBill } from "@/lib/vendor-reports";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

async function loadSpendBills() {
  const bills = new Map<string, SpendBill>();
  const pageSize = 200;
  for (let offset = 0; ; offset += pageSize) {
    const { data: estimates, error } = await supabase.from("estimates").select("id")
      .order("id").range(offset, offset + pageSize - 1);
    if (error) throw error;
    if (!estimates.length) break;
    const keys = estimates.map((estimate) => `estimate_bills:${estimate.id}`);
    const settings = await (supabase as any).from("app_settings").select("value").in("key", keys);
    if (settings.error && settings.error.code !== "42501") throw settings.error;
    for (const record of settings.data ?? []) {
      try {
        const entries = typeof record.value === "string" ? JSON.parse(record.value) : record.value;
        if (Array.isArray(entries)) for (const entry of entries) if (entry?.id) bills.set(entry.id, entry);
      } catch { /* Ignore invalid legacy billing records. */ }
    }
    if (estimates.length < pageSize) break;
  }
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from("estimate_item_bills").select("*")
      .order("id").range(offset, offset + pageSize - 1);
    if (error) throw error;
    for (const bill of data) {
      const fallback = bills.get(bill.id);
      bills.set(bill.id, { ...fallback, ...bill, paid_amount: bill.paid_amount ?? fallback?.paid_amount });
    }
    if (data.length < pageSize) break;
  }
  return [...bills.values()];
}

export function VendorReports() {
  const [report, setReport] = useState<"expiry" | "spend">("expiry");
  const vendors = useCompanyVendors();
  const spend = useQuery({ queryKey: ["estimate-bills", "vendor-spend-report"], queryFn: loadSpendBills, enabled: report === "spend" });
  const isExpiry = report === "expiry";
  const headers = isExpiry ? ["Vendor", "Document", "Expiry date", "Days remaining"] : ["Vendor", "Recorded payments", "Spend (USD)"];
  const rows = isExpiry
    ? vendorExpiryRows(vendors.data ?? []).map((row) => [row.vendor, row.document, row.date, row.days])
    : vendorSpendRows(vendors.data ?? [], spend.data ?? []).map((row) => [row.vendor, row.payments, row.amount]);
  const loading = vendors.isLoading || (!isExpiry && spend.isLoading);
  const failed = vendors.isError || (!isExpiry && spend.isError);
  const exportReport = async () => {
    try {
      const xlsx = await import("xlsx");
      const sheet = xlsx.utils.aoa_to_sheet([headers, ...rows]);
      sheet["!cols"] = headers.map((header, index) => ({ wch: index === 0 ? 32 : Math.max(header.length + 4, 20) }));
      if (!isExpiry) rows.forEach((_, index) => { sheet[`C${index + 2}`].z = '"$"#,##0.00'; });
      const workbook = xlsx.utils.book_new();
      const name = isExpiry ? "Expiring in 90 days" : "Spend by vendor";
      xlsx.utils.book_append_sheet(workbook, sheet, name);
      xlsx.writeFile(workbook, `${name.toLowerCase().replaceAll(" ", "-")}.xlsx`);
    } catch {
      toast.error("Could not export the vendor report.");
    }
  };
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold">Vendor reports</h2>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="space-y-1 text-sm font-medium"><span className="block">Report</span>
          <select className="h-9 rounded-md border border-input bg-background px-3" value={report}
            onChange={(event) => setReport(event.target.value === "spend" ? "spend" : "expiry")}>
            <option value="expiry">Expiring in 90 days</option>
            <option value="spend">Spend by vendor</option>
          </select>
        </label>
        <Button type="button" variant="outline" disabled={loading || failed || !rows.length} onClick={() => void exportReport()}>
          <Download className="size-4" /> Export to Excel
        </Button>
      </div>
      {!isExpiry && <p className="text-sm text-muted-foreground">All-time payments recorded on vendor bills.</p>}
      {loading ? <p role="status">Loading report…</p> : failed ? <p role="alert">The report could not be loaded.</p> :
        !rows.length ? <p className="text-sm text-muted-foreground">{isExpiry ? "No vendor documents expire in the next 90 days." : "No vendors to report."}</p> :
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/40"><tr>{headers.map((header) => <th scope="col" key={header} className="px-4 py-3">{header}</th>)}</tr></thead>
            <tbody className="divide-y divide-border">{rows.map((row, index) => <tr key={index}>
              {row.map((cell, column) => <td key={column} className="px-4 py-3">{!isExpiry && column === 2 ? usd.format(Number(cell)) : cell}</td>)}
            </tr>)}</tbody>
          </table>
        </div>}
    </section>
  );
}
