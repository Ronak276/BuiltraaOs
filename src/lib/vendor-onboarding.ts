import { supabase } from "@/integrations/supabase/client";
import { getEffectiveRequirements } from "@/lib/vendor-requirements";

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
  confidence?: number | null;
  policy_number?: string | null;
  insurer_name?: string | null;
  license_number?: string | null;
  effective_date?: string | null;
  evidence?: string[];
  rejection_reason?: string | null;
  version?: number;
  is_archived?: boolean;
  archived_at?: string | null;
}

export interface VendorOnboardingRecord {
  token: string;
  vendor_id: string;
  vendor_name: string;
  name?: string | null;
  trade_category: string;
  category?: string | null;
  contact_name?: string | null;
  email: string;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
  license_number?: string | null;
  payment_terms?: string | null;
  updated_at?: string | null;
  onboarding_status: VendorOnboardingStatus;
  compliance_status: VendorComplianceStatus;
  invited_at: string;
  invited_by?: string | null;
  invited_by_name?: string | null;
  reminder_sent_at?: string | null;
  reminder_sent_by?: string | null;
  reminder_sent_by_name?: string | null;
  completed_at?: string | null;
  company_id?: string | null;
  company_name?: string | null;
  company_email?: string | null;
  company_phone?: string | null;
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
  // S8: Payment Terms & Deposit Policy
  deposit_pct?: number | null;
  net_days?: number | null;
  deposit_policy_note?: string | null;
  // Persisted upload attempts and reviews (even when rejected)
  audit_events?: Array<{
    id: string;
    action: string;
    description: string;
    status: 'success' | 'rejected' | 'info';
    created_at: string;
    actor?: string;
    metadata?: Record<string, any>;
  }>;
  upload_reviews?: Partial<
    Record<
      "w9" | "coi" | "license",
      {
        accepted: boolean;
        confidence?: number | null;
        policyNumber?: string | null;
        insurerName?: string | null;
        licenseNumber?: string | null;
        evidence?: string[];
        rejectionReason?: string | null;
        rejectionCodes?: string[];
        fileName?: string;
        attemptedAt?: string;
      }
    >
  >;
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

export interface ExpiryStatus {
  isExpired: boolean;
  isExpiringSoon: boolean; // Flag before lapse (<= 30 days remaining)
  daysRemaining: number | null;
  formatted: string;
}

/**
 * Checks an expiration date and determines if it is already expired,
 * expiring soon (within 30 days - warning flag), or valid.
 */
export function getExpiryStatus(dateStr?: string | null): ExpiryStatus {
  if (!dateStr)
    return { isExpired: false, isExpiringSoon: false, daysRemaining: null, formatted: "No date" };
  const date = new Date(dateStr);
  if (isNaN(date.getTime()))
    return {
      isExpired: false,
      isExpiringSoon: false,
      daysRemaining: null,
      formatted: "Invalid date",
    };

  const now = new Date();
  const d1 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const d2 = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffMs = d2.getTime() - d1.getTime();
  const daysRemaining = Math.round(diffMs / (1000 * 60 * 60 * 24));

  if (daysRemaining < 0) {
    return {
      isExpired: true,
      isExpiringSoon: false,
      daysRemaining,
      formatted: `Expired ${Math.abs(daysRemaining)}d ago`,
    };
  }
  if (daysRemaining <= 30) {
    return {
      isExpired: false,
      isExpiringSoon: true,
      daysRemaining,
      formatted: `Expires in ${daysRemaining}d`,
    };
  }
  return {
    isExpired: false,
    isExpiringSoon: false,
    daysRemaining,
    formatted: `Valid (${daysRemaining}d left)`,
  };
}

export interface VendorComplianceRecord {
  w9_url?: string | null;
  coi_url?: string | null;
  coi_expiration_date?: string | null;
  license_url?: string | null;
  license_number?: string | null;
  license_expiration_date?: string | null;
  documents?: VendorDocumentItem[] | null;
  [key: string]: any;
}

/**
 * DB16 & S8 Mandatory Compliance Check:
 * A vendor counts as "Approved" if and only if:
 * 1. Valid W-9 is supplied.
 * 2. Certificate of Insurance (COI) is supplied with a future expiration date.
 * 3. Contractor License is supplied (or valid license number).
 * Expiring insurance or licenses flag before they lapse.
 */
export function resolveVendorDocType(doc: { doc_type?: string; name?: string }): "w9" | "coi" | "license" | "other" {
  if (doc.doc_type && ["w9", "coi", "license"].includes(doc.doc_type)) {
    return doc.doc_type as any;
  }
  const name = (doc.name || "").toLowerCase();
  if (/(?:^|[_-\s.])w[-_]?9(?:[_-\s.]|$)|taxpayer|form[-_]?w[-_]?9/i.test(name)) return "w9";
  if (/coi|certificate.*insurance|liability.*ins|acord/i.test(name)) return "coi";
  if (/license|contractor.*lic/i.test(name)) return "license";
  return (doc.doc_type as any) || "other";
}

export function evaluateVendorCompliance(rec: VendorComplianceRecord): {
  isApproved: boolean;
  complianceStatus: VendorComplianceStatus;
  missing: string[];
  expired: string[];
  expiringSoon: string[];
} {
  const missing: string[] = [];
  const expired: string[] = [];
  const expiringSoon: string[] = [];

  const docs: VendorDocumentItem[] = Array.isArray(rec.documents) ? rec.documents : [];
  const activeDocs = docs.filter((doc) => !doc.is_archived);

  // VM-07: Get effective required documents based on vendor's trade & assigned project
  const tradeCategory = rec.category || rec.trade_category;
  const projectId = rec.project_id || rec.assigned_project_id;
  const { requiredDocCodes } = getEffectiveRequirements(tradeCategory, projectId);

  // 1. W-9
  const isW9Doc = (d: VendorDocumentItem) => (d.doc_type === "w9" && Boolean(d.file_url)) || (Boolean(d.file_url) && /(?:^|[_\-\s])w[-_]?9(?:[_\-\s\.]|$)|taxpayer/i.test(d.name || ""));
  const hasW9 = !!(rec.w9_url || activeDocs.some(isW9Doc));
  if (requiredDocCodes.includes("w9") && !hasW9) {
    missing.push("W-9 Form");
  }

  // 2. Certificate of Insurance (COI) + Future expiration date
  const coiDoc = activeDocs.find((d: VendorDocumentItem) => resolveVendorDocType(d) === "coi");
  const hasCoi = !!(rec.coi_url || coiDoc?.file_url);
  const coiExp = rec.coi_expiration_date || coiDoc?.expiration_date;

  if (requiredDocCodes.includes("coi")) {
    if (!hasCoi) {
      missing.push("Certificate of Insurance (COI)");
    } else if (!coiExp) {
      missing.push("COI Expiration Date");
    } else {
      const status = getExpiryStatus(coiExp);
      if (status.isExpired) {
        expired.push(`COI Expired on ${coiExp}`);
      } else if (status.isExpiringSoon) {
        expiringSoon.push(`COI expires in ${status.daysRemaining}d (${coiExp})`);
      }
    }
  }

  // 3. Contractor License
  const licDoc = activeDocs.find((d: VendorDocumentItem) => resolveVendorDocType(d) === "license");
  const hasLicenseDoc = !!(rec.license_url || licDoc?.file_url);
  const licExp = rec.license_expiration_date || licDoc?.expiration_date;

  if (requiredDocCodes.includes("license")) {
    if (!hasLicenseDoc && !rec.license_number) {
      missing.push("Contractor Trade License");
    }
  }

  // Check license expiration if supplied
  if (hasLicenseDoc && licExp) {
    const status = getExpiryStatus(licExp);
    if (status.isExpired) {
      expired.push(`License Expired on ${licExp}`);
    } else if (status.isExpiringSoon) {
      expiringSoon.push(`License expires in ${status.daysRemaining}d (${licExp})`);
    }
  }

  // 4. Other custom trade/project documents (workers comp, umbrella, safety)
  if (requiredDocCodes.includes("workers_comp")) {
    const hasWorkersComp = activeDocs.some((d) =>
      /(?:workers[-_]?comp|workman|statutory)/i.test(d.name || d.doc_type || "")
    );
    if (!hasWorkersComp) missing.push("Workers' Comp Insurance");
  }

  if (requiredDocCodes.includes("umbrella_coi")) {
    const hasUmbrella = activeDocs.some((d) =>
      /(?:umbrella|excess)/i.test(d.name || d.doc_type || "")
    );
    if (!hasUmbrella) missing.push("Umbrella / Excess Liability");
  }

  if (requiredDocCodes.includes("safety_cert")) {
    const hasSafety = activeDocs.some((d) =>
      /(?:safety|osha)/i.test(d.name || d.doc_type || "")
    );
    if (!hasSafety) missing.push("Safety Compliance Plan");
  }

  if (requiredDocCodes.includes("lien_waiver")) {
    const hasLienWaiver = activeDocs.some((d) =>
      /(?:lien[-_]?waiver|waiver)/i.test(d.name || d.doc_type || "")
    );
    if (!hasLienWaiver) missing.push("Master Lien Waiver Agreement");
  }

  if (expired.length > 0) {
    return {
      isApproved: false,
      complianceStatus: "action_required",
      missing,
      expired,
      expiringSoon,
    };
  }

  if (missing.length === 0) {
    return {
      isApproved: true,
      complianceStatus: "approved",
      missing,
      expired,
      expiringSoon,
    };
  }

  const hasAnyDoc = hasW9 || hasCoi || hasLicenseDoc;
  return {
    isApproved: false,
    complianceStatus: hasAnyDoc ? "docs_submitted" : "pending_docs",
    missing,
    expired,
    expiringSoon,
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
          const parsed = JSON.parse((row as any).value) as VendorOnboardingRecord;
          if (parsed && parsed.vendor_id) {
            map[parsed.vendor_id] = parsed;
          }
        } catch {
          // Ignore unparseable JSON row
        }
      }
    }
  } catch (err) {
    console.warn("[listAllVendorCompliance] Client read notice:", err);
  }
  return map;
}

