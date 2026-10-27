export type VendorBillTermsSource = {
  payment_terms?: string | null;
  net_days?: number | null;
  deposit_pct?: number | null;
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
    due_date: dueDate,
  };
}
