import { createFileRoute } from "@tanstack/react-router";
import {
  createVendorInviteRecord,
  sendVendorOnboardingEmail,
  getVendorContext,
} from "@/lib/vendor-onboarding.server";
import { authenticateApiRequest } from "@/lib/api-auth.server";

export interface VendorInviteRequest {
  vendorId: string;
  vendorName: string;
  tradeCategory?: string;
  email: string;
  contactName?: string;
  phone?: string;
  companyId?: string | null;
  invitedBy?: string | null;
  invitedByName?: string | null;
}

export const Route = createFileRoute("/api/vendor-invite")({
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

          const body = (await request.json()) as VendorInviteRequest;

          if (!body.vendorId || !body.vendorName || !body.email) {
            return Response.json(
              { error: "vendorId, vendorName, and email are required." },
              { status: 400 }
            );
          }

          // Enforce company scoping if companyId is provided in body
          if (body.companyId && auth.companyId && body.companyId !== auth.companyId) {
            return Response.json(
              { error: "Forbidden: You cannot invite vendors for another company." },
              { status: 403 }
            );
          }
          const targetCompanyId = body.companyId || auth.companyId || null;

          // Dynamically detect live production domain or proxy headers
          let origin = new URL(request.url).origin;
          const forwardedHost = request.headers.get("x-forwarded-host");
          const forwardedProto = request.headers.get("x-forwarded-proto") || "https";
          if (forwardedHost) {
            origin = `${forwardedProto}://${forwardedHost}`;
          } else if (process.env.APP_URL) {
            origin = process.env.APP_URL.replace(/\/$/, "");
          }
          const { token, inviteUrl, record } = await createVendorInviteRecord({
            vendorId: body.vendorId,
            vendorName: body.vendorName,
            tradeCategory: body.tradeCategory,
            email: body.email,
            contactName: body.contactName,
            phone: body.phone,
            companyId: targetCompanyId,
            invitedBy: body.invitedBy || auth.userId || null,
            invitedByName: body.invitedByName || null,
            origin,
          });

          // Dispatch branded email
          const emailResult = await sendVendorOnboardingEmail({
            vendorName: body.vendorName,
            recipientEmail: body.email,
            inviteUrl,
            companyName: record.company_name || "Apex Construction",
            companyEmail: record.company_email || undefined,
            contactName: body.contactName,
          });

          return Response.json({
            success: true,
            token,
            inviteUrl,
            emailSent: emailResult.success,
            emailError: emailResult.error,
            provider: emailResult.provider,
            messageId: emailResult.messageId,
            record,
          });
        } catch (err) {
          console.error("[api/vendor-invite] Error:", err);
          return Response.json(
            { error: err instanceof Error ? err.message : "Failed to process vendor invite." },
            { status: 500 }
          );
        }
      },
    },
  },
});
