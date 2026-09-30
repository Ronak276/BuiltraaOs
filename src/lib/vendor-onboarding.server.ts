import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendEmail } from "@/lib/email.service";
import {
  VendorOnboardingRecord,
  VendorDocumentItem,
  evaluateVendorCompliance,
} from "./vendor-onboarding";

/**
 * Fetch company branding and assigned projects for a vendor
 */
export async function getVendorContext(vendorId: string, companyId?: string | null) {
  let companyName = "Apex Construction & Development";
  let companyEmail = "support@buildos.app";
  let companyPhone = "(813) 555-0199";

  try {
    if (companyId) {
      const { data: comp } = await (supabaseAdmin as any)
        .from("companies")
        .select("id, name, email, phone")
        .eq("id", companyId)
        .maybeSingle();
      if (comp) {
        if (comp.name) companyName = comp.name;
        if (comp.email) companyEmail = comp.email;
        if (comp.phone) companyPhone = comp.phone;
      }
    }
  } catch {}

  const assignedProjects: Array<{ id: string; name: string; address?: string; trade_scope?: string }> = [];
  try {
    const { data: costItems } = await (supabaseAdmin as any)
      .from("project_cost_items")
      .select("project_id, category, description, vendor_name")
      .eq("vendor_id", vendorId)
      .limit(10);

    if (costItems && costItems.length > 0) {
      const pids = Array.from(new Set(costItems.map((ci: any) => ci.project_id).filter(Boolean))) as string[];
      if (pids.length > 0) {
        const { data: projs } = await (supabaseAdmin as any).from("projects").select("id, name").in("id", pids);
        if (projs && Array.isArray(projs)) {
          projs.forEach((p: any) => {
            const match = costItems.find((ci: any) => ci.project_id === p.id);
            assignedProjects.push({
              id: p.id,
              name: p.name || "Active Project",
              address: "Tampa, FL",
              trade_scope: match?.category || match?.description || "General Trade Subcontract",
            });
          });
        }
      }
    }
  } catch {}

  if (assignedProjects.length === 0) {
    try {
      const { data: recentProjs } = await (supabaseAdmin as any).from("projects").select("id, name").order("created_at", { ascending: false }).limit(2);
      if (recentProjs && recentProjs.length > 0) {
        assignedProjects.push({
          id: recentProjs[0].id,
          name: recentProjs[0].name || "2912 W Giddens Ave",
          address: "Tampa, FL 33614",
          trade_scope: "Subcontract Scope & General Trade Partner",
        });
      }
    } catch {}
  }

  return { companyName, companyEmail, companyPhone, assignedProjects };
}

/**
 * Creates or retrieves a vendor onboarding invitation token and record
 */
