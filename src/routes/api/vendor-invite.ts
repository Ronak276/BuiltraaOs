import { createFileRoute } from "@tanstack/react-router";
import {
  createVendorInviteRecord,
  sendVendorOnboardingEmail,
  getVendorContext,
} from "@/lib/vendor-onboarding.server";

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
          const body = (await request.json()) as VendorInviteRequest;

          if (!body.vendorId || !body.vendorName || !body.email) {
            return Response.json(
              { error: "vendorId, vendorName, and email are required." },
              { status: 400 }
            );
          }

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
            companyId: body.companyId,
            invitedBy: body.invitedBy,
            invitedByName: body.invitedByName,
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
