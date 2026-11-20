export type VendorBillTermsSource = {
  payment_terms?: string | null;
  net_days?: number | null;
  deposit_pct?: number | null;
  retainage_pct?: number | null;
  billing_cadence?: string | null;
  lien_waiver_required?: boolean | null;
} | null;

/** Snapshot vendor terms and calculate the bill due date from its bill date. */
export function getVendorBillTerms(billDate: string, vendor?: VendorBillTermsSource) {
  const parsedNetDays = vendor?.net_days ?? Number(vendor?.payment_terms?.match(/net\s*(\d+)/i)?.[1]);
  const receiptTerms = /due\s*on\s*receipt|upon\s*receipt/i.test(vendor?.payment_terms || "");
  const netDays = Number.isFinite(parsedNetDays) ? parsedNetDays : receiptTerms ? 0 : null;
  let dueDate: string | null = null;
  if (netDays != null && billDate) {
    const date = new Date(`${billDate.slice(0, 10)}T00:00:00.000Z`);
    if (!Number.isNaN(date.getTime())) {
      date.setUTCDate(date.getUTCDate() + netDays);
      dueDate = date.toISOString().slice(0, 10);
    }
  }
  return {
    payment_terms: vendor?.payment_terms || (netDays != null ? (netDays === 0 ? "Due on receipt" : `Net ${netDays}`) : null),
    net_days: netDays,
    deposit_pct: vendor?.deposit_pct ?? null,
    retainage_pct: vendor?.retainage_pct ?? null,
    billing_cadence: vendor?.billing_cadence ?? null,
    lien_waiver_required: vendor?.lien_waiver_required ?? null,
    due_date: dueDate,
  };
}
export function getBillPayable(amount: number, retainagePct?: number | null) {
  const grossCents = Math.round((Number.isFinite(amount) ? Math.max(0, amount) : 0) * 100);
  const rate = Number.isFinite(retainagePct) ? Math.min(100, Math.max(0, retainagePct ?? 0)) : 0;
  const heldCents = Math.round((grossCents * rate) / 100);
  return { held: heldCents / 100, netPayable: (grossCents - heldCents) / 100 };
}
