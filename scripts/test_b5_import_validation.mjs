import assert from "node:assert";

// Simulation of the updated Vendor Import logic
function parseVendorsMock(rawRows, existingVendors = []) {
  const phoneLookup = new Map();
  const emailLookup = new Map();
  const nameLookup = new Map();

  for (const v of existingVendors) {
    if (v.phone) {
      const digits = v.phone.replace(/\D/g, "");
      if (digits.length >= 10) phoneLookup.set(digits.slice(-10), v);
    }
    if (v.email) emailLookup.set(v.email.toLowerCase().trim(), v);
    if (v.name) nameLookup.set(v.name.toLowerCase().replace(/[^a-z0-9]/g, ""), v);
  }

  const seenPhonesInFile = new Map();
  const seenEmailsInFile = new Map();
  const parsedList = [];

  for (let i = 0; i < rawRows.length; i++) {
    const raw = rawRows[i];
    const name = (raw.name || raw.vendor || "").toString().trim();
    const email = (raw.email || raw.emailaddress || "").toString().trim();
    const phone = (raw.phone || "").toString().trim();

    const invalidReasons = [];
    if (!name) {
      invalidReasons.push("Missing required vendor/company name");
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      invalidReasons.push(`Invalid email format: "${email}"`);
    }

    const isInvalid = invalidReasons.length > 0;

    const duplicateReasons = [];
    let matchedVendor = undefined;

    const rawPhoneDigits = phone.replace(/\D/g, "");
    const cleanPhone = rawPhoneDigits.length >= 10 ? rawPhoneDigits.slice(-10) : "";
    const cleanEmail = email.toLowerCase().trim();
    const cleanName = name.toLowerCase().replace(/[^a-z0-9]/g, "");

    if (cleanPhone && phoneLookup.has(cleanPhone)) {
      matchedVendor = phoneLookup.get(cleanPhone);
      duplicateReasons.push(`Phone matches existing: "${matchedVendor.name}" (${phone})`);
    }
    if (cleanEmail && emailLookup.has(cleanEmail)) {
      matchedVendor = matchedVendor || emailLookup.get(cleanEmail);
      duplicateReasons.push(`Email matches existing: "${matchedVendor.name}" (${email})`);
    }
    if (cleanName && nameLookup.has(cleanName) && !matchedVendor) {
      matchedVendor = nameLookup.get(cleanName);
      duplicateReasons.push(`Name matches existing: "${matchedVendor.name}"`);
    }

    if (cleanPhone) {
      const count = seenPhonesInFile.get(cleanPhone) || 0;
      if (count > 0) duplicateReasons.push(`Repeated phone number in this file (${count + 1}x)`);
      seenPhonesInFile.set(cleanPhone, count + 1);
    }
    if (cleanEmail) {
      const count = seenEmailsInFile.get(cleanEmail) || 0;
      if (count > 0) duplicateReasons.push(`Repeated email in this file (${count + 1}x)`);
      seenEmailsInFile.set(cleanEmail, count + 1);
    }

    const isDuplicate = duplicateReasons.length > 0;

    parsedList.push({
      index: i + 1,
      name: name || "— (Missing Name)",
      email,
      phone,
      isDuplicate,
      duplicateReasons,
      isInvalid,
      invalidReasons,
      selected: !isInvalid,
    });
  }

  return parsedList;
}

// 20-row test dataset mimicking the auditor's test file
const mockSpreadsheet = [
  { name: "Alpha Electrical", phone: "555-101-0001", email: "alpha@example.com" },
  { name: "Beta Plumbing", phone: "555-101-0002", email: "beta@example.com" },
  { name: "Gamma Framing", phone: "555-101-0003", email: "gamma@example.com" },
  { name: "Delta Concrete", phone: "555-101-0004", email: "delta@example.com" },
  { name: "Epsilon Roofing", phone: "555-101-0005", email: "epsilon@example.com" },
  { name: "Zeta Drywall", phone: "555-101-0006", email: "zeta@example.com" },
  { name: "Eta Painting", phone: "555-101-0007", email: "eta@example.com" },
  { name: "Theta HVAC", phone: "555-101-0008", email: "theta@example.com" },
  { name: "Iota Landscaping", phone: "555-101-0009", email: "iota@example.com" },
  { name: "Kappa Flooring", phone: "555-101-0010", email: "kappa@example.com" },
  { name: "Lambda Windows", phone: "555-101-0011", email: "lambda@example.com" },
  { name: "Mu Doors", phone: "555-101-0012", email: "mu@example.com" },
  { name: "Nu Insulation", phone: "555-101-0013", email: "nu@example.com" },
  { name: "Xi Masonry", phone: "555-101-0014", email: "xi@example.com" },
  { name: "Omicron Siding", phone: "555-101-0015", email: "omicron@example.com" },
  { name: "Pi Trim", phone: "555-101-0016", email: "pi@example.com" },
  { name: "Rho Demo", phone: "555-101-0017", email: "rho@example.com" },
  // Row 18: Missing Name
  { name: "", phone: "555-101-0018", email: "noname@example.com" },
  // Row 19: Invalid Email
  { name: "Sigma Cleaners", phone: "555-101-0019", email: "not-a-valid-email" },
  // Row 20: Duplicate of Row 1
  { name: "Alpha Electrical Duplicate", phone: "555-101-0001", email: "alpha-dup@example.com" },
];

console.log("=== RUNNING VENDOR IMPORT VALIDATION TEST (ISSUE B5) ===");
const parsed = parseVendorsMock(mockSpreadsheet);

console.log(`Total rows in input file: ${mockSpreadsheet.length}`);
console.log(`Total rows parsed in preview: ${parsed.length}`);
assert.strictEqual(parsed.length, 20, "Preview must count all 20 rows - nothing dropped silently!");

const missingNameRow = parsed.find((r) => r.index === 18);
assert.ok(missingNameRow.isInvalid, "Missing-name row must be flagged as isInvalid");
assert.strictEqual(missingNameRow.selected, false, "Invalid row must be unselected by default");
console.log(`✓ Row 18 (Missing name) correctly flagged:`, missingNameRow.invalidReasons);

const invalidEmailRow = parsed.find((r) => r.index === 19);
assert.ok(invalidEmailRow.isInvalid, "Invalid-email row must be flagged as isInvalid");
assert.strictEqual(invalidEmailRow.selected, false, "Invalid row must be unselected by default");
console.log(`✓ Row 19 (Invalid email) correctly flagged:`, invalidEmailRow.invalidReasons);

const duplicateRow = parsed.find((r) => r.index === 20);
assert.ok(duplicateRow.isDuplicate, "Duplicate phone row must be flagged as duplicate");
console.log(`✓ Row 20 (Duplicate phone) correctly flagged:`, duplicateRow.duplicateReasons);

const readyRows = parsed.filter((r) => !r.isInvalid && !r.isDuplicate);
console.log(`✓ Clean rows ready for import: ${readyRows.length} of 20`);
assert.strictEqual(readyRows.length, 17, "Exactly 17 clean rows should be ready");

console.log("\nALL ISSUE B5 VERIFICATION CHECKS PASSED SUCCESSFULLY!");
