import assert from "node:assert";
import { getItemCost, computeBudgetTotals } from "../src/lib/change-orders.functions.ts";

console.log("=== RUNNING B6 CHANGE ORDER BUDGET TOTALS VERIFICATION TEST ===");

// 1. Test mock line items (mimicking R9 line items from database which only have quantity and unit_cost)
const mockR9LineItems = [
  { id: "1", category_name: "Preliminary Soft Cost", quantity: 1, unit_cost: 4500, markup_pct: 0 },
  { id: "2", category_name: "Land & Site Improvement", quantity: 1000, unit_cost: 4.5, markup_pct: 0 },
  { id: "3", category_name: "Plumbing", quantity: 2000, unit_cost: 4.4, markup_pct: 0 },
];

// Test getItemCost fallback
const cost1 = getItemCost(mockR9LineItems[0]);
assert.strictEqual(cost1, 4500, "getItemCost must calculate qty * unit_cost = 4500 when cost_total/total are missing");
console.log("✓ getItemCost correctly calculated line cost without cost_total/total:", cost1);

// Test with cost_total provided
assert.strictEqual(getItemCost({ cost_total: 1200 }), 1200, "getItemCost respects existing cost_total");

// 2. Test change orders
const mockChangeOrders = [
  {
    id: "co-1",
    estimate_id: "r9",
    line_item_id: null,
    co_number: 1,
    description: "TEST ZEUS CO #1",
    cost_impact: 100,
    status: "approved",
  },
  {
    id: "co-2",
    estimate_id: "r9",
    line_item_id: null,
    co_number: 2,
    description: "Pending CO",
    cost_impact: 50,
    status: "pending",
  },
];

// Subtotal = 4500 + 4500 + 8800 = 17800
// Taxes and margins: tax 0%, margin 15%
// Total = 17800 * 1.15 = 20470
const totals = computeBudgetTotals(mockR9LineItems, mockChangeOrders, { taxPct: 0, marginPct: 15 });

console.log("Computed totals:", totals);
assert.strictEqual(totals.subtotal, 17800, "Subtotal must equal 17800");
assert.strictEqual(totals.originalTotal, 20470, "Original total with 15% margin must equal 20470 (NOT 0!)");
assert.strictEqual(totals.approvedChangeTotal, 100, "Approved changes must equal 100");
assert.strictEqual(totals.currentTotal, 20570, "Current total must equal original (20470) + change (100) = 20570");
assert.strictEqual(totals.approvedCOCount, 1, "Approved CO count should be 1");
assert.strictEqual(totals.pendingCOCount, 1, "Pending CO count should be 1");

console.log("\nALL ISSUE B6 CHECKS PASSED SUCCESSFULLY!");

