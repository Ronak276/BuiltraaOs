import { supabase } from "@/integrations/supabase/client";

export type VendorComplianceStatus =
  | "pending_docs"
  | "docs_submitted"
  | "approved"
  | "action_required"
  | "expired";

export type VendorOnboardingStatus =
  | "pending"
  | "invited"
  | "docs_submitted"
  | "approved"
  | "action_required";

export interface VendorDocumentItem {
  id: string;
  name: string;
  doc_type: "w9" | "coi" | "license" | "other";
  file_url: string;
  storage_path?: string;
  expiration_date?: string | null;
  uploaded_at: string;
  is_vendor_supplied: boolean;
  status?: "valid" | "expired" | "pending_review";
}

export interface VendorOnboardingRecord {
  token: string;
  vendor_id: string;
  vendor_name: string;
  trade_category: string;
  contact_name?: string;
  email: string;
  phone?: string;
  address?: string;
  city?: string;
  state?: string;
  license_number?: string;
  payment_terms?: string;
  onboarding_status: VendorOnboardingStatus;
  compliance_status: VendorComplianceStatus;
  invited_at: string;
  completed_at?: string;
  company_id?: string;
  company_name?: string;
  company_email?: string;
  company_phone?: string;
  // DB16 Mandatory documents
  w9_url?: string | null;
  w9_name?: string | null;
  w9_is_vendor_supplied?: boolean;
  coi_url?: string | null;
  coi_name?: string | null;
  coi_expiration_date?: string | null;
  coi_is_vendor_supplied?: boolean;
  license_url?: string | null;
  license_name?: string | null;
  license_expiration_date?: string | null;
  license_is_vendor_supplied?: boolean;
  // All documents list
  documents: VendorDocumentItem[];
  // Assigned projects
  assigned_projects?: Array<{
    id: string;
    name: string;
    address?: string;
    trade_scope?: string;
  }>;
}

/**
 * DB16 Mandatory Compliance Check:
 * A vendor counts as "Approved" if and only if:
 * 1. Valid W-9 is supplied.
 * 2. Certificate of Insurance (COI) is supplied with a future expiration date.
 * 3. Contractor License is supplied (or valid license number).
 */
export function evaluateVendorCompliance(rec: Partial<VendorOnboardingRecord>): {
  isApproved: boolean;
  complianceStatus: VendorComplianceStatus;
  missing: string[];
  expired: string[];
} {
  const missing: string[] = [];
  const expired: string[] = [];
  const now = new Date();

  // 1. W-9
  const hasW9 = !!(rec.w9_url || rec.documents?.some((d) => d.doc_type === "w9" && d.file_url));
  if (!hasW9) {
    missing.push("W-9 Form");
  }

  // 2. Certificate of Insurance (COI) + Future expiration date
  const coiDoc = rec.documents?.find((d) => d.doc_type === "coi");
  const hasCoi = !!(rec.coi_url || coiDoc?.file_url);
  const coiExp = rec.coi_expiration_date || coiDoc?.expiration_date;

  if (!hasCoi) {
    missing.push("Certificate of Insurance (COI)");
  } else if (!coiExp) {
    missing.push("COI Expiration Date");
  } else {
    const expDate = new Date(coiExp);
    if (isNaN(expDate.getTime()) || expDate < now) {
      expired.push(`COI Expired on ${coiExp}`);
    }
  }

  // 3. Contractor License
  const hasLicenseDoc = !!(rec.license_url || rec.documents?.some((d) => d.doc_type === "license" && d.file_url));
  const hasLicenseNum = !!rec.license_number?.trim();
  if (!hasLicenseDoc && !hasLicenseNum) {
    missing.push("Contractor License / License Number");
  }

  if (expired.length > 0) {
    return {
      isApproved: false,
      complianceStatus: "action_required",
      missing,
      expired,
    };
  }

  if (missing.length === 0) {
    return {
      isApproved: true,
      complianceStatus: "approved",
      missing,
      expired,
    };
  }

  const hasAnyDoc = hasW9 || hasCoi || hasLicenseDoc;
  return {
    isApproved: false,
    complianceStatus: hasAnyDoc ? "docs_submitted" : "pending_docs",
    missing,
    expired,
  };
}

/**
 * Client-safe helper to list vendor compliance maps
 */
export async function listAllVendorCompliance(): Promise<Record<string, VendorOnboardingRecord>> {
  const map: Record<string, VendorOnboardingRecord> = {};
  try {
    const { data } = await (supabase as any)
      .from("app_settings")
      .select("key, value")
      .like("key", "vendor_compliance:%");

    if (data && Array.isArray(data)) {
      for (const row of data) {
        try {
          const parsed = JSON.parse(row.value) as VendorOnboardingRecord;
          if (parsed && parsed.vendor_id) {
            map[parsed.vendor_id] = parsed;
          }
        } catch {}
      }
    }
  } catch (err) {
    console.warn("[listAllVendorCompliance] Client read notice:", err);
  }
  return map;
}
