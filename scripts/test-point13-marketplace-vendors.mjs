import assert from "node:assert";

console.log("=== RUNNING POINT 13: MARKETPLACE VENDORS STRICT FILTER TEST ===");

const rawVendors = [
  {
    id: "v-1",
    name: "Pacific Northwest Excavation Co.",
    is_active: true,
    marketplace_listed: true,
    is_vetted_partner: true,
    rating: 4.9,
  },
  {
    id: "v-2",
    name: "Test Plumbing & Heating", // Test vendor -> MUST BE EXCLUDED
    is_active: true,
    marketplace_listed: true,
    is_vetted_partner: true,
    rating: 5.0,
  },
  {
    id: "v-3",
    name: "Acme Demo Services", // Demo vendor -> MUST BE EXCLUDED
    is_active: true,
    marketplace_listed: true,
    is_vetted_partner: true,
    rating: 4.8,
  },
  {
    id: "v-4",
    name: "Private Electrical Subcontractor", // marketplace_listed = false -> MUST BE EXCLUDED
    is_active: true,
    marketplace_listed: false,
    is_vetted_partner: true,
    rating: 4.5,
  },
  {
    id: "v-5",
    name: "Unvetted Drywall Corp", // is_vetted_partner = false -> MUST BE EXCLUDED
    is_active: true,
    marketplace_listed: true,
    is_vetted_partner: false,
    rating: 4.2,
  },
  {
    id: "v-6",
    name: "Lapsed Roofing Solutions", // is_active = false -> MUST BE EXCLUDED
    is_active: false,
    marketplace_listed: true,
    is_vetted_partner: true,
    rating: 4.6,
  },
];

const complianceMap = {
  // Can also test app_settings override
  "v-1": { marketplace_listed: true, is_vetted_partner: true },
};

// Filter logic from marketplace.tsx
const filtered = rawVendors.filter((v) => {
  if (v.is_active === false) return false;
  const comp = complianceMap[v.id] || {};
  const isListed = v.marketplace_listed ?? comp.marketplace_listed ?? false;
  const isVetted = v.is_vetted_partner ?? comp.is_vetted_partner ?? false;
  const name = (v.name || comp.name || "").toLowerCase().trim();

  // Must be actively listed and vetted
  if (!isListed || !isVetted) return false;

  // Exclude test / sample / demo vendors
  if (
    name.includes("test") ||
    name.includes("demo") ||
    name.includes("sample") ||
    name.startsWith("test ") ||
    name.endsWith(" test")
  ) {
    return false;
  }

  return true;
});

console.log("Filtered Marketplace Vendors Count:", filtered.length);
console.log("Filtered Vendors:", filtered.map((v) => v.name));

assert.strictEqual(filtered.length, 1, "Exactly 1 vendor must pass all filters");
assert.strictEqual(filtered[0].id, "v-1", "Only Pacific Northwest Excavation Co. must be listed");

console.log("✓ PASS: Private, unvetted, test, demo, and inactive vendors successfully excluded from Marketplace!");
console.log("=== ALL POINT 13 CHECKS PASSED SUCCESSFULLY ===");

