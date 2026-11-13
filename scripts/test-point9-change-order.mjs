import assert from "node:assert";

console.log("=== RUNNING POINT 9: DUMPSTER CHANGE ORDER ROUTING & ACTUAL COST TEST ===");

// 1. Mock line items including Dumpster line item with baseline $4,500
const lineItems = [
  {
    id: "item-dumpster-101",
    description: "Dumpster Rental (30-yard)",
    category_name: "Site Requirements",
    quantity: 1,
    unit_cost: 4500,
    cost_total: 4500,
    actual_cost: 4500,
  },
  {
    id: "item-permits-102",
    description: "Building Permits",
    category_name: "Soft Costs",
    quantity: 1,
    unit_cost: 2000,
    cost_total: 2000,
    actual_cost: 2000,
  },
];

// 2. Change order for Dumpster of $1,000 (both via direct id and description matching)
const approvedCOs = [
  {
    id: "co-dumpster-01",
    estimate_id: "est-1",
    line_item_id: null, // Even when created with null line_item_id
    line_item_description: null,
    co_number: 1,
    description: "Dumpster extra haul & overweight fee",
    cost_impact: 1000,
    status: "approved",
  },
];

// 3. Category Mapping Logic from src/components/budget-summary-locked.tsx
const categoryMap = {};
for (const item of lineItems) {
  const cat = item.category_name || "Other";
  if (!categoryMap[cat]) categoryMap[cat] = { original: 0, impact: 0 };
  categoryMap[cat].original += item.cost_total;
}

for (const co of approvedCOs) {
  let matchedItem;
  if (co.line_item_id) {
    matchedItem = lineItems.find((i) => i.id === co.line_item_id);
  }
  if (!matchedItem && (co.line_item_description || co.description)) {
    const q = (co.line_item_description || co.description || "").toLowerCase();
    matchedItem = lineItems.find((i) => {
      const desc = (i.description || "").toLowerCase();
      return desc && (q.includes(desc) || q.split(/\s+/).some((w) => w.length > 3 && desc.includes(w)));
    });
  }

  if (matchedItem) {
    const cat = matchedItem.category_name || "Other";
    if (!categoryMap[cat]) categoryMap[cat] = { original: 0, impact: 0 };
    categoryMap[cat].impact += co.cost_impact;
  } else {
    if (!categoryMap["Other"]) categoryMap["Other"] = { original: 0, impact: 0 };
    categoryMap["Other"].impact += co.cost_impact;
  }
}

console.log("Budget Summary Category Breakdown Output:");
console.log(JSON.stringify(categoryMap, null, 2));

// Assertions
assert.strictEqual(
  categoryMap["Site Requirements"]?.impact,
  1000,
  "Dumpster change order impact of $1,000 must be in 'Site Requirements', NOT 'Other'!"
);
assert.strictEqual(
  categoryMap["Other"],
  undefined,
  "'Other' category must not be created or populated when Dumpster line item exists!"
);
console.log("✓ PASS: $1,000 change order correctly mapped to 'Site Requirements' instead of 'Other'");

// 4. Test Server-side actual_cost update simulation from approveChangeOrder
const targetCO = approvedCOs[0];
let matchedItem;
if (targetCO.line_item_id) {
  matchedItem = lineItems.find((i) => i.id === targetCO.line_item_id);
}
if (!matchedItem && (targetCO.line_item_description || targetCO.description)) {
  const queryText = (targetCO.line_item_description || targetCO.description || "").toLowerCase();
  matchedItem = lineItems.find((i) => {
    const itemDesc = (i.description || "").toLowerCase();
    if (itemDesc && queryText.includes(itemDesc)) return true;
    if (itemDesc && queryText.split(/\s+/).some((w) => w.length > 3 && itemDesc.includes(w))) return true;
    return false;
  });
}

assert.ok(matchedItem, "A matching estimate item must be found for Dumpster");

const baseline = Number(matchedItem.actual_cost) > 0
  ? Number(matchedItem.actual_cost)
  : (Number(matchedItem.quantity || 1) * Number(matchedItem.unit_cost || 0)) || Number(matchedItem.cost_total || 0);

const newActual = Math.max(0, baseline + Number(targetCO.cost_impact || 0));

console.log(`Original Baseline actual_cost: $${matchedItem.actual_cost}`);
console.log(`Approved CO Impact: +$${targetCO.cost_impact}`);
console.log(`New Computed actual_cost: $${newActual}`);

assert.strictEqual(
  newActual,
  5500,
  "Dumpster actual cost must update from $4,500 baseline to $5,500 ($4,500 + $1,000)!"
);
console.log("✓ PASS: Dumpster baseline updated to $5,500 successfully!");
console.log("=== ALL TEST CHECKS PASSED SUCCESSFULLY ===");

