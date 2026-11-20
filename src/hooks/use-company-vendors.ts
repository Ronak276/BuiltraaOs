export interface VendorContact {
  id: string;
  name: string;
  title?: string | null;
  email?: string | null;
  phone?: string | null;
  is_primary?: boolean;
}

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  listAllVendorCompliance,
  evaluateVendorCompliance,
  VendorComplianceStatus,
  VendorOnboardingStatus,
  VendorDocumentItem,
  type VendorOnboardingRecord,
} from "@/lib/vendor-onboarding";

export type CompanyVendor = {
  id: string;
  owner_id?: string;
  company_id: string | null;
  name: string;
  category: string | null;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  website: string | null;
  license_number: string | null;
  payment_terms: string | null;
  deposit_pct: number | null;
  net_days: number | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  // VM-02 Multi-contacts
  contacts?: VendorContact[];
  // VM-27 Marketplace listing & vetting
  marketplace_listed?: boolean | null;
  marketplace_source_id?: string | null;
  is_vetted_partner?: boolean | null;
  // VM-01 Legal Profile Fields
  legal_name?: string | null;
  dba?: string | null;
  ein?: string | null;
  service_area?: string | null;
  // S16 & S8 Self-Onboarding, Terms & Compliance Fields
  onboarding_status?: VendorOnboardingStatus;
  compliance_status?: VendorComplianceStatus;
  coi_expiration_date?: string | null;
  license_expiration_date?: string | null;
  deposit_policy_note?: string | null;
  // 5.59 Comprehensive Payment Rules
  retainage_pct?: number | null;
  retainage_release_trigger?: string | null;
  billing_cadence?: "milestone" | "progress_draw" | "lump_sum" | "time_materials" | string | null;
  invoice_cutoff_day?: number | null;
  lien_waiver_required?: boolean | null;
  prior_unconditional_required?: boolean | null;
  require_superintendent_signoff?: boolean | null;
  require_photos?: boolean | null;
  preferred_payment_method?: "ach" | "wire" | "check" | "credit_card" | string | null;
  early_pay_discount_pct?: number | null;
  early_pay_discount_days?: number | null;
  // 5.24 Renewals & Reminder Settings
  auto_reminders_enabled?: boolean | null;
  reminder_cadence_days?: number[] | null;
  reminder_recipient_type?: "vendor_only" | "vendor_and_company" | "company_only" | string | null;
  renewal_status?: "current" | "renewal_requested" | "in_review" | "renewed" | "expired" | string | null;
  last_renewal_notice_sent_at?: string | null;
  next_renewal_reminder_date?: string | null;
  audit_events?: VendorOnboardingRecord["audit_events"];
  renewal_reminder_count?: number | null;
  // 5.25 Non-Compliance Enforcement Settings
  block_payments_on_expiry?: boolean | null;
  block_task_assignment?: boolean | null;
  compliance_enforcement_mode?: "hard_stop" | "warning_only" | string | null;
  grace_period_days?: number | null;
  non_compliance_override_reason?: string | null;
  w9_url?: string | null;
  coi_url?: string | null;
  license_url?: string | null;
  invited_at?: string | null;
  invited_by?: string | null;
  invited_by_name?: string | null;
  reminder_sent_at?: string | null;
  reminder_sent_by?: string | null;
  reminder_sent_by_name?: string | null;
  documents?: VendorDocumentItem[];
};

export const VENDORS_QUERY_KEY = ["company-vendors"] as const;

async function getAuthHeaders(): Promise<Record<string, string>> {
  const { data: { session } } = await supabase.auth.getSession();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (session?.access_token) {
    headers["Authorization"] = `Bearer ${session.access_token}`;
  }
  return headers;
}

/** The company the current user belongs to (first membership / owned company). */
export async function resolveCompanyId(): Promise<string | null> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.id) return null;

  const { data: owned } = await supabase
    .from("companies")
    .select("id")
    .eq("owner_id", user.id)
    .order("created_at", { ascending: false })
    .limit(1);

  if (owned?.length) return owned[0].id;

  const { data: member } = await supabase
    .from("company_members")
    .select("company_id")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1);

  return member?.[0]?.company_id ?? null;
}

