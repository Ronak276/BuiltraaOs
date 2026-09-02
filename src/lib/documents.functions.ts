import { supabase } from "@/integrations/supabase/client";

export type ConstructionDocCategory =
  | "Blueprints & Plans"
  | "Permits & Compliance"
  | "Contracts & Legal"
  | "Surveys & Environmental"
  | "Estimates & Invoices"
  | "Other";

export type DealDocumentItem = {
  id: string;
  name: string;
  size: number;
  type: string;
  category: ConstructionDocCategory;
  storage_path: string;
  added_at: string;
  url?: string;
};

/**
 * Uploads any construction file format (* / *) to Supabase Storage (deal-files bucket)
 * and appends document metadata to the target deal's `documents` JSON column.
 */
export async function uploadDealDocument({
  file,
  dealId,
  category = "Other",
}: {
  file: File;
  dealId: string;
  category?: ConstructionDocCategory;
}): Promise<DealDocumentItem> {
  const { data: userData, error: authErr } = await supabase.auth.getUser();
  if (authErr || !userData?.user) {
    throw new Error("You must be logged in to upload documents.");
  }

  const userId = userData.user.id;
  const sanitizedName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const timestamp = Date.now();
  const storagePath = `${userId}/${dealId}/${category.toLowerCase().replace(/[^a-z0-9]/g, "_")}/${timestamp}-${sanitizedName}`;

  // 1. Upload to Supabase Storage 'deal-files' bucket
  const { error: uploadErr } = await supabase.storage
    .from("deal-files")
    .upload(storagePath, file, {
      upsert: true,
      contentType: file.type || "application/octet-stream",
    });

  if (uploadErr) {
    throw new Error(`Storage upload failed: ${uploadErr.message}`);
  }

  // 2. Generate signed download URL (valid for 1 year)
  const { data: signedData } = await supabase.storage
    .from("deal-files")
    .createSignedUrl(storagePath, 60 * 60 * 24 * 365);

  const docItem: DealDocumentItem = {
    id: `doc_${timestamp}_${Math.random().toString(36).slice(2, 7)}`,
    name: file.name,
    size: file.size,
    type: file.type || getExtensionFileType(file.name),
    category,
    storage_path: storagePath,
    added_at: new Date().toISOString(),
    url: signedData?.signedUrl || undefined,
  };

  // 3. Fetch existing deal documents
  const { data: deal, error: dealErr } = await supabase
    .from("deals")
    .select("documents")
    .eq("id", dealId)
    .single();

  if (dealErr) {
    throw new Error(`Could not fetch deal: ${dealErr.message}`);
  }

  const existingDocs = Array.isArray(deal.documents) ? (deal.documents as DealDocumentItem[]) : [];
  const updatedDocs = [docItem, ...existingDocs];

  // 4. Update deal's documents JSON array
  const { error: updateErr } = await supabase
    .from("deals")
    .update({ documents: updatedDocs as never })
    .eq("id", dealId);

  if (updateErr) {
    throw new Error(`Database update failed: ${updateErr.message}`);
  }

  return docItem;
}

/**
 * Deletes a document from Supabase Storage and removes it from the deal's `documents` JSON column.
 */
export async function deleteDealDocument({
  dealId,
  docId,
  storagePath,
}: {
  dealId: string;
  docId: string;
  storagePath?: string;
}): Promise<void> {
  if (storagePath) {
    await supabase.storage.from("deal-files").remove([storagePath]);
  }

  const { data: deal, error: dealErr } = await supabase
    .from("deals")
    .select("documents")
    .eq("id", dealId)
    .single();

  if (dealErr || !deal) {
    throw new Error(`Could not fetch deal: ${dealErr?.message}`);
  }

  const existingDocs = Array.isArray(deal.documents) ? (deal.documents as DealDocumentItem[]) : [];
  const updatedDocs = existingDocs.filter((d) => d.id !== docId);

  const { error: updateErr } = await supabase
    .from("deals")
    .update({ documents: updatedDocs as never })
    .eq("id", dealId);

  if (updateErr) {
    throw new Error(`Database update failed: ${updateErr.message}`);
  }
}

/**
 * Fallback mime-type detection based on file extension
 */
function getExtensionFileType(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "dwg":
    case "dxf":
      return "image/vnd.dxf";
    case "rvt":
    case "ifc":
      return "application/x-cad";
    case "pdf":
      return "application/pdf";
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "xlsx":
    case "xls":
      return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    case "csv":
      return "text/csv";
    case "docx":
    case "doc":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case "zip":
    case "7z":
      return "application/zip";
    default:
      return "application/octet-stream";
  }
}
