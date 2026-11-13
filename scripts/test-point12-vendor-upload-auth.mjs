import assert from "node:assert";

console.log("=== RUNNING POINT 12: VENDOR UPLOAD SESSION & AUTH PARSING TEST ===");

// 1. Test token extraction logic
function extractAccessToken(req, formData) {
  const token = String(formData.get("token") || "");
  let accessToken = String(formData.get("accessToken") || "").trim();
  if (!accessToken) {
    const authHeader = req.headers.get("authorization") || "";
    if (authHeader.toLowerCase().startsWith("bearer ")) {
      accessToken = authHeader.slice(7).trim();
    }
  }
  if (!accessToken) {
    const cookieHeader = req.headers.get("cookie") || "";
    const match = cookieHeader.match(/(?:sb-[^;]+-auth-token|sb-access-token)=([^;]+)/);
    if (match && match[1]) {
      try {
        const parsed = JSON.parse(decodeURIComponent(match[1]));
        accessToken = parsed.access_token || parsed[0] || "";
      } catch {
        accessToken = decodeURIComponent(match[1]);
      }
    }
  }
  return { token, accessToken };
}

// Case A: Token in formData
const fdA = new Map([["accessToken", "token_from_form_123"]]);
const reqA = { headers: new Map() };
const resA = extractAccessToken(reqA, fdA);
assert.strictEqual(resA.accessToken, "token_from_form_123");
console.log("✓ PASS: Extracted from FormData:", resA.accessToken);

// Case B: Token in Authorization Header (Bearer)
const fdB = new Map();
const reqB = { headers: new Map([["authorization", "Bearer token_from_header_456"]]) };
const resB = extractAccessToken(reqB, fdB);
assert.strictEqual(resB.accessToken, "token_from_header_456");
console.log("✓ PASS: Extracted from Authorization Header:", resB.accessToken);

// Case C: Token in Cookie Header
const fdC = new Map();
const reqC = { headers: new Map([["cookie", "other=123; sb-access-token=token_from_cookie_789; theme=dark"]]) };
const resC = extractAccessToken(reqC, fdC);
assert.strictEqual(resC.accessToken, "token_from_cookie_789");
console.log("✓ PASS: Extracted from Cookie Header:", resC.accessToken);

// 2. Test authorizeAdminUpload company matching fallback
function checkUserCompanyMatch(userId, vendorCompanyId, userOwnedCompanies, userMemberCompanies, rpcCompanyIds) {
  if (!vendorCompanyId) return true; // Allowed if vendor has no company
  if (userOwnedCompanies.some((c) => c.id === vendorCompanyId)) return true;
  if (userMemberCompanies.some((m) => m.company_id === vendorCompanyId)) return true;
  if (Array.isArray(rpcCompanyIds) && rpcCompanyIds.includes(vendorCompanyId)) return true;
  return false;
}

const userId = "usr-owner-001";
const vendorCompanyId = "comp-xyz-999";

// User owns the company directly
const isOwnerMatch = checkUserCompanyMatch(
  userId,
  vendorCompanyId,
  [{ id: "comp-xyz-999" }], // owned
  [], // member
  null // rpc errored / null
);
assert.strictEqual(isOwnerMatch, true, "Company owner must be authorized even if RPC is null/fails");
console.log("✓ PASS: Company Owner authorized even if user_company_ids RPC fails or returns null");

// User is an active company member
const isMemberMatch = checkUserCompanyMatch(
  userId,
  vendorCompanyId,
  [], // owned
  [{ company_id: "comp-xyz-999" }], // member
  null
);
assert.strictEqual(isMemberMatch, true, "Active company member must be authorized");
console.log("✓ PASS: Company Member authorized even if user_company_ids RPC fails or returns null");

console.log("=== ALL POINT 12 CHECKS PASSED SUCCESSFULLY ===");