export function useCompanyVendors(opts?: { activeOnly?: boolean }) {
  const activeOnly = opts?.activeOnly ?? false;
  return useQuery({
    queryKey: [...VENDORS_QUERY_KEY, { activeOnly }],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      const companyId = await resolveCompanyId();

      // 0. Primary: Fetch via /api/vendor-save with user & company isolation
      try {
        const queryParams = new URLSearchParams();
        if (activeOnly) queryParams.set("activeOnly", "true");
        if (companyId) queryParams.set("companyId", companyId);
        if (user?.id) queryParams.set("userId", user.id);

        const authHeaders = await getAuthHeaders();
        const res = await fetch(`/api/vendor-save?${queryParams.toString()}`, {
          headers: authHeaders,
        });
        if (res.ok) {
          const json = await res.json();
          if (json.vendors && Array.isArray(json.vendors)) {
            return json.vendors as CompanyVendor[];
          }
        }
      } catch (err) {
        console.warn("[useCompanyVendors] Fetch from /api/vendor-save failed, using fallback:", err);
      }

      let vendorList: CompanyVendor[] = [];

      // 1. Try company_vendors
      try {
        let q = supabase.from("company_vendors").select("*").order("name");
        if (activeOnly) q = q.eq("is_active", true);
        const { data, error } = await q;
        if (!error && data && data.length > 0) {
          vendorList = data as CompanyVendor[];
        }
      } catch {}

      // 2. Fallback to vendors table if company_vendors was not found
      if (vendorList.length === 0) {
        try {
          let q = supabase.from("vendors").select("*").order("name");
          if (activeOnly) q = q.eq("is_active", true);
          const { data, error } = await q;
          if (!error && data) {
            vendorList = data.map((v: any) => ({
              id: v.id,
              company_id: null,
              name: v.name,
              category: v.category,
              contact_name: null,
              email: null,
              phone: null,
              address: null,
              city: v.city || null,
              state: v.state || null,
              website: null,
              license_number: null,
              payment_terms: null,
              deposit_pct: null,
              net_days: null,
              notes: v.blurb || null,
              is_active: v.is_active ?? true,
              created_at: v.created_at,
              updated_at: v.updated_at,
            })) as CompanyVendor[];
          }
        } catch {}
      }

      // 3. Hydrate with compliance & onboarding records from S16 store
      try {
        const complianceMap = await listAllVendorCompliance();
        vendorList = vendorList.map((v) => {
          const comp = complianceMap[v.id] as any;
          const merged: CompanyVendor = comp
            ? {
                ...v,
                name: comp.name || comp.vendor_name || v.name,
                marketplace_listed: comp.marketplace_listed ?? v.marketplace_listed,
                marketplace_source_id: comp.marketplace_source_id ?? v.marketplace_source_id,
                category: comp.category || comp.trade_category || v.category,
                email: comp.email || v.email || null,
                phone: comp.phone || v.phone || null,
                contact_name: comp.contact_name || v.contact_name || null,
                license_number: comp.license_number || v.license_number || null,
                city: comp.city || v.city || null,
                state: comp.state || v.state || null,
                address: comp.address || v.address || null,
                coi_expiration_date: comp.coi_expiration_date || v.coi_expiration_date || null,
                license_expiration_date: comp.license_expiration_date || (v as any).license_expiration_date || null,
                deposit_policy_note: comp.deposit_policy_note || (v as any).deposit_policy_note || null,
                payment_terms: comp.payment_terms !== undefined ? comp.payment_terms : v.payment_terms,
                deposit_pct: comp.deposit_pct !== undefined ? comp.deposit_pct : v.deposit_pct,
                net_days: comp.net_days !== undefined ? comp.net_days : v.net_days,
                retainage_pct: comp.retainage_pct !== undefined && comp.retainage_pct !== null ? Number(comp.retainage_pct) : (v as any).retainage_pct ?? null,
                retainage_release_trigger: comp.retainage_release_trigger || (v as any).retainage_release_trigger || null,
                billing_cadence: comp.billing_cadence || (v as any).billing_cadence || null,
                invoice_cutoff_day: comp.invoice_cutoff_day !== undefined && comp.invoice_cutoff_day !== null ? Number(comp.invoice_cutoff_day) : (v as any).invoice_cutoff_day ?? null,
                lien_waiver_required: comp.lien_waiver_required !== undefined ? Boolean(comp.lien_waiver_required) : (v as any).lien_waiver_required ?? null,
                prior_unconditional_required: comp.prior_unconditional_required !== undefined ? Boolean(comp.prior_unconditional_required) : (v as any).prior_unconditional_required ?? null,
                require_superintendent_signoff: comp.require_superintendent_signoff !== undefined ? Boolean(comp.require_superintendent_signoff) : (v as any).require_superintendent_signoff ?? null,
                require_photos: comp.require_photos !== undefined ? Boolean(comp.require_photos) : (v as any).require_photos ?? null,
                preferred_payment_method: comp.preferred_payment_method || (v as any).preferred_payment_method || null,
                early_pay_discount_pct: comp.early_pay_discount_pct !== undefined && comp.early_pay_discount_pct !== null ? Number(comp.early_pay_discount_pct) : (v as any).early_pay_discount_pct ?? null,
                early_pay_discount_days: comp.early_pay_discount_days !== undefined && comp.early_pay_discount_days !== null ? Number(comp.early_pay_discount_days) : (v as any).early_pay_discount_days ?? null,
                // 5.24 Renewals & Reminders Hydration
                auto_reminders_enabled: comp.auto_reminders_enabled !== undefined ? Boolean(comp.auto_reminders_enabled) : (v as any).auto_reminders_enabled ?? true,
                reminder_cadence_days: Array.isArray(comp.reminder_cadence_days) ? comp.reminder_cadence_days : (Array.isArray((v as any).reminder_cadence_days) ? (v as any).reminder_cadence_days : [60, 30, 15, 7, 0]),
                reminder_recipient_type: comp.reminder_recipient_type || (v as any).reminder_recipient_type || "vendor_and_company",
                audit_events: comp.audit_events,
                next_renewal_reminder_date: comp.next_renewal_reminder_date ?? null,
                renewal_status: comp.renewal_status || (v as any).renewal_status || "current",
                last_renewal_notice_sent_at: comp.last_renewal_notice_sent_at || (v as any).last_renewal_notice_sent_at || comp.reminder_sent_at || null,
                renewal_reminder_count: comp.renewal_reminder_count !== undefined && comp.renewal_reminder_count !== null ? Number(comp.renewal_reminder_count) : (v as any).renewal_reminder_count ?? 0,
                // 5.25 Non-Compliance Enforcement Hydration
                block_payments_on_expiry: comp.block_payments_on_expiry !== undefined ? Boolean(comp.block_payments_on_expiry) : (v as any).block_payments_on_expiry ?? true,
                block_task_assignment: comp.block_task_assignment !== undefined ? Boolean(comp.block_task_assignment) : (v as any).block_task_assignment ?? false,
                compliance_enforcement_mode: comp.compliance_enforcement_mode || (v as any).compliance_enforcement_mode || "hard_stop",
                grace_period_days: comp.grace_period_days !== undefined && comp.grace_period_days !== null ? Number(comp.grace_period_days) : (v as any).grace_period_days ?? 0,
                non_compliance_override_reason: comp.non_compliance_override_reason || (v as any).non_compliance_override_reason || null,
                w9_url: comp.w9_url || v.w9_url || (comp.documents || v.documents || []).find((d: any) => (d.doc_type === "w9" || /(?:^|[_\-\s])w[-_]?9(?:[_\-\s\.]|$)|taxpayer/i.test(d.name || "")) && !d.is_archived)?.file_url || null,
                coi_url: comp.coi_url || v.coi_url || null,
                license_url: comp.license_url || v.license_url || null,
                invited_at: comp.invited_at || v.invited_at || null,
                invited_by: comp.invited_by || (v as any).invited_by || null,
                invited_by_name: comp.invited_by_name || (v as any).invited_by_name || null,
                reminder_sent_at: comp.reminder_sent_at || (v as any).reminder_sent_at || null,
                reminder_sent_by: comp.reminder_sent_by || (v as any).reminder_sent_by || null,
                reminder_sent_by_name: comp.reminder_sent_by_name || (v as any).reminder_sent_by_name || null,
                documents: comp.documents || v.documents || [],
              }
            : {
                ...v,
                documents: v.documents || [],
              };

          const liveEval = evaluateVendorCompliance({
            w9_url: merged.w9_url,
            coi_url: merged.coi_url,
            coi_expiration_date: merged.coi_expiration_date,
            license_url: merged.license_url,
            license_number: merged.license_number || undefined,
            license_expiration_date: merged.license_expiration_date,
            documents: merged.documents || [],
          });

          return {
            ...merged,
            compliance_status: liveEval.complianceStatus,
            onboarding_status: liveEval.isApproved
              ? "approved"
              : comp?.onboarding_status === "approved"
                ? "action_required"
                : comp?.onboarding_status || v.onboarding_status || (merged.w9_url || merged.coi_url || merged.license_url ? "docs_submitted" : "pending"),
          };
        });
      } catch (err) {
        console.warn("[useCompanyVendors] Hydration warning:", err);
      }

      return vendorList;
    },
  });
}

