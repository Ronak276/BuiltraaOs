import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendEmail } from "@/lib/email.service";
import { authenticateApiRequest } from "@/lib/api-auth.server";

export interface SendExpiryNoticeRequest {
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
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  d.setHours(0, 0, 0, 0);
  return Math.ceil((d.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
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
          const maxDays = body.daysThreshold ?? 30;

          // Fetch active vendors scoped to user company if available
          let query = (supabaseAdmin as any).from("vendors").select("*");

          if (auth.companyId) {
            query = query.or(`company_id.eq.${auth.companyId},company_id.is.null`);
          }

          if (targetVendorId) {
            query = query.eq("id", targetVendorId);
          }

          const { data: legacyVendors, error } = await query;
          if (error) throw error;

          const { data: complianceRows } = await (supabaseAdmin as any)
            .from("app_settings").select("key,value").like("key", "vendor_compliance:%");
          const complianceById = new Map<string, Record<string, any>>();
          for (const row of complianceRows ?? []) {
            try {
              const parsed = JSON.parse(row.value || "{}");
              complianceById.set(String(row.key).slice("vendor_compliance:".length), parsed);
            } catch { /* ignore malformed profile JSON */ }
          }
          let vendors = (legacyVendors ?? []) as Array<Record<string, any>>;
          if (!vendors.length && targetVendorId) {
            const { data: currentVendor } = await (supabaseAdmin as any).from("company_vendors").select("*").eq("id", targetVendorId).maybeSingle();
            if (currentVendor) vendors = [currentVendor];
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

          let origin = new URL(request.url).origin;
          const forwardedHost = request.headers.get("x-forwarded-host");
          const forwardedProto = request.headers.get("x-forwarded-proto") || "https";
          if (forwardedHost) {
            origin = `${forwardedProto}://${forwardedHost}`;
          }

          for (const rawVendor of vendors) {
            const v = rawVendor as VendorWithExpiry;
            const compliance = complianceById.get(v.id) ?? {};
            const docs = Array.isArray(compliance.docs) ? compliance.docs as Array<Record<string, any>> : [];
            const docExpiry = (kind: "coi" | "license") => {
              const direct = kind === "coi" ? (v as any).coi_expiration_date : (v as any).license_expiration_date;
              if (direct) return String(direct);
              const saved = kind === "coi" ? compliance.coi_expiration_date : compliance.license_expiration_date;
              if (saved) return String(saved);
              const match = docs.find((d) => {
                const label = `${d.type ?? ""} ${d.document_type ?? ""} ${d.name ?? ""}`.toLowerCase();
                return kind === "coi" ? /coi|insurance|certificate/.test(label) : /license|licence/.test(label);
              });
              return match?.expiration_date ?? match?.expires_at ?? match?.expiry_date ?? null;
            };
            const email = String((v as any).email ?? (v as any).contact_email ?? (v as any).primary_email ?? compliance.email ?? "");
            if (!email.includes("@")) {
              results.push({ vendorId: v.id, vendorName: v.name, email, docType: "Compliance renewal", daysRemaining: 0, status: "skipped", error: "Vendor has no valid email address." });
              continue;
            }

            const coiDate = docExpiry("coi");
            const licDate = docExpiry("license");
            const coiDays = calculateDaysRemaining(coiDate);
            const licDays = calculateDaysRemaining(licDate);

            const expiringDocs: Array<{ type: string; date: string; days: number }> = [];

            if (coiDays !== null && (coiDays <= maxDays || targetVendorId)) {
              expiringDocs.push({
                type: "Certificate of Liability Insurance (COI)",
                date: coiDate!,
                days: coiDays,
              });
            }

            if (licDays !== null && (licDays <= maxDays || targetVendorId)) {
              expiringDocs.push({
                type: "Contractor License / Work Comp",
                date: licDate!,
                days: licDays,
              });
            }

            if (expiringDocs.length === 0) {
              if (targetVendorId) {
                expiringDocs.push({
                  type: "General Compliance & Annual Vendor Documents",
                  date: new Date().toISOString().split("T")[0],
                  days: 0,
                });
              } else {
                continue;
              }
            }

            // 5.24 Check if automated reminders are enabled for this vendor
            if (!targetVendorId && compliance.auto_reminders_enabled === false) {
              results.push({
                vendorId: v.id,
                vendorName: v.name,
                email,
                docType: "Compliance renewal",
                daysRemaining: 0,
                status: "skipped",
                error: "Automated reminders disabled in vendor compliance settings.",
              });
              continue;
            }

            // Generate Renewal URL (links to public onboarding portal for this vendor)
            // Query invite record for vendor if exists
            let portalUrl = `${origin}/vendors`;
            try {
              const { data: inv } = await (supabaseAdmin as any)
                .from("vendor_onboarding_records")
                .select("token")
                .eq("vendor_id", v.id)
                .order("created_at", { ascending: false })
                .limit(1)
                .maybeSingle();

              if (inv?.token) {
                portalUrl = `${origin}/vendor-onboard/${inv.token}`;
              }
            } catch {}

            // Build Branded Email
            for (const doc of expiringDocs) {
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
                    ${isExpired ? `Compliance Alert: ${doc.type} has Expired` : `Action Required: Renewal for ${doc.type}`}
                  </h2>

                  <p style="font-size: 15px; line-height: 1.6; color: #334155; margin-bottom: 20px;">
                    Dear <strong>${v.contact_name || v.name}</strong>,
                  </p>

                  <p style="font-size: 14px; line-height: 1.6; color: #475569; margin-bottom: 20px;">
                    ${isExpired
                      ? `Our compliance records indicate that your <strong>${doc.type}</strong> expired on <strong>${doc.date}</strong> (${Math.abs(doc.days)} days ago). Active jobsites and payment releases require current certificates.`
                      : `This is a reminder that your <strong>${doc.type}</strong> on file with BuildOS is scheduled to expire on <strong>${doc.date}</strong> (in <strong>${doc.days} days</strong>).`
                    }
                  </p>

                  <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 18px 20px; margin-bottom: 28px;">
                    <div style="font-size: 12px; font-weight: 700; text-transform: uppercase; color: #64748b; margin-bottom: 6px;">Document Summary</div>
                    <div style="font-size: 14px; font-weight: 600; color: #1e293b; margin-bottom: 4px;">• Type: ${doc.type}</div>
                    <div style="font-size: 14px; font-weight: 600; color: ${isExpired ? '#dc2626' : '#d97706'};">• Expiration Date: ${doc.date} (${isExpired ? 'Expired' : `${doc.days} days remaining`})</div>
                  </div>

                  <div style="text-align: center; margin: 32px 0;">
                    <a href="${portalUrl}" style="display: inline-block; background-color: ${bannerColor}; color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 700; font-size: 15px; box-shadow: 0 4px 12px rgba(0,0,0,0.15);">
                      Upload Renewed Certificate &rarr;
                    </a>
                  </div>

                  <p style="font-size: 12px; line-height: 1.5; color: #94a3b8; text-align: center; margin-top: 24px; border-top: 1px solid #e2e8f0; padding-top: 16px;">
                    Automated Compliance Monitoring via BuildOS. Please reply or contact support if you need assistance.
                  </p>
                </div>
              `;

              const mailRes = await sendEmail({
                to: email,
                subject: `${isExpired ? '🚨 URGENT: Expired' : '⚠️ Action Required: Expiring'} ${doc.type} for ${v.name}`,
                html: emailHtml,
              });

              if (mailRes.success) {
                // Record who sent the reminder and when in app_settings
                try {
                  const nowIso = new Date().toISOString();
                  const { data: existRow } = await (supabaseAdmin as any).from("app_settings").select("value").eq("key", `vendor_compliance:${v.id}`).maybeSingle();
                  let parsedComp: Record<string, any> = { ...compliance };
                  if (existRow?.value) { try { parsedComp = { ...parsedComp, ...JSON.parse(existRow.value) }; } catch {} }

                  parsedComp.reminder_sent_at = nowIso;
                  parsedComp.last_renewal_notice_sent_at = nowIso;
                  parsedComp.renewal_reminder_count = (Number(parsedComp.renewal_reminder_count) || 0) + 1;
                  parsedComp.renewal_status = "renewal_requested";
                  parsedComp.reminder_sent_by = body.reminderSentBy || "Team Member";
                  parsedComp.reminder_sent_by_name = body.reminderSentByName || "Current User";

                  await (supabaseAdmin as any).from("app_settings").upsert(
                    {
                      key: `vendor_compliance:${v.id}`,
                      value: JSON.stringify(parsedComp),
                      description: `Updated compliance reminder log for ${v.name}`,
                      updated_at: nowIso,
                    },
                    { onConflict: "key" }
                  );
                } catch (updateErr) {
                  console.warn("[vendor-expiry-check] Failed to log reminder audit:", updateErr);
                }
              }

              results.push({
                vendorId: v.id,
                vendorName: v.name,
              email,
                docType: doc.type,
                daysRemaining: doc.days,
                status: mailRes.success ? "sent" : "failed",
                error: mailRes.error,
              });
            }
          }

          return Response.json({
            success: true,
            totalNotified: results.filter((r) => r.status === "sent").length,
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
