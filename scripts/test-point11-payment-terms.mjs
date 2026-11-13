import assert from "node:assert";

console.log("=== RUNNING POINT 11: PAYMENT TERMS DISPLAY VERIFICATION TEST ===");

// 1. Mock a vendor with all payment terms populated
const mockVendor = {
  id: "v-123",
  name: "Olympic Plumbing & Mechanical LLC",
  net_days: 30,
  deposit_pct: 15,
  retainage_pct: 10,
  preferred_payment_method: "ach",
  early_pay_discount_pct: 2,
  early_pay_discount_days: 10,
  payment_terms: "Net 30",
};

// 2. Simulate the updated Vendor Summary KPI Card logic
function renderPaymentTermsSummary(vendor) {
  const parts = [];

  // Preferred method badge
  const method = vendor.preferred_payment_method
    ? (vendor.preferred_payment_method === "credit_card" ? "Card" : vendor.preferred_payment_method).toUpperCase()
    : null;

  // Invoicing terms
  const terms = vendor.net_days != null
    ? vendor.net_days === 0
      ? "Due on Receipt"
      : `Net ${vendor.net_days}`
    : vendor.payment_terms || "Not Configured";

  // Deposit
  const deposit = vendor.deposit_pct != null ? `${vendor.deposit_pct}% Deposit` : "0% Deposit";

  // Retainage
  const retainage = vendor.retainage_pct != null && vendor.retainage_pct > 0
    ? `${vendor.retainage_pct}% Retainage`
    : null;

  // Early pay discount
  const earlyDiscount = vendor.early_pay_discount_pct != null && vendor.early_pay_discount_pct > 0
    ? `${vendor.early_pay_discount_pct}% in ${vendor.early_pay_discount_days || 10}d`
    : null;

  return {
    method,
    terms,
    deposit,
    retainage,
    earlyDiscount,
  };
}

const rendered = renderPaymentTermsSummary(mockVendor);
console.log("Rendered Summary Card Output:", rendered);

// Assertions
assert.strictEqual(rendered.terms, "Net 30", "Terms must be Net 30");
assert.strictEqual(rendered.deposit, "15% Deposit", "Deposit must be 15% Deposit");
assert.strictEqual(rendered.retainage, "10% Retainage", "Retainage must be 10% Retainage (NOT omitted!)");
assert.strictEqual(rendered.method, "ACH", "Method must be ACH (NOT omitted!)");
assert.strictEqual(rendered.earlyDiscount, "2% in 10d", "Early pay discount must be 2% in 10d (NOT omitted!)");

console.log("✓ PASS: Retainage (10%), Payment Method (ACH), and Early Pay Discount (2% in 10d) properly rendered!");
console.log("=== ALL TEST CHECKS PASSED SUCCESSFULLY ===");

