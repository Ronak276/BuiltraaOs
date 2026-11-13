import { createFileRoute } from "@tanstack/react-router";
import { geocodeAddress } from "@/lib/geocoder";
import { authenticateApiRequest } from "@/lib/api-auth.server";

export const Route = createFileRoute("/api/geocode")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        // Enforce verified authentication
        const { auth, errorResponse } = await authenticateApiRequest(request);
        if (errorResponse || !auth) {
          return (
            errorResponse ||
            new Response(JSON.stringify({ error: "Unauthorized" }), {
              status: 401,
              headers: { "Content-Type": "application/json" },
            })
          );
        }

        const url = new URL(request.url);
        const address = url.searchParams.get("address") || "";

        if (!address.trim()) {
          return new Response(JSON.stringify({ error: "Missing address parameter" }), {
            status: 400,
            headers: { "Content-Type": "application/json" },
          });
        }

        const result = await geocodeAddress(address);
        return new Response(JSON.stringify(result), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
          },
        });
      },
    },
  },
});
