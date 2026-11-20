import type { CompanyVendor } from "@/hooks/use-company-vendors";
import { resolveVendorDocType } from "@/lib/vendor-onboarding";

export function vendorExpiryRows(vendors: CompanyVendor[], now = new Date()) {
  const today = Date.parse(now.toISOString().slice(0, 10));
  const rows: Array<{ vendor: string; document: string; date: string; days: number }> = [];
  for (const vendor of vendors) {
    const docs = (vendor.documents ?? []).filter((document) => !document.is_archived && document.file_url);
    const entries = docs.flatMap((document) => document.expiration_date
      ? [{ document: document.name, date: document.expiration_date.slice(0, 10) }]
      : []);
    for (const [kind, label, date] of [
      ["coi", "Certificate of Insurance (COI)", vendor.coi_expiration_date],
      ["license", "Contractor License", vendor.license_expiration_date],
    ] as const) {
      if (date && !docs.some((document) => resolveVendorDocType(document) === kind && document.expiration_date)) {
        entries.push({ document: label, date: date.slice(0, 10) });
      }
    }
    for (const entry of entries) {
      const days = (Date.parse(entry.date) - today) / 86400000;
      if (days >= 0 && days <= 90) rows.push({ vendor: vendor.name, ...entry, days });
    }
  }
  return rows.sort((a, b) => a.days - b.days || a.vendor.localeCompare(b.vendor));
}

export type SpendBill = {
  id: string;
  vendor_id?: string | null;
  vendor_name?: string | null;
  status?: string | null;
  amount?: number | null;
  paid_amount?: number | null;
};

export function vendorSpendRows(vendors: CompanyVendor[], bills: SpendBill[]) {
  const totals = new Map<string, { vendor: string; payments: number; cents: number }>();
  const names = new Map<string, string | null>();
  for (const vendor of vendors) {
    totals.set(vendor.id, { vendor: vendor.name, payments: 0, cents: 0 });
    const key = vendor.name.trim().toLowerCase();
    names.set(key, names.has(key) ? null : vendor.id);
  }
  for (const bill of bills) {
    const status = bill.status?.toLowerCase();
    if (status !== "paid" && status !== "partial") continue;
    const key = bill.vendor_id || names.get(bill.vendor_name?.trim().toLowerCase() ?? "");
    const total = key ? totals.get(key) : undefined;
    if (!total) continue;
    const paid = Number(bill.paid_amount ?? (status === "paid" ? bill.amount : 0));
    if (!Number.isFinite(paid) || paid <= 0) continue;
    total.cents += Math.round(paid * 100);
    total.payments++;
  }
  return [...totals.values()].map(({ vendor, payments, cents }) => ({ vendor, payments, amount: cents / 100 }))
    .sort((a, b) => b.amount - a.amount || a.vendor.localeCompare(b.vendor));
}
