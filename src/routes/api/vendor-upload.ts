import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export const Route = createFileRoute("/api/vendor-upload")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const formData = await request.formData();
          const file = formData.get("file") as File | null;
          const vendorId = (formData.get("vendorId") as string) || "general";
          const docType = (formData.get("docType") as string) || "doc";

          if (!file) {
            return Response.json({ error: "No file provided" }, { status: 400 });
          }

          const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
          const path = `vendors/${vendorId}/${docType}-${Date.now()}-${safeName}`;

          const arrayBuffer = await file.arrayBuffer();
          const buffer = Buffer.from(arrayBuffer);

          const { error: upErr } = await (supabaseAdmin as any).storage
            .from("deal-files")
            .upload(path, buffer, {
              contentType: file.type || "application/pdf",
              upsert: true,
            });

          if (upErr) {
            console.error("[api/vendor-upload] Storage upload error:", upErr);
            throw upErr;
          }

          const { data: pub } = (supabaseAdmin as any).storage
            .from("deal-files")
            .getPublicUrl(path);

          const fileUrl = pub?.publicUrl || "";

          return Response.json({
            success: true,
            fileUrl,
            fileName: file.name,
            storagePath: path,
          });
        } catch (err) {
          console.error("[api/vendor-upload] Exception:", err);
          return Response.json(
            { error: err instanceof Error ? err.message : "Failed to upload file." },
            { status: 500 }
          );
        }
      },
    },
  },
});