export async function createVendorInviteRecord(params: {
  vendorId: string;
  vendorName: string;
  tradeCategory?: string;
  email: string;
  contactName?: string;
  phone?: string;
  companyId?: string | null;
  origin?: string;
}): Promise<{ token: string; inviteUrl: string; record: VendorOnboardingRecord }> {
  const token = `vond_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const context = await getVendorContext(params.vendorId, params.companyId);

  const initialRecord: VendorOnboardingRecord = {
    token,
    vendor_id: params.vendorId,
    vendor_name: params.vendorName,
    trade_category: params.tradeCategory || "General Trade Partner",
    contact_name: params.contactName,
    email: params.email,
    phone: params.phone,
    onboarding_status: "invited",
    compliance_status: "pending_docs",
    invited_at: new Date().toISOString(),
    company_id: params.companyId || undefined,
    company_name: context.companyName,
    company_email: context.companyEmail,
    company_phone: context.companyPhone,
    documents: [],
    assigned_projects: context.assignedProjects,
  };

  try {
    await (supabaseAdmin as any).from("app_settings").upsert({
      key: `vendor_invite:${token}`,
      value: JSON.stringify(initialRecord),
      description: `Vendor Self-Onboarding invite for ${params.vendorName} (${params.email})`,
      updated_at: new Date().toISOString(),
    });

    await (supabaseAdmin as any).from("app_settings").upsert({
      key: `vendor_compliance:${params.vendorId}`,
      value: JSON.stringify(initialRecord),
      description: `Active compliance status for vendor ${params.vendorId}`,
      updated_at: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[createVendorInviteRecord] Error storing in app_settings:", err);
  }

  const baseUrl = params.origin || "http://localhost:8080";
  const inviteUrl = `${baseUrl}/vendor-onboard/${token}`;

  return { token, inviteUrl, record: initialRecord };
}

/**
 * Sends a branded onboarding invite email to the vendor
 */
export async function sendVendorOnboardingEmail(params: {
  vendorName: string;
  recipientEmail: string;
  inviteUrl: string;
  companyName: string;
  companyEmail?: string;
  contactName?: string;
}): Promise<{ success: boolean; provider: string; messageId?: string; error?: string }> {
  const greeting = params.contactName ? `Hello ${params.contactName},` : `Hello ${params.vendorName} Team,`;

  const emailHtml = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 32px 24px; color: #181a22; background-color: #ffffff; border: 1px solid #e1e3eb; border-radius: 14px; box-shadow: 0 4px 20px rgba(0,0,0,0.05);">
      <div style="border-bottom: 2px solid #28306e; padding-bottom: 20px; margin-bottom: 24px;">
        <table cellpadding="0" cellspacing="0" border="0" style="width: 100%;">
          <tr>
            <td style="vertical-align: middle;">
              <table cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="background-color: #28306e; border-radius: 8px; width: 40px; height: 40px; text-align: center; vertical-align: middle;">
                    <span style="color: #ffffff; font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-size: 22px; font-weight: 800;">B</span>
                  </td>
                  <td style="padding-left: 14px; vertical-align: middle;">
                    <span style="font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-size: 20px; font-weight: 800; color: #28306e; letter-spacing: -0.02em;">BUILDOS</span>
                    <span style="display: block; font-size: 11px; color: #6b7280; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em;">Vendor Compliance Network</span>
                  </td>
                </tr>
              </table>
            </td>
            <td style="text-align: right; vertical-align: middle;">
              <span style="display: inline-block; background-color: #f0f3ff; border: 1px solid #d4ddf7; border-radius: 6px; padding: 5px 12px; font-size: 11px; font-weight: 700; color: #28306e; text-transform: uppercase; letter-spacing: 0.05em;">
                Self-Onboarding
              </span>
            </td>
          </tr>
        </table>
      </div>

      <h2 style="font-size: 22px; color: #111827; margin: 0 0 14px; font-weight: 700; letter-spacing: -0.01em;">
        Vendor Invitation: Become an Approved Trade Partner
      </h2>

      <p style="font-size: 15px; line-height: 1.6; color: #374151; margin-bottom: 16px;">
        ${greeting}
      </p>

      <p style="font-size: 15px; line-height: 1.6; color: #374151; margin-bottom: 20px;">
        <strong>${params.companyName}</strong> has invited <strong>${params.vendorName}</strong> to complete vendor onboarding on BuildOS. Once verified, you will be cleared as an approved vendor for active construction projects and purchase orders.
      </p>

      <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 18px 20px; margin-bottom: 26px;">
        <h4 style="margin: 0 0 10px; font-size: 13px; font-weight: 700; color: #1e293b; text-transform: uppercase; letter-spacing: 0.04em;">
          Required Compliance Credentials (DB16):
        </h4>
        <ul style="margin: 0; padding-left: 20px; font-size: 14px; line-height: 1.8; color: #475569;">
          <li><strong>Current W-9 Form</strong> (Signed within current tax year)</li>
          <li><strong>Certificate of Insurance (COI)</strong> (General Liability with active future expiration date)</li>
          <li><strong>State Contractor License / Workers Comp Exemption</strong></li>
        </ul>
      </div>

      <div style="text-align: center; margin: 32px 0 28px;">
        <a href="${params.inviteUrl}" style="display: inline-block; background-color: #28306e; color: #ffffff; font-weight: 700; font-size: 15px; text-decoration: none; padding: 14px 32px; border-radius: 8px; box-shadow: 0 4px 12px rgba(40, 48, 110, 0.25);">
          Upload Documents &amp; Complete Verification &rarr;
        </a>
      </div>

      <p style="font-size: 12px; line-height: 1.5; color: #64748b; text-align: center; margin-bottom: 24px;">
        Direct Link: <a href="${params.inviteUrl}" style="color: #28306e; text-decoration: underline; word-break: break-all;">${params.inviteUrl}</a>
      </p>

      <div style="border-top: 1px solid #e5e7eb; padding-top: 16px; margin-top: 24px; font-size: 12px; color: #9ca3af; text-align: center;">
        <p style="margin: 0 0 4px;">Sent by ${params.companyName} via BuildOS Vendor Management</p>
        <p style="margin: 0;">If you have questions, contact <a href="mailto:${params.companyEmail || 'support@buildos.app'}" style="color: #6b7280;">${params.companyEmail || 'support@buildos.app'}</a>.</p>
      </div>
    </div>
  `;

  try {
    const result = await sendEmail({
      to: params.recipientEmail,
      subject: `Action Required: Vendor Onboarding & Document Verification for ${params.companyName}`,
      html: emailHtml,
    });
    return result;
  } catch (err) {
    console.error("[sendVendorOnboardingEmail] Dispatch failed:", err);
    return {
      success: false,
      provider: "console",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Retrieves a vendor onboarding record by token
 */
export async function getVendorOnboardingByToken(token: string): Promise<VendorOnboardingRecord | null> {
  try {
    const { data } = await (supabaseAdmin as any)
      .from("app_settings")
      .select("value")
      .eq("key", `vendor_invite:${token}`)
      .maybeSingle();

    if (data?.value) {
      return JSON.parse(data.value) as VendorOnboardingRecord;
    }
  } catch (err) {
    console.error("[getVendorOnboardingByToken] Error:", err);
  }
  return null;
}

/**
 * Retrieves vendor compliance data by vendorId
 */
export async function getVendorComplianceRecord(vendorId: string): Promise<VendorOnboardingRecord | null> {
  try {
    const { data } = await (supabaseAdmin as any)
      .from("app_settings")
      .select("value")
      .eq("key", `vendor_compliance:${vendorId}`)
      .maybeSingle();

    if (data?.value) {
      return JSON.parse(data.value) as VendorOnboardingRecord;
    }
  } catch (err) {
    console.error("[getVendorComplianceRecord] Error:", err);
  }
  return null;
}

/**
 * Submits vendor documents and updates compliance status (evaluating DB16 rules)
 */
export async function updateVendorOnboardingSubmission(
  token: string,
  updates: Partial<VendorOnboardingRecord>
): Promise<{ success: boolean; record: VendorOnboardingRecord; isApproved: boolean }> {
  const current = await getVendorOnboardingByToken(token);
  if (!current) {
    throw new Error("Invalid or expired vendor onboarding session.");
  }

  const mergedDocuments = [...(current.documents || [])];
  if (updates.documents) {
    for (const newDoc of updates.documents) {
      const existingIdx = mergedDocuments.findIndex((d) => d.doc_type === newDoc.doc_type);
      if (existingIdx >= 0) {
        mergedDocuments[existingIdx] = { ...mergedDocuments[existingIdx], ...newDoc, is_vendor_supplied: true };
      } else {
        mergedDocuments.push({ ...newDoc, is_vendor_supplied: true });
      }
    }
  }

  const merged: VendorOnboardingRecord = {
    ...current,
    ...updates,
    documents: mergedDocuments,
    w9_url: updates.w9_url || current.w9_url,
    w9_name: updates.w9_name || current.w9_name,
    w9_is_vendor_supplied: true,
    coi_url: updates.coi_url || current.coi_url,
    coi_name: updates.coi_name || current.coi_name,
    coi_expiration_date: updates.coi_expiration_date || current.coi_expiration_date,
    coi_is_vendor_supplied: true,
    license_url: updates.license_url || current.license_url,
    license_name: updates.license_name || current.license_name,
    license_expiration_date: updates.license_expiration_date || current.license_expiration_date,
    license_is_vendor_supplied: true,
    license_number: updates.license_number || current.license_number,
    completed_at: new Date().toISOString(),
  };

  const evalResult = evaluateVendorCompliance(merged);
  merged.compliance_status = evalResult.complianceStatus;
  merged.onboarding_status = evalResult.isApproved ? "approved" : "docs_submitted";

  try {
    await (supabaseAdmin as any).from("app_settings").upsert({
      key: `vendor_invite:${token}`,
      value: JSON.stringify(merged),
      updated_at: new Date().toISOString(),
    });

    await (supabaseAdmin as any).from("app_settings").upsert({
      key: `vendor_compliance:${merged.vendor_id}`,
      value: JSON.stringify(merged),
      updated_at: new Date().toISOString(),
    });

    try {
      await (supabaseAdmin as any).from("company_vendors").update({
        license_number: merged.license_number || undefined,
        phone: merged.phone || undefined,
        address: merged.address || undefined,
        city: merged.city || undefined,
        state: merged.state || undefined,
      }).eq("id", merged.vendor_id);
    } catch {}

    try {
      await (supabaseAdmin as any).from("vendors").update({
        city: merged.city || undefined,
        state: merged.state || undefined,
      }).eq("id", merged.vendor_id);
    } catch {}
  } catch (err) {
    console.error("[updateVendorOnboardingSubmission] Error saving state:", err);
  }

  return { success: true, record: merged, isApproved: evalResult.isApproved };
}

/**
 * List all vendor compliance maps for fast lookup
 */
export async function listAllVendorComplianceServer(): Promise<Record<string, VendorOnboardingRecord>> {
  const map: Record<string, VendorOnboardingRecord> = {};
  try {
    const { data } = await (supabaseAdmin as any)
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
    console.error("[listAllVendorComplianceServer] Error:", err);
  }
  return map;
}
