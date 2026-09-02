import { createFileRoute } from "@tanstack/react-router";
import { geocodeAddress } from "@/lib/geocoder";

export const Route = createFileRoute("/api/geocode")({
  server: {
    handlers: {
      GET: async ({ request }) => {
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