export function useVendorActions() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: VENDORS_QUERY_KEY });

  const create = async (patch: Partial<CompanyVendor> & { name: string }) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const companyId = patch.company_id || (await resolveCompanyId());
      const fullPatch = {
        ...patch,
        company_id: companyId,
        owner_id: patch.owner_id || user?.id || null,
      };

      const authHeaders = await getAuthHeaders();
      const res = await fetch("/api/vendor-save", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ action: "create", patch: fullPatch }),
      });
      if (res.ok) {
        const json = await res.json();
        invalidate();
        return json.vendor as CompanyVendor;
      }
    } catch (err) {
      console.error("[useVendorActions create] Error:", err);
    }

    invalidate();
    return { ...patch, id: crypto.randomUUID(), is_active: true } as CompanyVendor;
  };

  const update = async (id: string, patch: Partial<CompanyVendor>) => {
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch("/api/vendor-save", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ action: "update", id, patch }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to update vendor");
      }
    } catch (err) {
      console.error("[useVendorActions update] Error:", err);
      throw err;
    }

    invalidate();
  };

  const remove = async (id: string) => {
    // Optimistic cache update so rows vanish immediately
    qc.setQueryData<CompanyVendor[]>(["company-vendors"], (old) => {
      if (!old) return [];
      return old.filter((v) => v.id !== id);
    });

    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch("/api/vendor-save", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ action: "delete", id }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to delete vendor");
      }
    } catch (err) {
      console.error("[useVendorActions remove] Error:", err);
      invalidate();
      throw err;
    }

    invalidate();
  };

  const removeMany = async (ids: string[]) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    // Optimistic cache update
    qc.setQueryData<CompanyVendor[]>(["company-vendors"], (old) => {
      if (!old) return [];
      return old.filter((v) => !idSet.has(v.id));
    });

    try {
      const authHeaders = await getAuthHeaders();
      await Promise.all(
        ids.map(async (id) => {
          const res = await fetch("/api/vendor-save", {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({ action: "delete", id }),
          });
          if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error || "Failed to delete vendor");
          }
        })
      );
    } catch (err) {
      console.error("[useVendorActions removeMany] Error:", err);
      invalidate();
      throw err;
    }

    invalidate();
  };

  return { create, update, remove, removeMany, invalidate };
}
