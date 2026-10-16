import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendEmail } from "@/lib/email.service";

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
          const body = (await request.json().catch(() => ({}))) as SendExpiryNoticeRequest;
          const targetVendorId = body.vendorId;
          const maxDays = body.daysThreshold ?? 30;

          // Fetch active vendors
          let query = (supabaseAdmin as any)
            .from("vendors")
            .select("id, name, email, contact_name, company_id, coi_expiration_date, license_expiration_date, coi_url, license_url");

          if (targetVendorId) {
            query = query.eq("id", targetVendorId);
          }

          const { data: vendors, error } = await query;
          if (error) throw error;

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

          for (const v of (vendors || []) as VendorWithExpiry[]) {
            if (!v.email || !v.email.includes("@")) continue;

            const coiDays = calculateDaysRemaining(v.coi_expiration_date);
            const licDays = calculateDaysRemaining(v.license_expiration_date);

            const expiringDocs: Array<{ type: string; date: string; days: number }> = [];

            if (coiDays !== null && (coiDays <= maxDays || targetVendorId)) {
              expiringDocs.push({
                type: "Certificate of Liability Insurance (COI)",
                date: v.coi_expiration_date!,
                days: coiDays,
              });
            }

            if (licDays !== null && (licDays <= maxDays || targetVendorId)) {
              expiringDocs.push({
                type: "Contractor License / Work Comp",
                date: v.license_expiration_date!,
                days: licDays,
              });
            }

            if (expiringDocs.length === 0) continue;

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
                to: v.email,
                subject: `${isExpired ? '🚨 URGENT: Expired' : '⚠️ Action Required: Expiring'} ${doc.type} for ${v.name}`,
                html: emailHtml,
              });

              if (mailRes.success) {
                // Record who sent the reminder and when in app_settings
                try {
                  const nowIso = new Date().toISOString();
                  const { data: existRow } = await (supabaseAdmin as any)
                    .from("app_settings")
                    .select("value")
                    .eq("key", `vendor_compliance:${v.id}`)
                    .maybeSingle();

                  let parsedComp: Record<string, any> = {};
                  if (existRow?.value) {
                    try { parsedComp = JSON.parse(existRow.value); } catch {}
                  }

                  parsedComp.reminder_sent_at = nowIso;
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
                email: v.email,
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
