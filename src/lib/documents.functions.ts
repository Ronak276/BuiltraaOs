import { acceptsDocument, DOCUMENT_TYPES_LABEL, uploadDocumentWithProgress } from "@/lib/document-upload";
import { isCustomerAgreementName } from "@/lib/customer-directory";
import { supabase } from "@/integrations/supabase/client";
import { logDealActivity } from "@/lib/activity-logger";
import { getStoredExtraction, isLegacyUnverifiedExtraction, postExtractedLinesToEstimate, type ExtractedDocumentData } from "@/lib/document-extraction.functions";
import { documentAddressesMatch } from "@/lib/document-posting";

export type ConstructionDocCategory =
  | "Blueprints & Plans"
  | "Permits & Compliance"
  | "Contracts & Legal"
  | "Surveys & Environmental"
  | "Estimates & Invoices"
  | "Appraisals & Valuation"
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
  "Appraisal",
  "Foreman Deliverables",
  "Feasibility & Zoning",
  "ARV & Valuation",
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
 */
export function autoDetectDocumentFolder(filename: string, category?: string): string {
  const name = filename.toLowerCase();
  const ext = filename.split(".").pop()?.toLowerCase() || "";

  // 1. Appraisal routing (Item 8: Appraisal files must route to Appraisal folder)
  if (name.includes("appraisal")) {
    return "Appraisal";
  }

  if (
    name.includes("feasibility") ||
    name.includes("zoning") ||
    name.includes("buildable") ||
    name.includes("land_use")
  ) {
    return "Foreman Deliverables";
  }

  if (
    name.includes("arv") ||
    name.includes("valuation") ||
    name.includes("comp_analysis") ||
    name.includes("after_repair")
  ) {
    return "Foreman Deliverables";
  }

  if (
    name.includes("receipt") ||
    name.includes("paid") ||
    name.includes("payment_proof") ||
    name.includes("voucher") ||
    name.includes("transaction")
  ) {
    return "Paid Bills & Receipts";
  }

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
 * Automatically posts a categorized invoice to the deal's active estimate line items.
 */
export async function autoPostInvoiceToEstimate({
  dealId,
  docItem,
  userId,
}: {
  dealId: string;
  docItem: DealDocumentItem;
  userId: string;
}): Promise<boolean> {
  try {
    const extraction = (docItem as DealDocumentItem & { extracted_data?: ExtractedDocumentData }).extracted_data
      ?? getStoredExtraction(docItem.id);
    if (!extraction || isLegacyUnverifiedExtraction(extraction) || extraction.isRelevant === false
      || extraction.detectedType !== "VENDOR_INVOICE" || extraction.customerAgreement
      || isCustomerAgreementName(docItem.name) || !extraction.propertyAddress
      || !Number.isFinite(extraction.grandTotal) || !extraction.grandTotal || extraction.grandTotal <= 0) return false;

    const { data: deal, error } = await supabase.from("deals").select("address").eq("id", dealId).maybeSingle();
    if (error || !deal?.address || !documentAddressesMatch(deal.address, extraction.propertyAddress)) return false;

    const lines = extraction.items.filter((line) => !line.isExcluded);
    // Strict confidence guard: items with confidence < 75% or needsReview must stay in Review Queue
    const hasLowConfidence = lines.some((line) => typeof line.confidence === "number" && line.confidence < 0.75);
    if (lines.length === 0 || lines.some((line) => line.needsReview) || hasLowConfidence) return false;
    await postExtractedLinesToEstimate({
      dealId,
      docId: docItem.id,
      docName: docItem.name,
      docUrl: docItem.url,
      storagePath: docItem.storage_path,
      vendor: extraction.vendor,
      docNumber: extraction.docNumber,
      docDate: extraction.docDate,
      lines,
      expectedInvoiceTotal: extraction.grandTotal,
    });
    return true;
  } catch (err) {
    console.warn("[autoPostInvoiceToEstimate] Invoice left for review:", err);
    return false;
  }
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
  costCode,
  onProgress,
}: {
  file: File;
  dealId: string;
  category?: ConstructionDocCategory;
  folder?: string;
  costCode?: string;
  onProgress?: (percent: number) => void;
}): Promise<DealDocumentItem> {
  if (!acceptsDocument(file.name)) throw new Error(`Unsupported file type. Accepted: ${DOCUMENT_TYPES_LABEL}.`);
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

  const { data: deal, error: dealErr } = await supabase.from("deals").select("documents").eq("id", dealId).single();
  if (dealErr) throw new Error(`Could not fetch deal: ${dealErr.message}`);
  const existingDocs = Array.isArray(deal.documents) ? (deal.documents as DealDocumentItem[]) : [];
  if (existingDocs.some((doc) => doc.name?.toLowerCase() === file.name.toLowerCase()
    && (doc.size ?? (doc as DealDocumentItem & { size_bytes?: number }).size_bytes) === file.size)) {
    throw new Error(`Duplicate file skipped: "${file.name}".`);
  }

  await uploadDocumentWithProgress("deal-files", storagePath, file, (bytes) =>
    onProgress?.(file.size ? Math.floor(100 * bytes / file.size) : 100),
  );

  // 2. Generate signed download URL (valid for 1 year)
  const { data: signedData } = await supabase.storage
    .from("deal-files")
    .createSignedUrl(storagePath, 60 * 60 * 24 * 365);

  const docItem: DealDocumentItem & { cost_code?: string } = {
    id: `doc_${timestamp}_${Math.random().toString(36).slice(2, 7)}`,
    name: file.name,
    size: file.size,
    type: file.type || "application/octet-stream",
    category,
    folder: resolvedFolder,
    storage_path: storagePath,
    added_at: new Date().toISOString(),
    url: signedData?.signedUrl || undefined,
    ...(costCode ? { cost_code: costCode } : {}),
  };

  const updatedDocs = [docItem, ...existingDocs];

  // 4. Update deal's documents array in database
  const { error: updateErr } = await supabase
    .from("deals")
    .update({
      documents: updatedDocs as never,
    })
    .eq("id", dealId);

  if (updateErr) {
    await supabase.storage.from("deal-files").remove([storagePath]);
    throw new Error(`Database update failed: ${updateErr.message}`);
  }

  // 5. Activity Logging & Auto-posting to Estimate
  const isInvoice =
    category === "Estimates & Invoices" ||
    resolvedFolder === "Bills & Invoices" ||
    /bill|invoice|receipt/i.test(file.name);
  const actor = "Foreman AI";

  await logDealActivity({
    deal_id: dealId,
    actor,
    activity_type: "document_categorized",
    title: isInvoice ? `Foreman categorized invoice "${file.name}"` : `Foreman saved document "${file.name}"`,
    description: isInvoice
      ? `Organized under "${resolvedFolder}" for invoice review.`
      : `Organized under "${resolvedFolder}" in vault.`,
    file_name: file.name,
    file_url: docItem.url,
    storage_path: storagePath,
  });

  if (isInvoice) {
    await autoPostInvoiceToEstimate({ dealId, docItem, userId });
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

export type UploadProjectOption = {
  id: string;
  deal_id?: string | null;
  project_id?: string | null;
  name: string;
  address?: string | null;
  status?: string | null;
  phase?: string | null;
  type: "deal" | "project";
};

export type DocumentUploadPrompt = {
  projects: UploadProjectOption[];
  selected_project_id?: string | null;
  category?: ConstructionDocCategory | null;
};

/**
 * Uploads a document to either a deal vault or a project repository.
 * If the project has an associated deal, attaches it directly to the deal document vault.
 */
export async function uploadDocumentToProjectOrDeal({
  file,
  targetId,
  dealId,
  projectId,
  category = "Other",
  folder,
  costCode,
  onProgress,
}: {
  file: File;
  targetId?: string;
  dealId?: string | null;
  projectId?: string | null;
  category?: ConstructionDocCategory;
  folder?: string;
  costCode?: string;
  onProgress?: (percent: number) => void;
}): Promise<{ docItem: DealDocumentItem; targetType: "deal" | "project"; targetId: string }> {
  if (!acceptsDocument(file.name)) throw new Error(`Unsupported file type. Accepted: ${DOCUMENT_TYPES_LABEL}.`);
  // Check if dealId or targetId refers to a deal
  const resolvedDealId = dealId || targetId;
  if (resolvedDealId) {
    const { data: deal } = await supabase
      .from("deals")
      .select("id")
      .eq("id", resolvedDealId)
      .maybeSingle();

    if (deal) {
      const doc = await uploadDealDocument({
        file,
        dealId: resolvedDealId,
        category,
        folder,
        costCode,
        onProgress,
      });
      return { docItem: doc, targetType: "deal", targetId: resolvedDealId };
    }
  }

  // Check if projectId or targetId refers to a project
  const resolvedProjId = projectId || targetId;
  if (resolvedProjId) {
    const { data: project } = await supabase
      .from("projects")
      .select("id, deal_id, source_deal_id")
      .eq("id", resolvedProjId)
      .maybeSingle();

    if (project?.deal_id || project?.source_deal_id) {
      const targetDeal = project.deal_id || project.source_deal_id;
      const doc = await uploadDealDocument({
        file,
        dealId: targetDeal!,
        category,
        folder,
        costCode,
        onProgress,
      });
      return { docItem: doc, targetType: "deal", targetId: targetDeal! };
    }

    // Standalone project without deal link: save to deal-files bucket under projects/<projectId>/
    const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const timestamp = Date.now();
    const resolvedFolder = folder?.trim() || autoDetectDocumentFolder(file.name, category);
    const path = `projects/${resolvedProjId}/${timestamp}-${cleanName}`;
    if (!project) throw new Error("Choose an accessible project before uploading.");
    const { data: existing, error: listError } = await supabase.storage.from("deal-files")
      .list(`projects/${resolvedProjId}`, { search: cleanName });
    if (listError) throw new Error(listError.message);
    if (existing?.some((item) => item.name.endsWith("-" + cleanName) && item.metadata?.size === file.size)) {
      throw new Error(`Duplicate file skipped: "${file.name}".`);
    }
    await uploadDocumentWithProgress("deal-files", path, file, (bytes) =>
      onProgress?.(file.size ? Math.floor(100 * bytes / file.size) : 100),
    );

    const { data: signed } = await supabase.storage
      .from("deal-files")
      .createSignedUrl(path, 60 * 60 * 24 * 365);

    const docItem: DealDocumentItem & { cost_code?: string } = {
      id: `doc_${timestamp}_${Math.random().toString(36).slice(2, 7)}`,
      name: file.name,
      size: file.size,
      type: file.type || "application/octet-stream",
      category,
      folder: resolvedFolder,
      storage_path: path,
      added_at: new Date().toISOString(),
      url: signed?.signedUrl,
      ...(costCode ? { cost_code: costCode } : {}),
    };

    return { docItem, targetType: "project", targetId: resolvedProjId };
  }

  throw new Error("No target project or deal found to upload the document to.");
}
