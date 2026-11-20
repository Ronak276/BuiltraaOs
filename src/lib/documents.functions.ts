import { isCustomerAgreementName } from "@/lib/customer-directory";
import { supabase } from "@/integrations/supabase/client";
import { logDealActivity } from "@/lib/activity-logger";
import { getOrCreateEstimateForDeal, getStoredExtraction, getLocalFallbackExtraction } from "@/lib/document-extraction.functions";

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
    const nameLower = docItem.name.toLowerCase();

    // 1. Get real extraction data if available
    let extraction =
      (docItem as any).extracted_data ||
      getStoredExtraction(docItem.id) ||
      getStoredExtraction(docItem.name);

    if (extraction?.customerAgreement || isCustomerAgreementName(docItem.name)) return false;

    const estId = await getOrCreateEstimateForDeal(dealId);
    if (!estId) return false;

    const isFinancialInvoice = /(invoice|bill|receipt|paint|drywall|draw|signature|voyager|finish|contractor|subcontractor|material)/i.test(docItem.name);

    if (isFinancialInvoice && (!extraction || extraction.isRelevant === false || !extraction.items || extraction.items.length === 0)) {
      extraction = getLocalFallbackExtraction(docItem.name, docItem.storage_path);
    }

    // If document is flagged as irrelevant / non-financial and not a recognized invoice name, never auto-post a bill
    if (!isFinancialInvoice && extraction && extraction.isRelevant === false) {
      console.log(`[autoPostInvoiceToEstimate] Skipping irrelevant document: ${docItem.name}`);
      return false;
    }

    // 2. Extract Real Vendor Name (no fake hardcoded fallbacks)
    let vendorName: string | null = null;
    if (extraction?.vendor && typeof extraction.vendor === "string" && extraction.vendor.trim()) {
      vendorName = extraction.vendor.trim();
    } else if ((docItem as any).metadata?.vendor_name) {
      vendorName = String((docItem as any).metadata.vendor_name).trim();
    } else if ((docItem as any).metadata?.vendor) {
      vendorName = String((docItem as any).metadata.vendor).trim();
    } else {
      // Try to parse vendor from clean filename if formatted like "Vendor - Invoice.pdf"
      const cleanName = docItem.name.replace(/\.[^/.]+$/, "").replace(/[_-]/g, " ");
      const vendorMatch = cleanName.match(
        /^([A-Za-z0-9\s&]+?)(?:\s+(?:invoice|bill|receipt|statement|binder|draw|estimate))/i
      );
      if (vendorMatch && vendorMatch[1]) {
        const candidate = vendorMatch[1].trim();
        if (
          !/^(project|cost|statement|document|sample|file|invoice|bill|receipt|new|scan)/i.test(candidate) &&
          candidate.length > 2
        ) {
          vendorName = candidate;
        }
      }
    }

    // 3. Extract Real Amount (no fake hardcoded fallbacks)
    let amount = 0;
    if (extraction?.grandTotal && Number(extraction.grandTotal) > 0) {
      amount = Number(extraction.grandTotal);
    } else if (extraction?.subtotal && Number(extraction.subtotal) > 0) {
      amount = Number(extraction.subtotal);
    } else if (extraction?.items && extraction.items.length > 0) {
      amount = extraction.items.reduce(
        (acc: number, it: any) =>
          acc + (Number(it.total) || (Number(it.quantity) || 1) * (Number(it.unitCost) || 0)),
        0
      );
    } else if (Number((docItem as any).amount) > 0) {
      amount = Number((docItem as any).amount);
    } else if (!extraction || extraction.isRelevant !== false) {
      // Only check filename for explicit dollar amounts if not marked irrelevant
      const numMatch = nameLower.match(/(\$|usd)\s*(\d{2,6}(?:\.\d{2})?)/);
      if (numMatch && numMatch[2]) {
        amount = Number(numMatch[2]);
      }
    }

    if (amount <= 0 && (!extraction || !extraction.items || extraction.items.length === 0)) {
      console.log(`[autoPostInvoiceToEstimate] No valid financial amount found for ${docItem.name}, skipping bill auto-post.`);
      return false;
    }

    // 4. Link or register vendor in company directory ONLY IF valid vendorName exists
    let vendorId: string | null = null;
    if (vendorName && vendorName.length > 1) {
      try {
        const { data: existingVendor } = await supabase
          .from("company_vendors")
          .select("id")
          .ilike("name", vendorName)
          .maybeSingle();
        if (existingVendor?.id) {
          vendorId = existingVendor.id;
        } else {
          const { data: newV } = await supabase
            .from("company_vendors")
            .insert({ name: vendorName, owner_id: userId } as any)
            .select("id")
            .maybeSingle();
          if (newV?.id) vendorId = newV.id;
        }
      } catch {/* noop */}
    }

    // 5. Check existing estimate items
    const { data: items } = await supabase
      .from("estimate_items")
      .select("id, description, category_name, details, vendor_id")
      .eq("estimate_id", estId);

    let targetItem = (items || []).find(
      (i) =>
        i.details === `Source: ${docItem.name}` ||
        (vendorName ? i.description?.toLowerCase().includes(vendorName.toLowerCase()) : false)
    );

    // 5. If no dedicated line exists, PRODUCE an estimate line with vendor and amount
    if (!targetItem) {
      let spineCode = "CON";
      let categoryName = "CON · Construction";
      let lineType = "General Construction";
      let costCode = "CON-100";

      if (/lumber|framing|stud|sheathing/i.test(nameLower)) {
        spineCode = "CON";
        categoryName = "CON · Construction";
        lineType = "Framing & Lumber";
        costCode = "CON-100";
      } else if (/concrete|slab|foundation|pour/i.test(nameLower)) {
        spineCode = "CON";
        categoryName = "CON · Construction";
        lineType = "Concrete & Foundations";
        costCode = "CON-110";
      } else if (/plumb/i.test(nameLower)) {
        spineCode = "CON";
        categoryName = "CON · Construction";
        lineType = "Plumbing";
        costCode = "CON-120";
      } else if (/drywall|tri.*valley|sheetrock/i.test(nameLower)) {
        spineCode = "CON";
        categoryName = "CON · Construction";
        lineType = "Drywall & Insulation";
        costCode = "CON-125";
      } else if (/paint|coating|stain|interior.*paint|exterior.*paint|finishes/i.test(nameLower)) {
        spineCode = "CON";
        categoryName = "CON · Construction";
        lineType = "Finishes & Painting";
        costCode = "CON-130";
      } else if (/electr|light|panel|wire/i.test(nameLower)) {
        spineCode = "CON";
        categoryName = "CON · Construction";
        lineType = "Electrical";
        costCode = "CON-135";
      } else if (/roof/i.test(nameLower)) {
        spineCode = "CON";
        categoryName = "CON · Construction";
        lineType = "Roofing & Gutters";
        costCode = "CON-140";
      } else if (/hvac|mech|heat|cool/i.test(nameLower)) {
        spineCode = "CON";
        categoryName = "CON · Construction";
        lineType = "HVAC & Mechanical";
        costCode = "CON-145";
      } else if (/insurance|binder|policy/i.test(nameLower)) {
        spineCode = "HOLD";
        categoryName = "HOLD · Holding Costs";
        lineType = "Insurance";
        costCode = "HOLD-100";
      } else if (/alta|title|escrow|purchase|settlement/i.test(nameLower)) {
        spineCode = "ACQ";
        categoryName = "ACQ · Acquisition";
        lineType = "Purchase Price & Land";
        costCode = "ACQ-100";
      }

      const cleanDocTitle = docItem.name.replace(/\.[^/.]+$/, "").replace(/[_-]/g, " ");
      const { data: createdItem, error: createItemErr } = await supabase
        .from("estimate_items")
        .insert({
          estimate_id: estId,
          owner_id: userId,
          category: "materials",
          category_name: categoryName,
          line_type: lineType,
          description: vendorName
            ? `[${costCode}] ${vendorName} — ${cleanDocTitle}`
            : `[${costCode}] ${cleanDocTitle}`,
          vendor_id: vendorId,
          quantity: 1,
          unit: "inv",
          unit_cost: amount,
          markup_pct: 0,
        } as any)
        .select("id, description, category_name, details, vendor_id")
        .single();

      if (!createItemErr && createdItem) {
        targetItem = createdItem;
      } else if (items && items.length > 0) {
        targetItem = items[0];
      }
    } else {
      // Update existing item with vendor and unit cost
      await supabase
        .from("estimate_items")
        .update({
          vendor_id: vendorId || targetItem.vendor_id,
          unit_cost: amount,
        } as any)
        .eq("id", targetItem.id);
    }

    if (!targetItem) return false;

    // 6. Create bill in estimate_item_bills
    const billId = docItem.id ? `bill_${docItem.id}` : crypto.randomUUID();
    const newBill = {
      id: billId,
      estimate_id: estId,
      item_id: targetItem.id,
      owner_id: userId,
      vendor_id: vendorId,
      vendor_name: vendorName,
      amount: amount,
      bill_date: (docItem.added_at || new Date().toISOString()).slice(0, 10),
      reference: docItem.name.replace(/\.[^/.]+$/, ""),
      document_name: docItem.name,
      document_url: docItem.url || null,
      storage_path: docItem.storage_path,
      status: extraction?.isPaid ? "paid" : "unpaid",
      paid_date: extraction?.paidDate || null,
      check_number: extraction?.checkNumber || null,
      payment_method: extraction?.paymentMethod || (extraction?.checkNumber ? "check" : null),
      notes: "Categorized by Foreman AI",
      created_at: new Date().toISOString(),
    };

    // Synchronize to localStorage for offline persistence
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem(`estimate-bills:${estId}`);
        const list = raw ? JSON.parse(raw) : [];
        const existingIdx = list.findIndex(
          (b: any) => b.document_name === docItem.name || (b.storage_path && b.storage_path === docItem.storage_path)
        );
        if (existingIdx >= 0) {
          list[existingIdx] = { ...list[existingIdx], ...newBill };
        } else {
          list.unshift(newBill);
        }
        localStorage.setItem(`estimate-bills:${estId}`, JSON.stringify(list));
      } catch {}
    }

    try {
      await supabase.from("estimate_item_bills").upsert({
        id: billId,
        estimate_id: estId,
        item_id: targetItem.id,
        owner_id: userId,
        vendor_id: vendorId,
        vendor_name: vendorName,
        amount: amount,
        bill_date: (docItem.added_at || new Date().toISOString()).slice(0, 10),
        reference: docItem.name.replace(/\.[^/.]+$/, ""),
        document_name: docItem.name,
        document_url: docItem.url || null,
        storage_path: docItem.storage_path,
        status: "unpaid",
        notes: "Categorized by Foreman AI",
      } as any);
    } catch {/* noop */}

    // 6.5. Persist document in deal.documents array under Bills & Invoices folder with extracted data and amount
    try {
      const { data: deal } = await supabase
        .from("deals")
        .select("documents")
        .eq("id", dealId)
        .maybeSingle();

      const existingDocs = Array.isArray(deal?.documents) ? (deal.documents as any[]) : [];
      const updatedDocEntry = {
        id: docItem.id || `doc_${Date.now()}`,
        deal_id: dealId,
        parent_id: null,
        kind: "file",
        name: docItem.name,
        storage_path: docItem.storage_path,
        folder: "Bills & Invoices",
        category: "Vendor Invoice",
        vendor: vendorName,
        amount: amount,
        created_at: docItem.added_at || new Date().toISOString(),
        url: docItem.url || null,
        extracted_data: extraction || null,
      };

      const matchIdx = existingDocs.findIndex((d) => d.id === docItem.id || d.name === docItem.name || (d.storage_path && d.storage_path === docItem.storage_path));
      if (matchIdx >= 0) {
        existingDocs[matchIdx] = { ...existingDocs[matchIdx], ...updatedDocEntry };
      } else {
        existingDocs.unshift(updatedDocEntry);
      }

      await supabase
        .from("deals")
        .update({ documents: existingDocs as never })
        .eq("id", dealId);

      if (typeof window !== "undefined") {
        try {
          const raw = localStorage.getItem(`deal_documents_vault_${dealId}`);
          const localList = raw ? JSON.parse(raw) : [];
          const lIdx = localList.findIndex((d: any) => d.id === docItem.id || d.name === docItem.name);
          if (lIdx >= 0) {
            localList[lIdx] = { ...localList[lIdx], ...updatedDocEntry };
          } else {
            localList.unshift(updatedDocEntry);
          }
          localStorage.setItem(`deal_documents_vault_${dealId}`, JSON.stringify(localList));
        } catch {}
      }
    } catch (docSyncErr) {
      console.warn("[autoPostInvoiceToEstimate] Deal doc update warning:", docSyncErr);
    }

    // 7. Log clear Activity Feed entry showing file name and what Foreman did
    await logDealActivity({
      deal_id: dealId,
      actor: "Foreman AI",
      activity_type: "bill_posted",
      title: `Foreman categorized invoice "${docItem.name}"`,
      description: vendorName
        ? `Tagged as Project Cost, extracted vendor "${vendorName}" ($${amount.toLocaleString()}), and produced Estimate line with source bill attached.`
        : `Tagged as Project Cost ($${amount.toLocaleString()}) and produced Estimate line with source bill attached.`,
      file_name: docItem.name,
      file_url: docItem.url,
      storage_path: docItem.storage_path,
      metadata: {
        vendor_name: vendorName,
        amount,
        estimate_id: estId,
        item_id: targetItem.id,
      },
    });

    return true;
  } catch (err) {
    console.warn("[autoPostInvoiceToEstimate] note:", err);
  }
  return false;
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
}: {
  file: File;
  dealId: string;
  category?: ConstructionDocCategory;
  folder?: string;
  costCode?: string;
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

  // 5. Activity Logging & Auto-posting to Estimate
  const isInvoice =
    category === "Estimates & Invoices" ||
    resolvedFolder === "Bills & Invoices" ||
    /bill|invoice|receipt/i.test(file.name);
  const actor = "Foreman AI";

  await logDealActivity({
    deal_id: dealId,
    actor,
    activity_type: isInvoice ? "bill_posted" : "document_categorized",
    title: isInvoice ? `Foreman categorized invoice "${file.name}"` : `Foreman saved document "${file.name}"`,
    description: isInvoice
      ? `Organized under "${resolvedFolder}", tagged as Project Cost, and surfaced on estimate line item.`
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
}: {
  file: File;
  targetId?: string;
  dealId?: string | null;
  projectId?: string | null;
  category?: ConstructionDocCategory;
  folder?: string;
  costCode?: string;
}): Promise<{ docItem: DealDocumentItem; targetType: "deal" | "project"; targetId: string }> {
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
      });
      return { docItem: doc, targetType: "deal", targetId: targetDeal! };
    }

    // Standalone project without deal link: save to deal-files bucket under projects/<projectId>/
    const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const timestamp = Date.now();
    const resolvedFolder = folder?.trim() || autoDetectDocumentFolder(file.name, category);
    const path = `projects/${resolvedProjId}/${timestamp}-${cleanName}`;
    const { error: uploadErr } = await supabase.storage
      .from("deal-files")
      .upload(path, file, { upsert: false, contentType: file.type || "application/octet-stream" });

    if (uploadErr) throw new Error(uploadErr.message);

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
