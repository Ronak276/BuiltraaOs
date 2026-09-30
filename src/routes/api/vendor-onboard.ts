import { createFileRoute } from "@tanstack/react-router";
import {
  getVendorOnboardingByToken,
  updateVendorOnboardingSubmission,
} from "@/lib/vendor-onboarding.server";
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

          return Response.json({ success: true, record });
        } catch (err) {
          console.error("[api/vendor-onboard GET] Error:", err);
          return Response.json({ error: "Failed to retrieve onboarding record." }, { status: 500 });
        }
      },
      POST: async ({ request }) => {
        try {
          const body = (await request.json()) as {
            token: string;
            updates: Partial<VendorOnboardingRecord>;
          };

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
            { error: err instanceof Error ? err.message : "Failed to update vendor submission." },
            { status: 500 }
          );
        }
      },
    },
  },
});
