import { createFileRoute } from "@tanstack/react-router";
import {
  getVendorOnboardingByToken,
  updateVendorOnboardingSubmission,
  updateVendorProfile,
  getVendorContext,
} from "@/lib/vendor-onboarding.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { VendorOnboardingRecord } from "@/lib/vendor-onboarding";

export const Route = createFileRoute("/api/vendor-onboard")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const url = new URL(request.url);
          const token = url.searchParams.get("token");
          if (!token) {
            return Response.json({ error: "Missing token parameter." }, { status: 400 });
          }

          const record = await getVendorOnboardingByToken(token);
          if (!record) {
            return Response.json(
              { error: "Invitation session not found or expired." },
              { status: 404 }
            );
          }

          // Dynamically refresh assigned projects and company branding from live database
          try {
            const liveContext = await getVendorContext(record.vendor_id, record.company_id);
            const hasStaleHardcoded = record.assigned_projects?.some((p) => p.address?.includes("Tampa, FL 33614"));

            if (liveContext.assignedProjects && liveContext.assignedProjects.length > 0) {
              record.assigned_projects = liveContext.assignedProjects;
            } else if (hasStaleHardcoded || !record.assigned_projects) {
              record.assigned_projects = [];
            }

            if (liveContext.companyName && (!record.company_name || record.company_name === "Apex Construction & Development")) {
              record.company_name = liveContext.companyName;
            }
            if (liveContext.companyEmail) record.company_email = liveContext.companyEmail;
            if (liveContext.companyPhone) record.company_phone = liveContext.companyPhone;

            // Update app_settings so it stays freshly synchronized
            await (supabaseAdmin as any).from("app_settings").upsert(
              {
                key: `vendor_invite:${token}`,
                value: JSON.stringify(record),
                updated_at: new Date().toISOString(),
              },
              { onConflict: "key" }
            );
          } catch (ctxErr) {
            console.warn("[api/vendor-onboard] Context refresh error:", ctxErr);
          }

          let isAlreadyRegistered = false;
          if (record.email) {
            try {
              const { data: userRecord } = await (supabaseAdmin as any).auth.admin.listUsers();
              const match = userRecord?.users?.find(
                (u: any) => u.email?.toLowerCase().trim() === record.email.toLowerCase().trim()
              );
              if (match) {
                isAlreadyRegistered = true;
              }
            } catch (checkErr) {
              console.warn("[api/vendor-onboard] User check error:", checkErr);
            }
          }

          return Response.json({ success: true, record, isAlreadyRegistered });
        } catch (err) {
          console.error("[api/vendor-onboard GET] Error:", err);
          return Response.json({ error: "Failed to retrieve onboarding record." }, { status: 500 });
        }
      },
      POST: async ({ request }) => {
        try {
          const body = (await request.json()) as any;

          // Direct password reset via secure invitation token session
          if (body.action === "reset-password") {
            const { token, newPassword } = body as { token: string; newPassword?: string };
            if (!token || !newPassword) {
              return Response.json({ error: "Token and new password are required." }, { status: 400 });
            }
            if (newPassword.length < 6) {
              return Response.json({ error: "Password must be at least 6 characters." }, { status: 400 });
            }

            const record = await getVendorOnboardingByToken(token);
            if (!record || !record.email) {
              return Response.json({ error: "Invalid invitation session." }, { status: 404 });
            }

            const { data: userRecord } = await (supabaseAdmin as any).auth.admin.listUsers();
            const match = userRecord?.users?.find(
              (u: any) => u.email?.toLowerCase().trim() === record.email.toLowerCase().trim()
            );

            if (match) {
              const { error: updateErr } = await (supabaseAdmin as any).auth.admin.updateUserById(match.id, {
                password: newPassword,
              });
              if (updateErr) throw updateErr;
            } else {
              const { error: createErr } = await (supabaseAdmin as any).auth.admin.createUser({
                email: record.email,
                password: newPassword,
                email_confirm: true,
                user_metadata: {
                  role: "vendor",
                  vendor_id: record.vendor_id,
                  vendor_name: record.vendor_name,
                },
              });
              if (createErr) throw createErr;
            }

            return Response.json({ success: true, message: "Password updated successfully" });
          }

          if (body.action === "update_profile") {
            if (!body.token || !body.updates) {
              return Response.json(
                { error: "token and updates payload are required for profile update." },
                { status: 400 }
              );
            }
            const result = await updateVendorProfile(body.token, body.updates);
            return Response.json(result);
          }

          if (!body.token || !body.updates) {
            return Response.json(
              { error: "token and updates payload are required." },
              { status: 400 }
            );
          }

          const result = await updateVendorOnboardingSubmission(body.token, body.updates);
          return Response.json(result);
        } catch (err) {
          console.error("[api/vendor-onboard POST] Error:", err);
          return Response.json(
            { error: err instanceof Error ? err.message : "Failed to process vendor request." },
            { status: 500 }
          );
        }
      },
    },
  },
});