export interface VendorExpiryFlagInfo {
  severity: "expired" | "expiring_soon" | "valid" | "none";
  isExpired: boolean;
  isExpiringSoon: boolean;
  daysRemaining: number | null;
  items: Array<{
    type: "coi" | "license";
    label: string;
    isExpired: boolean;
    isExpiringSoon: boolean;
    daysRemaining: number | null;
    date: string;
  }>;
}

/**
 * Returns a quick severity and list of flagged documents (COI, License)
 */
export function getVendorExpiryFlags(vendor: {
  coi_expiration_date?: string | null;
  license_expiration_date?: string | null;
  documents?: Array<{ doc_type?: string; expiration_date?: string | null }>;
}): VendorExpiryFlagInfo {
  const items: VendorExpiryFlagInfo["items"] = [];

  const coiDoc = vendor.documents?.find((d) => d.doc_type === "coi");
  const effectiveCoiDate = vendor.coi_expiration_date || coiDoc?.expiration_date;
  const coiStatus = getExpiryStatus(effectiveCoiDate);
  if (effectiveCoiDate && (coiStatus.isExpired || coiStatus.isExpiringSoon)) {
    items.push({
      type: "coi",
      label: coiStatus.isExpired
        ? `COI Expired (${Math.abs(coiStatus.daysRemaining ?? 0)}d ago)`
        : `COI expires in ${coiStatus.daysRemaining}d`,
      isExpired: coiStatus.isExpired,
      isExpiringSoon: coiStatus.isExpiringSoon,
      daysRemaining: coiStatus.daysRemaining,
      date: effectiveCoiDate,
    });
  }

  const licDoc = vendor.documents?.find((d) => d.doc_type === "license");
  const effectiveLicDate = vendor.license_expiration_date || licDoc?.expiration_date;
  const licStatus = getExpiryStatus(effectiveLicDate);
  if (effectiveLicDate && (licStatus.isExpired || licStatus.isExpiringSoon)) {
    items.push({
      type: "license",
      label: licStatus.isExpired
        ? `License Expired (${Math.abs(licStatus.daysRemaining ?? 0)}d ago)`
        : `License expires in ${licStatus.daysRemaining}d`,
      isExpired: licStatus.isExpired,
      isExpiringSoon: licStatus.isExpiringSoon,
      daysRemaining: licStatus.daysRemaining,
      date: effectiveLicDate,
    });
  }

  const hasExpired = items.some((i) => i.isExpired);
  const hasExpiringSoon = items.some((i) => i.isExpiringSoon);

  const minDays = items.reduce<number | null>((acc, cur) => {
    if (cur.daysRemaining == null) return acc;
    if (acc == null) return cur.daysRemaining;
    return Math.min(acc, cur.daysRemaining);
  }, null);

  if (hasExpired) {
    return {
      severity: "expired",
      isExpired: true,
      isExpiringSoon: false,
      daysRemaining: minDays,
      items,
    };
  }

  if (hasExpiringSoon) {
    return {
      severity: "expiring_soon",
      isExpired: false,
      isExpiringSoon: true,
      daysRemaining: minDays,
      items,
    };
  }

  const hasAnyDate = !!vendor.coi_expiration_date || !!vendor.license_expiration_date;
  return {
    severity: hasAnyDate ? "valid" : "none",
    isExpired: false,
    isExpiringSoon: false,
    daysRemaining: null,
    items,
  };
}

