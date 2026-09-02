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
  folder?: string;
  storage_path: string;
  added_at: string;
  url?: string;
};

export const DEFAULT_DOCUMENT_FOLDERS = [
  "Building Plans",
  "Bills & Invoices",
  "Paid Bills & Receipts",
  "Vendor Quotes & Estimates",
  "Contracts & Legal",
  "Permits & Compliance",
  "Surveys & Environmental",
] as const;

/**
 * Custom folder helper (stored per deal in localStorage with fallback)
 */
export function getDealCustomFolders(dealId: string): string[] {
  try {
    const raw = typeof window !== "undefined" ? localStorage.getItem(`deal_custom_folders_${dealId}`) : null;
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveDealCustomFolders(dealId: string, folders: string[]): void {
  try {
    if (typeof window !== "undefined") {
      localStorage.setItem(`deal_custom_folders_${dealId}`, JSON.stringify(folders));
    }
  } catch {}
}

/**
 * Intelligent folder recognition based on document filename, contents, and type.
 * Examples:
 * - bills -> "Bills & Invoices"
 * - receipt -> "Paid Bills & Receipts"
 * - estimates / quotes -> "Vendor Quotes & Estimates"
 * - plans / blueprints / CAD -> "Building Plans"
 * - contracts -> "Contracts & Legal"
 * - permits -> "Permits & Compliance"
 */
export function autoDetectDocumentFolder(filename: string, category?: string): string {
  const name = filename.toLowerCase();
  const ext = filename.split(".").pop()?.toLowerCase() || "";

  // 1. Receipts / Paid Bills
  if (
    name.includes("receipt") ||
    name.includes("paid") ||
    name.includes("payment_proof") ||
    name.includes("voucher") ||
    name.includes("transaction")
  ) {
    return "Paid Bills & Receipts";
  }

  // 2. Bills / Invoices / Multi-trade invoices
  if (
    name.includes("bill") ||
    name.includes("invoice") ||
    name.includes("charge") ||
    name.includes("statement") ||
    name.includes("lumber") ||
    name.includes("trade") ||
    name.includes("material_cost")
  ) {
    return "Bills & Invoices";
  }

  // 3. Estimates / Vendor Quotes / Proposals
  if (
    name.includes("quote") ||
    name.includes("estimate") ||
    name.includes("proposal") ||
    name.includes("bid") ||
    name.includes("takeoff") ||
    name.includes("pricing") ||
    ext === "xlsx" ||
    ext === "xls"
  ) {
    return "Vendor Quotes & Estimates";
  }

  // 4. Plans / Blueprints / CAD / BIM
  if (
    ext === "dwg" ||
    ext === "dxf" ||
    ext === "rvt" ||
    ext === "ifc" ||
    name.includes("plan") ||
    name.includes("blueprint") ||
    name.includes("drawing") ||
    name.includes("architectural") ||
    name.includes("elevation") ||
    name.includes("section") ||
    name.includes("layout") ||
    name.includes("floorplan") ||
    name.includes("schematic")
  ) {
    return "Building Plans";
  }

  // 5. Contracts & Legal
  if (
    name.includes("contract") ||
    name.includes("agreement") ||
    name.includes("nda") ||
    name.includes("subcontractor") ||
    name.includes("client_agreement") ||
    name.includes("terms") ||
    name.includes("lease") ||
    name.includes("deed") ||
    name.includes("title")
  ) {
    return "Contracts & Legal";
  }

  // 6. Permits & Compliance
  if (
    name.includes("permit") ||
    name.includes("compliance") ||
    name.includes("inspection") ||
    name.includes("approval") ||
    name.includes("variance") ||
    name.includes("zoning") ||
    name.includes("certificate_of_occupancy") ||
    name.includes("co_")
  ) {
    return "Permits & Compliance";
  }

  // 7. Surveys & Environmental
  if (
    name.includes("survey") ||
    name.includes("geotech") ||
    name.includes("soil") ||
    name.includes("environmental") ||
    name.includes("topo") ||
    name.includes("boundary") ||
    name.includes("plat")
  ) {
    return "Surveys & Environmental";
  }

  // Category fallback
  if (category) {
    if (category === "Blueprints & Plans") return "Building Plans";
    if (category === "Permits & Compliance") return "Permits & Compliance";
    if (category === "Contracts & Legal") return "Contracts & Legal";
    if (category === "Surveys & Environmental") return "Surveys & Environmental";
    if (category === "Estimates & Invoices") return "Bills & Invoices";
  }

  return "General Documents";
}

/**
 * Uploads any construction file format to Supabase Storage (deal-files bucket)
 * and appends document metadata to the target deal's `documents` JSON column with folder tag.
 */
export async function uploadDealDocument({
  file,
  dealId,
  category = "Other",
  folder,
}: {
  file: File;
  dealId: string;
  category?: ConstructionDocCategory;
  folder?: string;
}): Promise<DealDocumentItem> {
  const { data: userData, error: authErr } = await supabase.auth.getUser();
  if (authErr || !userData?.user) {
    throw new Error("You must be logged in to upload documents.");
  }

  const resolvedFolder = folder?.trim() || autoDetectDocumentFolder(file.name, category);
  const userId = userData.user.id;
  const sanitizedName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const timestamp = Date.now();
  const folderSlug = resolvedFolder.toLowerCase().replace(/[^a-z0-9]/g, "_");
  const storagePath = `${userId}/${dealId}/${folderSlug}/${timestamp}-${sanitizedName}`;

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
    folder: resolvedFolder,
    storage_path: storagePath,
    added_at: new Date().toISOString(),
    url: signedData?.signedUrl || undefined,
  };

  // 3. Fetch existing deal documents (safely selecting ONLY the documents JSON column)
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

  // 4. Update deal's documents array in database
  const { error: updateErr } = await supabase
    .from("deals")
    .update({
      documents: updatedDocs as never,
    })
    .eq("id", dealId);

  if (updateErr) {
    throw new Error(`Database update failed: ${updateErr.message}`);
  }

  return docItem;
}

/**
 * Creates a custom folder in the deal vault
 */
export async function createDealCustomFolder({
  dealId,
  folderName,
}: {
  dealId: string;
  folderName: string;
}): Promise<void> {
  const trimmed = folderName.trim();
  if (!trimmed) throw new Error("Folder name cannot be empty.");

  const existing = getDealCustomFolders(dealId);
  if (!existing.includes(trimmed)) {
    saveDealCustomFolders(dealId, [...existing, trimmed]);
  }
}

/**
 * Deletes a custom folder
 */
export async function deleteDealCustomFolder({
  dealId,
  folderName,
}: {
  dealId: string;
  folderName: string;
}): Promise<void> {
  const existing = getDealCustomFolders(dealId);
  saveDealCustomFolders(
    dealId,
    existing.filter((f) => f !== folderName)
  );

  const { data: deal } = await supabase
    .from("deals")
    .select("documents")
    .eq("id", dealId)
    .single();

  if (deal) {
    const existingDocs = Array.isArray(deal.documents) ? (deal.documents as DealDocumentItem[]) : [];
    const updatedDocs = existingDocs.map((d) => (d.folder === folderName ? { ...d, folder: undefined } : d));
    await supabase.from("deals").update({ documents: updatedDocs as never }).eq("id", dealId);
  }
}

/**
 * Moves a document into a target folder
 */
export async function moveDealDocumentToFolder({
  dealId,
  docId,
  targetFolder,
}: {
  dealId: string;
  docId: string;
  targetFolder?: string;
}): Promise<void> {
  const { data: deal, error: dealErr } = await supabase
    .from("deals")
    .select("documents")
    .eq("id", dealId)
    .single();

  if (dealErr || !deal) throw new Error(`Could not fetch property: ${dealErr?.message}`);

  const existingDocs = Array.isArray(deal.documents) ? (deal.documents as DealDocumentItem[]) : [];
  const updatedDocs = existingDocs.map((d) => (d.id === docId ? { ...d, folder: targetFolder || undefined } : d));

  const { error: updateErr } = await supabase
    .from("deals")
    .update({ documents: updatedDocs as never })
    .eq("id", dealId);

  if (updateErr) throw new Error(`Could not move document: ${updateErr.message}`);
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
