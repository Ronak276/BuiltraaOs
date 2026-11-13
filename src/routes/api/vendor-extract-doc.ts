import { createFileRoute } from "@tanstack/react-router";
import { authenticateApiRequest } from "@/lib/api-auth.server";

// Kept temporarily to return a clear response to older clients. Reviews must
// use /api/vendor-upload, which validates and stores the same file atomically.
export const Route = createFileRoute("/api/vendor-extract-doc")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Enforce verified authentication
        const { auth, errorResponse } = await authenticateApiRequest(request);
        if (errorResponse || !auth) {
          return (
            errorResponse ||
            Response.json({ error: "Unauthorized" }, { status: 401 })
          );
        }

        const contentLength = Number(request.headers.get("content-length") || 0);
        if (contentLength > 16 * 1024 * 1024) {
          return Response.json({ error: "File exceeds the 12 MB limit. Upload through the vendor portal." }, { status: 413 });
        }
        return Response.json({
          error: "This endpoint is retired. Upload through the vendor portal so review and storage happen together.",
        }, { status: 410 });
      },
    },
  },
});