export interface VendorEnforcementInfo {
  isPaymentBlocked: boolean;
  isTaskBlocked: boolean;
  inGracePeriod: boolean;
  graceDaysRemaining: number;
  daysExpired: number;
  enforcementMode: "hard_stop" | "warning_only";
  primaryIssue: string | null;
  badge: {
    label: string;
    variant: "destructive" | "warning" | "success" | "secondary";
    colorClass: string;
  };
}

/**
 * 5.25: Evaluates non-compliance enforcement state based on COI/license expirations,
 * grace period buffer, and block settings.
 */
export function evaluateVendorEnforcement(vendor: {
  coi_expiration_date?: string | null;
  license_expiration_date?: string | null;
  documents?: Array<{ doc_type?: string; expiration_date?: string | null }>;
  block_payments_on_expiry?: boolean | null;
  block_task_assignment?: boolean | null;
  compliance_enforcement_mode?: "hard_stop" | "warning_only" | string | null;
  grace_period_days?: number | null;
  renewal_status?: string | null;
  last_renewal_notice_sent_at?: string | null;
}): VendorEnforcementInfo {
  const flags = getVendorExpiryFlags(vendor);
  const enforcementMode: "hard_stop" | "warning_only" =
    vendor.compliance_enforcement_mode === "warning_only" ? "warning_only" : "hard_stop";
  const graceDays = Math.max(0, vendor.grace_period_days ?? 0);
  const shouldBlockPayments = vendor.block_payments_on_expiry !== false; // Default true
  const shouldBlockTasks = vendor.block_task_assignment === true;

  if (!flags.isExpired) {
    if (flags.isExpiringSoon) {
      return {
        isPaymentBlocked: false,
        isTaskBlocked: false,
        inGracePeriod: false,
        graceDaysRemaining: 0,
        daysExpired: 0,
        enforcementMode,
        primaryIssue: flags.items[0]?.label || "Expiring soon",
        badge: {
          label: `⚠️ ${flags.daysRemaining}d left`,
          variant: "warning",
          colorClass: "bg-amber-500 text-white font-semibold",
        },
      };
    }
    return {
      isPaymentBlocked: false,
      isTaskBlocked: false,
      inGracePeriod: false,
      graceDaysRemaining: 0,
      daysExpired: 0,
      enforcementMode,
      primaryIssue: null,
      badge: {
        label: "Approved & Compliant",
        variant: "success",
        colorClass: "bg-emerald-600 text-white font-medium",
      },
    };
  }

  // Document is expired
  const minDaysRemaining = flags.daysRemaining ?? -1;
  const daysExpired = Math.abs(minDaysRemaining);
  const primaryItem = flags.items.find((i) => i.isExpired) || flags.items[0];
  const primaryType = primaryItem?.type === "coi" ? "COI" : "License";

  // Check Grace Period
  if (graceDays > 0 && daysExpired <= graceDays) {
    const graceDaysRemaining = graceDays - daysExpired;
    return {
      isPaymentBlocked: false,
      isTaskBlocked: false,
      inGracePeriod: true,
      graceDaysRemaining,
      daysExpired,
      enforcementMode,
      primaryIssue: `${primaryType} expired (${daysExpired}d ago), currently in ${graceDays}d grace period`,
      badge: {
        label: `⏳ Grace: ${graceDaysRemaining}d left`,
        variant: "warning",
        colorClass: "bg-amber-600 text-white font-semibold shadow-xs",
      },
    };
  }

  // Grace period exceeded or 0: Active Enforcement Lock
  const isPaymentBlocked = shouldBlockPayments;
  const isTaskBlocked = shouldBlockTasks;

  const badgeLabel = isPaymentBlocked
    ? `🛑 Payment Hold (${primaryType})`
    : isTaskBlocked
      ? `🚫 Schedule Lock (${primaryType})`
      : `Expired ${daysExpired}d ago`;

  return {
    isPaymentBlocked,
    isTaskBlocked,
    inGracePeriod: false,
    graceDaysRemaining: 0,
    daysExpired,
    enforcementMode,
    primaryIssue: `${primaryType} expired on ${primaryItem?.date || "record"} (${daysExpired}d past)`,
    badge: {
      label: badgeLabel,
      variant: "destructive",
      colorClass: enforcementMode === "hard_stop" ? "bg-destructive text-white font-bold" : "bg-orange-600 text-white font-medium",
    },
  };
}
