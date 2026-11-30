import { createRenewalLink, renewalDocumentLabels, type RenewalDocument } from "@/lib/vendor-renewal.server";
import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendEmail } from "@/lib/email.service";
import { authenticateApiRequest } from "@/lib/api-auth.server";

export interface SendExpiryNoticeRequest {
  mode?: "cadence" | "manual";
  vendorId?: string; // Optional: send to a specific vendor
  daysThreshold?: number; // Default: 30 days
  reminderSentBy?: string | null;
  reminderSentByName?: string | null;
}

interface VendorWithExpiry {
  id: string;
  name: string;
  email: string | null;
  contact_name: string | null;
  company_id: string | null;
  coi_expiration_date: string | null;
  license_expiration_date: string | null;
  coi_url: string | null;
  license_url: string | null;
}

function calculateDaysRemaining(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const expiry = Date.parse(dateStr.slice(0, 10));
  if (!Number.isFinite(expiry)) return null;
  const today = Date.parse(new Date().toISOString().slice(0, 10));
  return (expiry - today) / 86400000;
}

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

export const Route = createFileRoute("/api/vendor-expiry-check")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          // Strict authentication check
          const { auth, errorResponse } = await authenticateApiRequest(request);
          if (errorResponse || !auth) {
            return (
              errorResponse ||
              Response.json({ error: "Unauthorized" }, { status: 401 })
            );
          }

          const body = (await request.json().catch(() => ({}))) as SendExpiryNoticeRequest;
          const targetVendorId = body.vendorId;
          const runCadence = body.mode === "cadence" || !targetVendorId;

          if (!auth.companyId) return Response.json({ error: "Company access required." }, { status: 403 });
          const { data: company, error: companyError } = await supabaseAdmin.from("companies")
            .select("email").eq("id", auth.companyId).single();
          if (companyError) throw companyError;
          const companyEmail = company?.email?.trim() ?? "";

          const companyVendors = (supabaseAdmin as any).from("company_vendors").select("*").eq("company_id", auth.companyId);
          const legacyVendors = (supabaseAdmin as any).from("vendors").select("*").eq("company_id", auth.companyId);
          const [current, legacy] = await Promise.all([
            targetVendorId ? companyVendors.eq("id", targetVendorId) : companyVendors,
            targetVendorId ? legacyVendors.eq("id", targetVendorId) : legacyVendors,
          ]);
          if (current.error && legacy.error) throw current.error;
          const vendors = [...new Map<string, Record<string, any>>(
            [...(legacy.data ?? []), ...(current.data ?? [])].map((vendor) => [vendor.id, vendor]),
          ).values()];
          if (targetVendorId && vendors.length === 0) {
            return Response.json({ error: "Vendor is not available in this company." }, { status: 404 });
          }

          const { data: complianceRows } = await (supabaseAdmin as any)
            .from("app_settings").select("key,value").like("key", "vendor_compliance:%");
          const complianceById = new Map<string, Record<string, any>>();
          for (const row of complianceRows ?? []) {
            try {
              const parsed = JSON.parse(row.value || "{}");
              complianceById.set(String(row.key).slice("vendor_compliance:".length), parsed);
            } catch { /* ignore malformed profile JSON */ }
          }

          const results: Array<{
            vendorId: string;
            vendorName: string;
            email: string;
            docType: string;
            daysRemaining: number;
            status: "sent" | "skipped" | "failed";
            error?: string;
          }> = [];

          const origin = new URL(process.env.PUBLIC_APP_ORIGIN || process.env.APP_URL || request.url).origin;


          for (const rawVendor of vendors) {
            const v = rawVendor as VendorWithExpiry;
            const compliance = complianceById.get(v.id) ?? {};
            const docRecords = compliance.documents ?? compliance.docs;
            const docs: Array<Record<string, any>> = Array.isArray(docRecords) ? docRecords : [];
            const docExpiry = (kind: "coi" | "license") => {
              const direct = kind === "coi" ? (v as any).coi_expiration_date : (v as any).license_expiration_date;

              const saved = kind === "coi" ? compliance.coi_expiration_date : compliance.license_expiration_date;
              if (saved || direct) return String(saved || direct);
              const match = docs.find((d) => {
                if (d.is_archived) return false;
                const label = `${d.doc_type ?? d.type ?? ""} ${d.document_type ?? ""} ${d.name ?? ""}`.toLowerCase();
                return kind === "coi" ? /coi|insurance|certificate/.test(label) : /license|licence/.test(label);
              });
              return match?.expiration_date ?? match?.expires_at ?? match?.expiry_date ?? null;
            };
            const email = String((v as any).email ?? (v as any).contact_email ?? (v as any).primary_email ?? compliance.email ?? "");
            const cadence = Array.isArray(compliance.reminder_cadence_days) ? compliance.reminder_cadence_days : [60, 30, 15, 7, 0];
            const eligible = (days: number) => !runCadence || cadence.includes(days);
            if (runCadence && compliance.auto_reminders_enabled === false) {
              results.push({ vendorId: v.id, vendorName: v.name, email, docType: "Compliance renewal", daysRemaining: 0, status: "skipped", error: "Automated reminders are disabled." });
              continue;
            }

            const coiDate = docExpiry("coi");
            const licDate = docExpiry("license");
            const coiDays = calculateDaysRemaining(coiDate);
            const licDays = calculateDaysRemaining(licDate);

            const expiringDocs: Array<{ kind: RenewalDocument; type: string; date: string | null; days: number }> = [];

            if (coiDays !== null && eligible(coiDays)) {
              expiringDocs.push({
                kind: "coi",
                type: renewalDocumentLabels.coi,
                date: coiDate!,
                days: coiDays,
              });
            }

            if (licDays !== null && eligible(licDays)) {
              expiringDocs.push({
                kind: "license",
                type: renewalDocumentLabels.license,
                date: licDate!,
                days: licDays,
              });
            }

            if (expiringDocs.length === 0) {
              if (!runCadence) {
                expiringDocs.push({
                  kind: "coi",
                  type: renewalDocumentLabels.coi,
                  date: null,
                  days: 0,
                });
              } else {
                continue;
              }
            }

            // Build Branded Email
            for (const doc of expiringDocs) {
              const renewal = createRenewalLink(origin, v.id, doc.kind, doc.date);
              const portalUrl = renewal.url;
              const isExpired = doc.days < 0;
              const urgencyLabel = isExpired
                ? "EXPIRED - IMMEDIATE ACTION REQUIRED"
                : doc.days <= 7
                ? "EXPIRING IN DAYS - URGENT ACTION"
                : "EXPIRING SOON - RENEWAL NOTICE";

              const bannerColor = isExpired ? "#dc2626" : doc.days <= 7 ? "#ea580c" : "#28306e";

              const emailHtml = `
                <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 32px 24px; color: #1e293b; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; box-shadow: 0 4px 16px rgba(0,0,0,0.04);">
                  <div style="border-bottom: 2px solid ${bannerColor}; padding-bottom: 16px; margin-bottom: 24px;">
                    <span style="display: inline-block; background-color: ${isExpired ? '#fef2f2' : '#f0f3ff'}; border: 1px solid ${isExpired ? '#fca5a5' : '#d4ddf7'}; border-radius: 6px; padding: 5px 12px; font-size: 11px; font-weight: 700; color: ${bannerColor}; text-transform: uppercase; letter-spacing: 0.05em;">
                      ${urgencyLabel}
                    </span>
                  </div>

                  <h2 style="font-size: 20px; color: #0f172a; margin: 0 0 12px; font-weight: 700;">
                    ${!doc.date ? `Document Request: ${doc.type}` : isExpired ? `Compliance Alert: ${doc.type} has Expired` : `Action Required: Renewal for ${doc.type}`}
                  </h2>

                  <p style="font-size: 15px; line-height: 1.6; color: #334155; margin-bottom: 20px;">
                    Dear <strong>${escapeHtml(v.contact_name || v.name)}</strong>,
                  </p>

                  <p style="font-size: 14px; line-height: 1.6; color: #475569; margin-bottom: 20px;">
                    ${!doc.date ? `Please upload a current <strong>${doc.type}</strong> for your vendor record.` : isExpired
                      ? `Our compliance records indicate that your <strong>${doc.type}</strong> expired on <strong>${escapeHtml(doc.date ?? "")}</strong> (${Math.abs(doc.days)} days ago). Active jobsites and payment releases require current certificates.`
                      : `This is a reminder that your <strong>${doc.type}</strong> on file with Builtraa is scheduled to expire on <strong>${escapeHtml(doc.date ?? "")}</strong> (in <strong>${doc.days} days</strong>).`
                    }
                  </p>

                  <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 18px 20px; margin-bottom: 28px;">
                    <div style="font-size: 12px; font-weight: 700; text-transform: uppercase; color: #64748b; margin-bottom: 6px;">Document Summary</div>
                    <div style="font-size: 14px; font-weight: 600; color: #1e293b; margin-bottom: 4px;">• Type: ${doc.type}</div>
                    <div style="font-size: 14px; font-weight: 600; color: ${isExpired ? '#dc2626' : '#d97706'};">• Expiration Date: ${escapeHtml(doc.date ?? "Not on file")}${doc.date ? (isExpired ? " (Expired)" : ` (${doc.days} days remaining)`) : ""}</div>
                  </div>

                  <div style="text-align: center; margin: 32px 0;">
                    <a href="${portalUrl}" style="display: inline-block; background-color: ${bannerColor}; color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 700; font-size: 15px; box-shadow: 0 4px 12px rgba(0,0,0,0.15);">
                      Upload Renewed Certificate &rarr;
                    </a>
                  </div>

                  <p style="font-size: 12px; line-height: 1.5; color: #94a3b8; text-align: center; margin-top: 24px; border-top: 1px solid #e2e8f0; padding-top: 16px;">
                    Automated Compliance Monitoring via Builtraa. Please reply or contact support if you need assistance.
                  </p>
                </div>
              `;

              const recipientMode = compliance.reminder_recipient_type ?? "vendor_and_company";
              const channels = [
                ...(recipientMode === "company_only" ? [] : [{ name: "Vendor", address: email, html: emailHtml }]),
                ...(recipientMode === "vendor_only" ? [] : [{
                  name: "Company",
                  address: companyEmail,
                  html: `<p>A compliance reminder is due for <strong>${escapeHtml(v.name)}</strong>.</p><p>Document: ${doc.type}. Expiration: ${escapeHtml(doc.date?.slice(0, 10) || "Not on file")}.</p><p>Open Directory in Builtraa and look up vendor ${v.id.replace(/[^a-zA-Z0-9_-]/g, "")}.</p>`,
                }]),
              ];
              const deliveries: Array<{ recipient: string; status: "sent" | "failed"; error?: string }> = [];
              for (const channel of channels) {
                const claimKey = runCadence
                  ? `vendor_reminder_step:${v.id}:${doc.kind}:${doc.date}:${doc.days}:${channel.name}`
                  : null;
                const settings = (supabaseAdmin as any).from("app_settings");
                if (claimKey) {
                  const { error: claimError } = await settings.insert({ key: claimKey, value: renewal.request.id });
                  if (claimError?.code === "23505") continue;
                  if (claimError) throw claimError;
                }
                try {
                  const mail = channel.address.includes("@") ? await sendEmail({
                    to: channel.address,
                    subject: channel.name === "Company"
                      ? `Vendor compliance reminder: ${v.name}`
                      : `Vendor document renewal: ${doc.type}`,
                    html: channel.html,
                  }) : { success: false, error: `${channel.name} email is missing.` };
                  deliveries.push({ recipient: channel.name, status: mail.success ? "sent" : "failed", error: mail.error });
                } catch (error) {
                  deliveries.push({ recipient: channel.name, status: "failed", error: error instanceof Error ? error.message : "Delivery failed." });
                }
                if (claimKey && deliveries.at(-1)?.status === "failed") {
                  const { error } = await settings.delete().eq("key", claimKey).eq("value", renewal.request.id);
                  if (error) console.warn("[vendor-expiry-check] Could not release reminder claim:", error);
                }
              }
              if (!deliveries.length) continue;
              const sent = deliveries.some((delivery) => delivery.status === "sent");
              const failures = deliveries.flatMap((delivery) => delivery.error ? [delivery.error] : []);

              {
                // Record who sent the reminder and when in app_settings
                try {
                  const nowIso = new Date().toISOString();
                  const { data: existRow } = await (supabaseAdmin as any).from("app_settings").select("value").eq("key", `vendor_compliance:${v.id}`).maybeSingle();
                  let parsedComp: Record<string, any> = { ...compliance };
                  if (existRow?.value) { try { parsedComp = { ...parsedComp, ...JSON.parse(existRow.value) }; } catch {} }

                  if (sent) {
                  parsedComp.reminder_sent_at = nowIso;
                  parsedComp.last_renewal_notice_sent_at = nowIso;
                  parsedComp.renewal_reminder_count = (Number(parsedComp.renewal_reminder_count) || 0) + 1;
                  if (deliveries.some((delivery) => delivery.recipient === "Vendor" && delivery.status === "sent")) {
                    parsedComp.renewal_status = "renewal_requested";
                  }
                  parsedComp.reminder_sent_by = auth.userId;
                  parsedComp.reminder_sent_by_name = auth.email || "Team Member";
                  }
                  parsedComp.audit_events = [{
                    id: renewal.request.id,
                    action: runCadence ? "Cadence reminder" : "Renewal requested",
                    description: doc.type,
                    status: sent ? "success" : "info",
                    metadata: { kind: "vendor_reminder", daysBeforeExpiry: runCadence ? doc.days : null, deliveries },
                    actor: auth.email || "Team Member",
                    created_at: nowIso,
                  }, ...(Array.isArray(parsedComp.audit_events) ? parsedComp.audit_events : [])];

                  const { error: auditError } = await (supabaseAdmin as any).from("app_settings").upsert(
                    {
                      key: `vendor_compliance:${v.id}`,
                      value: JSON.stringify(parsedComp),
                      description: `Updated compliance reminder log for ${v.name}`,
                      updated_at: nowIso,
                    },
                    { onConflict: "key" }
                  );
                  if (auditError) throw auditError;
                } catch (updateErr) {
                  console.warn("[vendor-expiry-check] Failed to log reminder audit:", updateErr);
                  failures.push("Reminder log could not be saved.");
                }
              }

              results.push({
                vendorId: v.id,
                vendorName: v.name,
              email,
                docType: doc.type,
                daysRemaining: doc.days,
                status: sent ? "sent" : "failed",
                error: failures.join(" ") || undefined,
              });
            }
          }

          return Response.json({
            success: true,
            totalNotified: results.filter((r) => r.status === "sent").length,
            totalFailed: results.filter((r) => r.error && r.status !== "skipped").length,
            details: results,
          });
        } catch (err: any) {
          console.error("[vendor-expiry-check] Error:", err);
          return Response.json(
            { error: err?.message || "Failed to process compliance expiry checks" },
            { status: 500 }
          );
        }
      },
    },
  },
});
