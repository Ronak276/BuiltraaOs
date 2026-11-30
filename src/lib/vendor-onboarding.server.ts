import fs from "fs";
import path from "path";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendEmail } from "@/lib/email.service";
import {
  VendorOnboardingRecord,
  VendorDocumentItem,
  evaluateVendorCompliance,
} from "./vendor-onboarding";

export const PUBLIC_BUILDOS_LOGO_URL = "https://iili.io/nE42oZv.png";

function getLogoData(): Buffer | null {
  try {
    const candidates = [
      path.resolve(process.cwd(), "public/builtraa-logo.png"),
      path.resolve(process.cwd(), "public/builtraa-logo.png"),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) return fs.readFileSync(p);
    }
  } catch {}
  return null;
}

/**
 * Fetch company branding and assigned projects for a vendor
 */
export async function getVendorContext(vendorId: string, companyId?: string | null, vendorName?: string | null) {
  let companyName = "Apex Construction";
  let companyEmail = process.env.SUPPORT_EMAIL || process.env.SMTP_FROM || process.env.SMTP_USER || process.env.GMAIL_USER || "support@builtraaportal.com";
  let companyPhone = "";

  // 1. Resolve Company Details Dynamically
  try {
    let comp: any = null;
    if (companyId) {
      const { data } = await (supabaseAdmin as any)
        .from("companies")
        .select("id, name, legal_name, dba_name, email, phone")
        .eq("id", companyId)
        .maybeSingle();
      comp = data;
    }

    if (!comp) {
      const { data: companies } = await (supabaseAdmin as any)
        .from("companies")
        .select("id, name, legal_name, dba_name, email, phone")
        .order("created_at", { ascending: false });
      if (companies && companies.length > 0) {
        comp = companies.find((c: any) => c.legal_name || c.dba_name) || companies[0];
      }
    }

    if (comp) {
      companyName = comp.dba_name || comp.legal_name || comp.name || "Apex Construction";
      if (comp.email) companyEmail = comp.email;
      if (comp.phone) companyPhone = comp.phone;
    }
  } catch (err) {
    console.warn("[getVendorContext] Error resolving company:", err);
  }

  const assignedProjects: Array<{ id: string; name: string; address?: string; trade_scope?: string }> = [];
  const normalizedVendorName = vendorName?.toLowerCase().trim();

  // 2. Check Dynamic Schedule Task Assignments from app_settings
  try {
    const { data: assigneeSettings } = await (supabaseAdmin as any)
      .from("app_settings")
      .select("key, value")
      .like("key", "schedule_task_assignees:%");

    const matchedTaskIdsBySched: Record<string, string[]> = {};

    // 2a. Query schedule_tasks table directly by assignee_member_id (Postgres native column)
    if (vendorId) {
      try {
        const { data: directTasks } = await (supabaseAdmin as any)
          .from("schedule_tasks")
          .select("id, name, schedule_id, amount, description, assignee_kind, assignee_member_id")
          .eq("assignee_member_id", vendorId);

        if (directTasks && Array.isArray(directTasks)) {
          for (const t of directTasks) {
            if (!matchedTaskIdsBySched[t.schedule_id]) matchedTaskIdsBySched[t.schedule_id] = [];
            if (!matchedTaskIdsBySched[t.schedule_id].includes(t.id)) {
              matchedTaskIdsBySched[t.schedule_id].push(t.id);
            }
          }
        }
      } catch (err) {
        console.warn("[getVendorContext] direct schedule_tasks query warning:", err);
      }
    }

    // 2b. Also check database app_settings for schedule_task_assignees
    if (assigneeSettings && Array.isArray(assigneeSettings)) {
      for (const row of assigneeSettings) {
        try {
          const schedId = row.key.replace("schedule_task_assignees:", "").trim();
          const parsed = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
          if (parsed && typeof parsed === "object") {
            for (const [taskId, assignData] of Object.entries(parsed)) {
              const a = assignData as any;
              const isIdMatch = vendorId && (a?.vendor_id === vendorId || a?.assignee_member_id === vendorId);
              const isNameMatch = normalizedVendorName && (
                (typeof a?.assignee === "string" && a.assignee.toLowerCase().includes(normalizedVendorName)) ||
                (typeof a === "string" && a.toLowerCase().includes(normalizedVendorName))
              );
              if (isIdMatch || isNameMatch) {
                if (!matchedTaskIdsBySched[schedId]) matchedTaskIdsBySched[schedId] = [];
                if (!matchedTaskIdsBySched[schedId].includes(taskId)) {
                  matchedTaskIdsBySched[schedId].push(taskId);
                }
              }
            }
          }
        } catch {}
      }
    }

    const schedIds = Object.keys(matchedTaskIdsBySched);
    if (schedIds.length > 0) {
      const { data: scheds } = await (supabaseAdmin as any)
        .from("schedules")
        .select("id, title, project_id, deal_id")
        .in("id", schedIds);

      const allTaskIds = Object.values(matchedTaskIdsBySched).flat();
      const { data: tasks } = await (supabaseAdmin as any)
        .from("schedule_tasks")
        .select("id, name, schedule_id, amount, description")
        .in("id", allTaskIds);

      const pids = Array.from(new Set(scheds?.map((s: any) => s.project_id).filter(Boolean) || [])) as string[];
      const dids = Array.from(new Set(scheds?.map((s: any) => s.deal_id).filter(Boolean) || [])) as string[];

      let projectsMap: Record<string, any> = {};
      if (pids.length > 0) {
        const { data: projs } = await (supabaseAdmin as any)
          .from("projects")
          .select("id, name, description, deal_id")
          .in("id", pids);
        if (projs && Array.isArray(projs)) {
          projs.forEach((p: any) => {
            projectsMap[p.id] = p;
            if (p.deal_id && !dids.includes(p.deal_id)) dids.push(p.deal_id);
          });
        }
      }

      let dealsMap: Record<string, any> = {};
      if (dids.length > 0) {
        const { data: deals } = await (supabaseAdmin as any)
          .from("deals")
          .select("id, address, city, state")
          .in("id", dids);
        if (deals && Array.isArray(deals)) {
          deals.forEach((d: any) => {
            dealsMap[d.id] = d;
          });
        }
      }

      for (const sched of (scheds || [])) {
        const proj = sched.project_id ? projectsMap[sched.project_id] : null;
        const dealId = sched.deal_id || proj?.deal_id;
        const deal = dealId ? dealsMap[dealId] : null;

        const assignedTasksForSched = (tasks || []).filter((t: any) => t.schedule_id === sched.id && matchedTaskIdsBySched[sched.id]?.includes(t.id));

        const projectName = proj?.name || sched.title || (deal ? deal.address : "Active Construction Project");
        const address = deal
          ? [deal.address, deal.city, deal.state].filter(Boolean).join(", ")
          : (proj?.description || undefined);

        if (assignedTasksForSched.length > 0) {
          for (const assignedTask of assignedTasksForSched) {
            let scope = assignedTask?.name || "Contract Trade Scope";
            if (assignedTask?.amount) {
              scope += ` ($${Number(assignedTask.amount).toLocaleString()})`;
            }

            assignedProjects.push({
              id: assignedTask.id,
              name: projectName,
              address: address || undefined,
              trade_scope: scope,
            });
          }
        } else {
          assignedProjects.push({
            id: proj?.id || sched.id,
            name: projectName,
            address: address || undefined,
            trade_scope: "Contract Trade Scope",
          });
        }
      }
    }
  } catch (err) {
    console.warn("[getVendorContext] Error resolving schedule assignments:", err);
  }

  // 3. Fallback check for project_cost_items (if any exist for vendor)
  if (assignedProjects.length === 0) {
    try {
      const { data: costItems } = await (supabaseAdmin as any)
        .from("project_cost_items")
        .select("id, project_id, description, vendor, spine_category, amount")
        .or(`vendor_name.ilike.%${vendorId}%,vendor.ilike.%${vendorId}%`)
        .limit(5);

      if (costItems && Array.isArray(costItems) && costItems.length > 0) {
        const pids = Array.from(new Set(costItems.map((ci: any) => ci.project_id).filter(Boolean))) as string[];
        if (pids.length > 0) {
          const { data: projs } = await (supabaseAdmin as any)
            .from("projects")
            .select("id, name, description, deal_id")
            .in("id", pids);

          if (projs && Array.isArray(projs)) {
            for (const p of projs) {
              const match = costItems.find((ci: any) => ci.project_id === p.id);
              assignedProjects.push({
                id: p.id,
                name: p.name || "Active Project",
                address: p.description || undefined,
                trade_scope: match?.description || match?.spine_category || "Contract Cost Scope",
              });
            }
          }
        }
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
  invitedBy?: string | null;
  invitedByName?: string | null;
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
    invited_by: params.invitedBy || null,
    invited_by_name: params.invitedByName || null,
    company_id: params.companyId || undefined,
    company_name: context.companyName,
    company_email: context.companyEmail,
    company_phone: context.companyPhone,
    documents: [],
    assigned_projects: context.assignedProjects,
  };

  // Inherit existing compliance documents if the vendor already submitted them
  const existingCompliance = await getVendorComplianceRecord(params.vendorId);
  if (existingCompliance && (existingCompliance.documents?.length || existingCompliance.w9_url)) {
    initialRecord.documents = existingCompliance.documents || [];
    initialRecord.w9_url = existingCompliance.w9_url;
    initialRecord.w9_name = existingCompliance.w9_name;
    initialRecord.w9_is_vendor_supplied = true;
    initialRecord.coi_url = existingCompliance.coi_url;
    initialRecord.coi_name = existingCompliance.coi_name;
    initialRecord.coi_expiration_date = existingCompliance.coi_expiration_date;
    initialRecord.coi_is_vendor_supplied = true;
    initialRecord.license_url = existingCompliance.license_url;
    initialRecord.license_name = existingCompliance.license_name;
    initialRecord.license_number = existingCompliance.license_number;
    initialRecord.license_is_vendor_supplied = true;
    const evalResult = evaluateVendorCompliance(initialRecord);
    initialRecord.compliance_status = evalResult.complianceStatus;
    initialRecord.onboarding_status = evalResult.isApproved ? "approved" : "docs_submitted";
  }

  // Build the complete updated compliance record merging previous state with invitation metadata
  const updatedCompliance: VendorOnboardingRecord = {
    ...(existingCompliance || {}),
    ...initialRecord,
    // Ensure existing documents and compliance status remain intact
    documents: existingCompliance?.documents?.length ? existingCompliance.documents : initialRecord.documents,
    w9_url: existingCompliance?.w9_url || initialRecord.w9_url,
    coi_url: existingCompliance?.coi_url || initialRecord.coi_url,
    coi_expiration_date: existingCompliance?.coi_expiration_date || initialRecord.coi_expiration_date,
    license_url: existingCompliance?.license_url || initialRecord.license_url,
    license_number: existingCompliance?.license_number || initialRecord.license_number,
    // Explicitly stamp invitation tracking fields
    token,
    invited_at: initialRecord.invited_at,
    invited_by: initialRecord.invited_by,
    invited_by_name: initialRecord.invited_by_name,
    email: params.email,
    contact_name: params.contactName || existingCompliance?.contact_name,
    phone: params.phone || existingCompliance?.phone,
    company_id: params.companyId || existingCompliance?.company_id,
    onboarding_status: initialRecord.onboarding_status === "approved" ? "approved" : "invited",
    updated_at: new Date().toISOString(),
  };

  try {
    await (supabaseAdmin as any).from("app_settings").upsert(
      {
        key: `vendor_invite:${token}`,
        value: JSON.stringify(initialRecord),
        description: `Vendor Self-Onboarding invite for ${params.vendorName} (${params.email})`,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" }
    );

    // Always update vendor_compliance so the UI and query cache reflect the active invite
    await (supabaseAdmin as any).from("app_settings").upsert(
      {
        key: `vendor_compliance:${params.vendorId}`,
        value: JSON.stringify(updatedCompliance),
        description: `Active compliance status for vendor ${params.vendorId}`,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" }
    );

    // Also sync email, contact_name, and phone into company_vendors table if present
    try {
      const cvUpdate: Record<string, any> = {
        updated_at: new Date().toISOString(),
      };
      if (params.email) cvUpdate.email = params.email;
      if (params.contactName) cvUpdate.contact_name = params.contactName;
      if (params.phone) cvUpdate.phone = params.phone;
      await (supabaseAdmin as any)
        .from("company_vendors")
        .update(cvUpdate)
        .eq("id", params.vendorId);
    } catch (cvErr) {
      console.warn("[createVendorInviteRecord] company_vendors sync notice:", cvErr);
    }
  } catch (err) {
    console.error("[createVendorInviteRecord] Error storing in app_settings:", err);
  }

  const baseUrl = params.origin || "http://localhost:8080";
  const inviteUrl = `${baseUrl}/vendor-onboard/${token}`;

  return { token, inviteUrl, record: updatedCompliance };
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
  const logoData = getLogoData();
  const cleanContactName = params.contactName && !/^\+?\d[\d\s-]{4,}$/.test(params.contactName.trim())
    ? params.contactName.trim()
    : null;
  const greeting = cleanContactName ? `Hello ${cleanContactName},` : `Hello ${params.vendorName || "Partner"} Team,`;

  const emailHtml = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 32px 24px; color: #181a22; background-color: #ffffff; border: 1px solid #e1e3eb; border-radius: 14px; box-shadow: 0 4px 20px rgba(0,0,0,0.05);">
      <div style="border-bottom: 2px solid #28306e; padding-bottom: 20px; margin-bottom: 24px;">
        <table cellpadding="0" cellspacing="0" border="0" style="width: 100%;">
          <tr>
            <td style="vertical-align: middle;">
              <img
                src="${PUBLIC_BUILDOS_LOGO_URL}"
                alt="Builtraa"
                width="155"
                height="45"
                border="0"
                style="display: block; width: 155px; max-width: 155px; height: 45px; border: 0; outline: none; text-decoration: none; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 20px; font-weight: 800; color: #28306e; line-height: 45px;"
              />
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
        Vendor Invitation: Create Account &amp; Complete Verification
      </h2>

      <p style="font-size: 15px; line-height: 1.6; color: #374151; margin-bottom: 16px;">
        ${greeting}
      </p>

      <p style="font-size: 15px; line-height: 1.6; color: #374151; margin-bottom: 20px;">
        <strong>${params.companyName}</strong> has invited <strong>${params.vendorName}</strong> to create an account and complete vendor onboarding on Builtraa. Once verified, you will be cleared as an approved vendor for active construction projects and purchase orders.
      </p>

      <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 18px 20px; margin-bottom: 26px;">
        <h4 style="margin: 0 0 10px; font-size: 13px; font-weight: 700; color: #1e293b; text-transform: uppercase; letter-spacing: 0.04em;">
          Required Compliance Credentials:
        </h4>
        <ul style="margin: 0; padding-left: 20px; font-size: 14px; line-height: 1.8; color: #475569;">
          <li><strong>Current W-9 Form</strong> (Signed within current tax year)</li>
          <li><strong>Certificate of Insurance (COI)</strong> (General Liability with active future expiration date)</li>
          <li><strong>State Contractor License / Workers Comp Exemption</strong></li>
        </ul>
      </div>

      <div style="text-align: center; margin: 32px 0 28px;">
        <a href="${params.inviteUrl}" style="display: inline-block; background-color: #28306e; color: #ffffff; font-weight: 700; font-size: 15px; text-decoration: none; padding: 14px 32px; border-radius: 8px; box-shadow: 0 4px 12px rgba(40, 48, 110, 0.25);">
          Create Vendor Account &amp; Access Portal &rarr;
        </a>
      </div>

      <div style="border-top: 1px solid #e5e7eb; padding-top: 16px; margin-top: 24px; font-size: 12px; color: #9ca3af; text-align: center;">
        <p style="margin: 0 0 4px;">Sent by ${params.companyName} via Builtraa Vendor Management</p>
        <p style="margin: 0;">If you have questions, contact <a href="mailto:${params.companyEmail || process.env.SUPPORT_EMAIL || process.env.SMTP_FROM || process.env.SMTP_USER || 'support@builtraaportal.com'}" style="color: #6b7280;">${params.companyEmail || process.env.SUPPORT_EMAIL || process.env.SMTP_FROM || process.env.SMTP_USER || 'support@builtraaportal.com'}</a>.</p>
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
      const inviteRecord = JSON.parse(data.value) as VendorOnboardingRecord;
      if (inviteRecord.vendor_id) {
        // Verify vendor still exists in company_vendors or vendors table
        let vendorExists = false;
        const { data: cvExists } = await (supabaseAdmin as any)
          .from("company_vendors")
          .select("id")
          .eq("id", inviteRecord.vendor_id)
          .maybeSingle();

        if (cvExists) {
          vendorExists = true;
        } else {
          const { data: vExists } = await (supabaseAdmin as any)
            .from("vendors")
            .select("id")
            .eq("id", inviteRecord.vendor_id)
            .maybeSingle();
          if (vExists) vendorExists = true;
        }

        if (!vendorExists) {
          console.warn(
            `[getVendorOnboardingByToken] Vendor ${inviteRecord.vendor_id} no longer exists in company_vendors or vendors. Purging stale token vendor_invite:${token}`
          );
          try {
            await (supabaseAdmin as any)
              .from("app_settings")
              .delete()
              .eq("key", `vendor_invite:${token}`);
          } catch (delErr) {
            console.error("[getVendorOnboardingByToken] Failed to delete stale token:", delErr);
          }
          return null;
        }

        const complianceRecord = await getVendorComplianceRecord(inviteRecord.vendor_id);
        if (complianceRecord && (complianceRecord.documents?.length || complianceRecord.w9_url)) {
          const merged = {
            ...complianceRecord,
            ...inviteRecord,
            documents: (inviteRecord.documents && inviteRecord.documents.length > 0)
              ? inviteRecord.documents
              : (complianceRecord.documents || []),
            w9_url: inviteRecord.w9_url || complianceRecord.w9_url,
            w9_name: inviteRecord.w9_name || complianceRecord.w9_name,
            w9_is_vendor_supplied: true,
            coi_url: inviteRecord.coi_url || complianceRecord.coi_url,
            coi_name: inviteRecord.coi_name || complianceRecord.coi_name,
            coi_expiration_date: inviteRecord.coi_expiration_date || complianceRecord.coi_expiration_date,
            coi_is_vendor_supplied: true,
            license_url: inviteRecord.license_url || complianceRecord.license_url,
            license_name: inviteRecord.license_name || complianceRecord.license_name,
            license_number: inviteRecord.license_number || complianceRecord.license_number,
            license_is_vendor_supplied: true,
          };
          const liveEval = evaluateVendorCompliance(merged);
          merged.compliance_status = liveEval.complianceStatus;
          merged.onboarding_status = liveEval.isApproved ? "approved" : "docs_submitted";
          return merged;
        }
      }
      return inviteRecord;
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

  // Only documents already stored through the server review endpoint may be
  // marked as vendor supplied. All other client-provided document URLs/metadata
  // are discarded, so this endpoint cannot bypass the review gate.
  const storedCredentialDocs = (current.documents || []).filter((doc) =>
    ["w9", "coi", "license"].includes(doc.doc_type) &&
    typeof doc.storage_path === "string" &&
    doc.storage_path.startsWith(`vendors/${current.vendor_id}/`)
  );
  const verifiedByType = new Map(storedCredentialDocs.map((doc) => [doc.doc_type, doc]));
  const mergedDocuments = [...(current.documents || [])];
  for (const docType of ["w9", "coi", "license"] as const) {
    const verifiedDoc = verifiedByType.get(docType);
    if (!verifiedDoc) continue;
    const idx = mergedDocuments.findIndex((item) => item.doc_type === docType);
    if (idx >= 0) mergedDocuments[idx] = verifiedDoc;
    else mergedDocuments.push(verifiedDoc);
  }

  const merged: VendorOnboardingRecord = {
    ...current,
    ...updates,
    documents: mergedDocuments,
    w9_url: verifiedByType.get("w9")?.file_url || current.w9_url,
    w9_name: verifiedByType.get("w9")?.name || current.w9_name,
    w9_is_vendor_supplied: true,
    coi_url: verifiedByType.get("coi")?.file_url || current.coi_url,
    coi_name: verifiedByType.get("coi")?.name || current.coi_name,
    coi_expiration_date: verifiedByType.get("coi")?.expiration_date || current.coi_expiration_date,
    coi_is_vendor_supplied: true,
    license_url: verifiedByType.get("license")?.file_url || current.license_url,
    license_name: verifiedByType.get("license")?.name || current.license_name,
    license_expiration_date: verifiedByType.get("license")?.expiration_date || current.license_expiration_date,
    license_is_vendor_supplied: true,
    license_number: updates.license_number || current.license_number,
    completed_at: new Date().toISOString(),
  };

  const evalResult = evaluateVendorCompliance(merged);
  merged.compliance_status = evalResult.complianceStatus;
  merged.onboarding_status = evalResult.isApproved ? "approved" : "docs_submitted";

  try {
    await (supabaseAdmin as any).from("app_settings").upsert(
      {
        key: `vendor_invite:${token}`,
        value: JSON.stringify(merged),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" }
    );

    await (supabaseAdmin as any).from("app_settings").upsert(
      {
        key: `vendor_compliance:${merged.vendor_id}`,
        value: JSON.stringify(merged),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" }
    );

    try {
      await (supabaseAdmin as any).from("company_vendors").update({
        name: merged.vendor_name || undefined,
        category: merged.trade_category || undefined,
        contact_name: merged.contact_name || undefined,
        email: merged.email || undefined,
        license_number: merged.license_number || undefined,
        phone: merged.phone || undefined,
        address: merged.address || undefined,
        city: merged.city || undefined,
        state: merged.state || undefined,
        updated_at: new Date().toISOString(),
      }).eq("id", merged.vendor_id);
    } catch {}

    try {
      const allowedCategories = ["survey", "surveyor", "geotech", "environmental", "general"];
      const lowerCat = merged.trade_category ? merged.trade_category.toLowerCase().trim() : "general";
      const safeCat = allowedCategories.includes(lowerCat) ? lowerCat : "general";

      await (supabaseAdmin as any).from("vendors").update({
        name: merged.vendor_name || undefined,
        category: safeCat,
        city: merged.city || undefined,
        state: merged.state || undefined,
        updated_at: new Date().toISOString(),
      }).eq("id", merged.vendor_id);
    } catch {}
  } catch (err) {
    console.error("[updateVendorOnboardingSubmission] Error saving state:", err);
  }

  // Append submission audit event
  const currentAudits = Array.isArray((merged as any).audit_events) ? [...(merged as any).audit_events] : [];
  currentAudits.unshift({
    id: `aud_${crypto.randomUUID()}`,
    action: "Vendor Credentials Submitted",
    description: evalResult.isApproved
      ? "All mandatory compliance documents approved and verified."
      : "Vendor submitted credentials for compliance review.",
    status: evalResult.isApproved ? "success" : "info",
    created_at: new Date().toISOString(),
    actor: merged.vendor_name || "Trade Partner",
    metadata: {
      onboarding_status: merged.onboarding_status,
      compliance_status: merged.compliance_status,
    },
  });
  merged.audit_events = currentAudits;

  // Persist updated audits to app_settings
  try {
    await (supabaseAdmin as any).from("app_settings").upsert(
      {
        key: `vendor_compliance:${merged.vendor_id}`,
        value: JSON.stringify(merged),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" }
    );
  } catch {}

  // Item 7: Dispatch GC Notification on submission
  try {
    const notifyEmail = process.env.SUPPORT_EMAIL || process.env.SMTP_FROM || process.env.SMTP_USER || process.env.GMAIL_USER || "support@builtraaportal.com";
    await sendEmail({
      to: notifyEmail,
      subject: `🔔 Vendor Credentials Submitted: ${merged.vendor_name || "Trade Partner"}`,
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
          <h2 style="color: #1e293b; margin-top: 0;">Trade Partner Submission Alert</h2>
          <p style="color: #475569; font-size: 14px; line-height: 1.6;">
            <strong>${merged.vendor_name}</strong> has submitted onboarding credentials and compliance documents for review.
          </p>
          <div style="background-color: #f8fafc; padding: 12px 16px; border-radius: 6px; margin: 16px 0; font-size: 13px;">
            <p style="margin: 4px 0;"><strong>Trade:</strong> ${merged.trade_category || "General"}</p>
            <p style="margin: 4px 0;"><strong>Contact:</strong> ${merged.contact_name || merged.email}</p>
            <p style="margin: 4px 0;"><strong>Status:</strong> ${merged.onboarding_status === "approved" ? "Approved & Compliant" : "Docs In / Pending Review"}</p>
          </div>
          <p style="color: #64748b; font-size: 12px; margin-bottom: 0;">
            Log in to Builtraa to inspect attached W-9, COI, and State Trade License in the Document Vault.
          </p>
        </div>
      `,
    });
  } catch (notifyErr) {
    console.warn("[updateVendorOnboardingSubmission] Notification dispatch error:", notifyErr);
  }

  return { success: true, record: merged, isApproved: evalResult.isApproved };
}

/**
 * Updates vendor profile details and synchronizes with Vendor Directory (S8)
 */
export async function updateVendorProfile(
  token: string,
  updates: Partial<VendorOnboardingRecord>
): Promise<{ success: boolean; record: VendorOnboardingRecord }> {
  const current = await getVendorOnboardingByToken(token);
  if (!current) {
    throw new Error("Invalid or expired vendor onboarding session.");
  }

  const vendorName = updates.vendor_name || updates.name || current.vendor_name;
  const tradeCategory = updates.trade_category || updates.category || current.trade_category;
  const contactName = updates.contact_name !== undefined ? updates.contact_name : current.contact_name;
  const email = updates.email || current.email;
  const phone = updates.phone !== undefined ? updates.phone : current.phone;
  const address = updates.address !== undefined ? updates.address : current.address;
  const city = updates.city !== undefined ? updates.city : current.city;
  const state = updates.state !== undefined ? updates.state : current.state;
  const zip = updates.zip !== undefined ? updates.zip : current.zip;
  const licenseNumber = updates.license_number !== undefined ? updates.license_number : current.license_number;

  const merged: VendorOnboardingRecord = {
    ...current,
    ...updates,
    vendor_name: vendorName,
    name: vendorName,
    trade_category: tradeCategory,
    category: tradeCategory,
    contact_name: contactName,
    email,
    phone,
    address,
    city,
    state,
    zip,
    license_number: licenseNumber,
    updated_at: new Date().toISOString(),
  };

  try {
    // 1. Update invite record in app_settings
    await (supabaseAdmin as any).from("app_settings").upsert(
      {
        key: `vendor_invite:${token}`,
        value: JSON.stringify(merged),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" }
    );

    // 2. Update compliance master record in app_settings
    if (merged.vendor_id) {
      await (supabaseAdmin as any).from("app_settings").upsert(
        {
          key: `vendor_compliance:${merged.vendor_id}`,
          value: JSON.stringify(merged),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "key" }
      );

      // 3. Update Supabase vendors table (Vendor Directory)
      try {
        const allowedCategories = ["survey", "surveyor", "geotech", "environmental", "general"];
        const lowerCat = tradeCategory ? tradeCategory.toLowerCase().trim() : "general";
        const safeDbCategory = allowedCategories.includes(lowerCat) ? lowerCat : "general";

        await (supabaseAdmin as any).from("vendors").update({
          name: vendorName,
          category: safeDbCategory,
          city: city || undefined,
          state: state || undefined,
          updated_at: new Date().toISOString(),
        }).eq("id", merged.vendor_id);
      } catch (err) {
        console.warn("[updateVendorProfile] vendors table update notice:", err);
      }

      // 4. Update Supabase company_vendors table
      try {
        await (supabaseAdmin as any).from("company_vendors").update({
          name: vendorName,
          category: tradeCategory,
          contact_name: contactName || undefined,
          email: email || undefined,
          phone: phone || undefined,
          address: address || undefined,
          city: city || undefined,
          state: state || undefined,
          license_number: licenseNumber || undefined,
          updated_at: new Date().toISOString(),
        }).eq("id", merged.vendor_id);
      } catch (err) {
        console.warn("[updateVendorProfile] company_vendors update notice:", err);
      }
    }
  } catch (err) {
    console.error("[updateVendorProfile] Error updating profile:", err);
    throw new Error(err instanceof Error ? err.message : "Failed to update vendor profile");
  }

  return { success: true, record: merged };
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
