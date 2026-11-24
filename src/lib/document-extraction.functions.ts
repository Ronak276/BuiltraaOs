import { documentPostingKey, stableDocumentRowId } from "@/lib/document-posting";
import { logDealActivity } from "@/lib/activity-logger";
import { isFundingNoticeName, type FundingNotice } from "@/lib/funding-notice";
import { isCustomerAgreementName } from "@/lib/customer-directory";
import { supabase } from "@/integrations/supabase/client";
import { SpineCategory, CSI_COST_CODES, getSpineCategory } from "./cost-categories";

export type ExtractedFinancialLine = {
  id: string;
  description: string;
  costCode: string;
  categoryName: string;
  spineCategory?: SpineCategory;
  subcategory?: string;
  quantity: number;
  unit: string;
  unitCost: number | null;
  total: number | null;
  confidence?: number;
  needsReview?: boolean;
  isExcluded?: boolean;
  isOffset?: boolean;
  auditNote?: string | null;
  ruleMatched?: string;
  pageNum?: number;
  targetEstimateItemId?: string | null;
  attachAsBill?: boolean;
};

export type ExtractedDocumentData = {
  fundingNotice?: FundingNotice;
  customerAgreement?: { name: string; email: string };
  isRelevant?: boolean;
  irrelevanceReason?: string | null;
  detectedType?: string;
  vendor: string | null;
  propertyAddress?: string | null;
  docDate: string | null;
  docNumber: string | null;
  taxPct?: number | null;
  taxAmount?: number | null;
  subtotal: number | null;
  discount?: number | null;
  freight?: number | null;
  grandTotal: number | null;
  blueprintSpecs?: {
    is_blueprint?: boolean;
    project_name?: string;
    sheet_number?: string;
    bedrooms?: number;
    bathrooms?: number;
    garage_spaces?: number;
    living_sf?: number;
    rooms?: string[];
  } | null;
  contractSpecs?: {
    document_type?: string;
    parties?: string[];
    contract_value?: number | null;
    effective_date?: string | null;
    expiration_date?: string | null;
    permit_status?: string | null;
    key_terms?: string[];
  } | null;
  customFields?: Array<{ key: string; value: string }>;
  items: ExtractedFinancialLine[];
  source?: string;
};

export { CSI_COST_CODES };

import { detectDocumentType } from "./document-rules-engine";

export function isLegacyUnverifiedExtraction(data: ExtractedDocumentData): boolean {
  return data.source === "buildos-rules-engine-client"
    || data.source === "buildos-document-rules-engine"
    || data.source === "buildos-local-pdf-parser";
}

export function getLocalFallbackExtraction(docName: string, storagePath?: string): ExtractedDocumentData {
  return {
    detectedType: detectDocumentType(docName || storagePath || ""),
    isRelevant: false,
    irrelevanceReason: "No invoice amount could be verified. Check the original document and enter the amount manually.",
    items: [],
    vendor: null,
    docDate: null,
    docNumber: null,
    subtotal: null,
    discount: null,
    freight: null,
    grandTotal: null,
  };
}

const STORAGE_KEY_EXTRACTIONS = "buildos_document_extractions_verified_v2";

/**
 * Retrieve cached extraction data by document ID or filename.
 */
export function getStoredExtraction(docIdOrName?: string | null): ExtractedDocumentData | null {
  if (!docIdOrName) return null;
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const raw = localStorage.getItem(`${STORAGE_KEY_EXTRACTIONS}_${docIdOrName}`);
      if (raw) return JSON.parse(raw);
      const mapRaw = localStorage.getItem(STORAGE_KEY_EXTRACTIONS);
      if (mapRaw) {
        const map = JSON.parse(mapRaw);
        if (map[docIdOrName]) return map[docIdOrName];
      }
    }
  } catch (e) {
    console.warn("Failed to read stored extraction:", e);
  }
  return null;
}

/**
 * Save extraction data to persistent cache for instant loading.
 */
export function saveStoredExtraction(
  docIdOrName: string,
  data: ExtractedDocumentData,
  secondaryKey?: string | null
): void {
  if (!docIdOrName || isLegacyUnverifiedExtraction(data)) return;
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      localStorage.setItem(`${STORAGE_KEY_EXTRACTIONS}_${docIdOrName}`, JSON.stringify(data));
      if (secondaryKey) {
        localStorage.setItem(`${STORAGE_KEY_EXTRACTIONS}_${secondaryKey}`, JSON.stringify(data));
      }
      const mapRaw = localStorage.getItem(STORAGE_KEY_EXTRACTIONS);
      const map = mapRaw ? JSON.parse(mapRaw) : {};
      map[docIdOrName] = data;
      if (secondaryKey) map[secondaryKey] = data;
      localStorage.setItem(STORAGE_KEY_EXTRACTIONS, JSON.stringify(map));
    }
  } catch (e) {
    console.warn("Failed to save stored extraction:", e);
  }
}

/**
 * Calls Document Extraction Endpoint to parse metadata + line items + 6-spine classification.
 */
export async function extractDocumentDataWithGeminiPro({
  docName,
  docCategory = "Other",
  docId,
  docUrl,
  storagePath,
}: {
  docName: string;
  docCategory?: string;
  docId?: string;
  docUrl?: string;
  storagePath?: string;
}): Promise<ExtractedDocumentData> {
  let result: ExtractedDocumentData | null = null;
  try {
    const sessionRes = await supabase.auth.getSession();
    const token = sessionRes.data?.session?.access_token;
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const res = await fetch("/api/extract-document", {
      method: "POST",
      headers,
      body: JSON.stringify({
        storage_path: storagePath,
        doc_name: docName,
        doc_url: docUrl,
      }),
    });

    if (res.ok) {
      const data = await res.json();
      if (data.detectedType === "FUNDING_NOTICE") {
        result = {
          detectedType: "FUNDING_NOTICE", isRelevant: false, items: [], vendor: null,
          docDate: null, docNumber: null, subtotal: null, discount: null, freight: null, grandTotal: null,
          fundingNotice: data.fundingNotice ?? { drawNumber: null, amount: null, date: null, reference: null },
        };
      } else if (data.detectedType === "CLIENT_AGREEMENT") {
        result = {
          detectedType: "CLIENT_AGREEMENT", isRelevant: false, items: [],
          vendor: null, docDate: null, docNumber: null, subtotal: null, discount: null, freight: null, grandTotal: null,
          customerAgreement: data.customerAgreement ?? { name: "", email: "" },
        };
      } else if (data.isRelevant === false) {
        const isFinancialName = (docName || storagePath || "").toLowerCase().match(/(invoice|bill|receipt|paint|drywall|draw|alta|settlement|closing|tax|lender|statement|hardware|supply)/i);
        if (isFinancialName) {
          result = getLocalFallbackExtraction(docName, storagePath);
        } else {
          result = {
            isRelevant: false,
            irrelevanceReason: data.irrelevanceReason ?? "This document does not contain recognizable financial data (invoices, settlements, tax bills, etc.).",
            detectedType: data.detectedType ?? null,
            vendor: data.vendor ?? null,
            docDate: data.docDate ?? null,
            docNumber: data.docNumber ?? null,
            taxPct: null,
            taxAmount: null,
            subtotal: null,
            discount: null,
            freight: null,
            grandTotal: null,
            blueprintSpecs: null,
            contractSpecs: null,
            customFields: [],
            items: [],
            source: data.source || "server",
          };
        }
      } else if (Array.isArray(data.items) && data.items.length > 0) {
        result = {
          isRelevant: true,
          irrelevanceReason: null,
          detectedType: data.detectedType ?? null,
          vendor: data.vendor ?? null,
          propertyAddress: data.propertyAddress ?? data.property_address ?? null,
          docDate: data.docDate ?? null,
          docNumber: data.docNumber ?? null,
          taxPct: typeof data.taxPct === "number" ? data.taxPct : null,
          taxAmount: typeof data.taxAmount === "number" ? data.taxAmount : null,
          subtotal: typeof data.subtotal === "number" ? data.subtotal : null,
          discount: typeof data.discount === "number" ? data.discount : null,
          freight: typeof data.freight === "number" ? data.freight : null,
          grandTotal: typeof data.grandTotal === "number" ? data.grandTotal : null,
          blueprintSpecs: data.blueprintSpecs ?? null,
          contractSpecs: data.contractSpecs ?? null,
          customFields: Array.isArray(data.customFields) ? data.customFields : [],
          items: data.items,
          source: data.source,
        };
      }
    }
  } catch (err) {
    console.warn("[document-extraction] Document fetch warning, running client fallback:", err);
  }

  // Resilient fallback extraction if backend was not reachable or had no items or returned false irrelevant for financial doc
  const isLikelyFinancial = (docName || storagePath || "").toLowerCase().match(/(invoice|bill|receipt|paint|drywall|draw|signature|voyager|finish|supply|contractor)/i);
  if (!result?.fundingNotice && isFundingNoticeName(docName)) {
    result = {
      detectedType: "FUNDING_NOTICE", isRelevant: false, items: [], vendor: null,
      docDate: null, docNumber: null, subtotal: null, discount: null, freight: null, grandTotal: null,
      fundingNotice: { drawNumber: null, amount: null, date: null, reference: null },
    };
  }
  if (!result?.fundingNotice && !result?.customerAgreement && isCustomerAgreementName(docName)) {
    result = {
      detectedType: "CLIENT_AGREEMENT", isRelevant: false, items: [],
      vendor: null, docDate: null, docNumber: null, subtotal: null, discount: null, freight: null, grandTotal: null,
      customerAgreement: { name: "", email: "" },
    };
  }
  if (!result || (!result.fundingNotice && !result.customerAgreement && isLikelyFinancial && (result.isRelevant === false || !result.items || result.items.length === 0))) {
    result = getLocalFallbackExtraction(docName, storagePath);
  }

  // Automatically cache extraction under docId and docName
  if (docId) {
    saveStoredExtraction(docId, result, storagePath);
  } else if (docName) {
    saveStoredExtraction(docName, result);
  }

  return result;
}

/**
 * Compatibility wrapper for extracting financial lines from document.
 */
export async function extractFinancialLinesFromDocument(args: {
  docName: string;
  docCategory?: string;
  docId?: string;
  docUrl?: string;
  storagePath?: string;
}): Promise<ExtractedFinancialLine[]> {
  const result = await extractDocumentDataWithGeminiPro(args);
  return result.items;
}

/**
 * Finds or creates an estimate record for a deal.
 */
export async function getOrCreateEstimateForDeal(dealId: string): Promise<string> {
  const { data: existing } = await supabase
    .from("estimates")
    .select("id")
    .eq("deal_id", dealId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing?.id) return existing.id;

  const { data: deal } = await supabase
    .from("deals")
    .select("id, address, owner_id")
    .eq("id", dealId)
    .maybeSingle();

  const title = deal?.address ? `Estimate — ${deal.address}` : `Estimate #${dealId.slice(0, 8)}`;
  const currentUser = (await supabase.auth.getUser()).data.user;
  const userId = deal?.owner_id || currentUser?.id;

  if (!userId) {
    throw new Error("Could not determine user ID for estimate creation");
  }

  const { data: newEst, error: createErr } = await supabase
    .from("estimates")
    .insert({
      deal_id: dealId,
      owner_id: userId,
      name: title,
      estimate_type: "spine",
    } as any)
    .select("id")
    .single();

  if (createErr || !newEst) {
    throw new Error(`Failed to create estimate: ${createErr?.message}`);
  }

  return newEst.id;
}

/**
 * Posts confirmed line items to project actuals table (project_cost_items) with live source storage link.
 */
export async function postExtractedLinesToProjectActuals({
  projectId,
  dealId,
  estimateId,
  docId,
  docName,
  storagePath,
  vendor,
  invoiceNumber,
  docDate,
  lines,
  expectedInvoiceTotal,
}: {
  projectId: string;
  dealId?: string | null;
  estimateId?: string | null;
  docId?: string;
  docName: string;
  storagePath?: string;
  vendor?: string | null;
  invoiceNumber?: string | null;
  docDate?: string | null;
  lines: ExtractedFinancialLine[];
  expectedInvoiceTotal?: number;
}): Promise<{ postedCount: number; excludedCount: number }> {
  const { data: user } = await supabase.auth.getUser();
  const userId = user?.user?.id;
  if (!userId) throw new Error("Must be logged in to post actuals");

  // Helper to parse numbers safely
  const cleanNumber = (v: unknown): number | null => {
    if (typeof v === "number" && !isNaN(v)) return v;
    if (typeof v === "string") {
      const cleaned = v.replace(/[^0-9.-]/g, "");
      const n = parseFloat(cleaned);
      return isNaN(n) ? null : n;
    }
    return null;
  };

  const postingKey = documentPostingKey(docName, storagePath, vendor, invoiceNumber);
  if (docName) {
    let existing = supabase.from("project_cost_items" as any).select("id").eq("project_id", projectId);
    if (vendor?.trim() && invoiceNumber?.trim()) {
      existing = existing.eq("vendor", vendor.trim()).eq("invoice_number", invoiceNumber.trim());
    } else {
      existing = storagePath ? existing.eq("source_storage_path", storagePath) : existing.eq("source_doc_name", docName);
    }
    const duplicates = await existing.limit(1);
    if (duplicates.error) throw new Error(duplicates.error.message);
    if (duplicates.data?.length) throw new Error("This document has already been posted to Project Actuals.");
  }

  let postedCount = 0;
  let excludedCount = 0;

  const rowsToInsert = await Promise.all(lines.map(async (l, index) => {
    const qty = cleanNumber(l.quantity) ?? 1;
    let unitCost = cleanNumber(l.unitCost);
    const total = cleanNumber(l.total) ?? (qty * (unitCost || 0));

    if (unitCost === null && total !== null && qty > 0) {
      unitCost = Math.round((total / qty) * 100) / 100;
    }

    const isExcluded = l.isExcluded === true;
    if (isExcluded) excludedCount++;
    else postedCount++;

    return {
      id: await stableDocumentRowId(projectId, postingKey, "actual", index),
      project_id: projectId,
      deal_id: dealId || null,
      estimate_id: estimateId || null,
      owner_id: userId,
      spine_category: l.spineCategory || "CON",
      subcategory: l.subcategory || l.categoryName || "General Construction",
      cost_code: l.costCode || null,
      description: l.description,
      vendor: vendor || null,
      invoice_number: invoiceNumber || null,
      doc_date: docDate || new Date().toISOString().slice(0, 10),
      quantity: qty,
      unit: l.unit || "ea",
      unit_cost: unitCost ?? 0,
      amount: total,
      source_type: "extracted",
      source_doc_name: docName,
      source_doc_id: docId || null,
      source_storage_path: storagePath || null,
      confidence_score: l.confidence ?? 0.9,
      needs_review: l.needsReview === true,
      audit_note:
        l.auditNote ||
        (l.needsReview
          ? `AI Review Required (${Math.round((l.confidence ?? 0.72) * 100)}% confidence): Extracted from ${docName} and queued for review`
          : `AI Auto-Verified (${Math.round((l.confidence ?? 0.95) * 100)}% confidence): Extracted from ${docName} and mapped to ${l.spineCategory || "CON"} · ${l.subcategory || "General"}`),
      is_excluded: isExcluded,
    };
  }));

  if (expectedInvoiceTotal !== undefined) {
    const cents = rowsToInsert.filter((row) => !row.is_excluded).reduce((sum, row) => sum + Math.round(row.amount * 100), 0);
    if (!Number.isFinite(expectedInvoiceTotal) || expectedInvoiceTotal <= 0 || cents !== Math.round(expectedInvoiceTotal * 100)) {
      throw new Error("The posted lines must add up to the invoice total.");
    }
  }

  if (rowsToInsert.length > 0) {
    const { error } = await supabase.from("project_cost_items" as any).insert(rowsToInsert);
    if (error) {
      console.error("[postExtractedLinesToProjectActuals] Error:", error);
      throw new Error(`Failed to post project actuals: ${error.message}`);
    }
  }

  return { postedCount, excludedCount };
}

async function ensureInvoiceIsNotPosted(
  estimateId: string, docName: string, storagePath?: string | null, vendor?: string | null, reference?: string | null,
) {
  const key = documentPostingKey(docName, storagePath, vendor, reference);
  const { data, error } = await supabase.from("estimate_item_bills")
    .select("notes, vendor_name, reference, status").eq("estimate_id", estimateId);
  if (error) throw new Error(error.message);
  const duplicate = (data ?? []).some((bill) => {
    if (bill.status?.toLowerCase() === "void") return false;
    let metadata: { document_name?: string; storage_path?: string; posting_key?: string } = {};
    try { metadata = JSON.parse(bill.notes ?? "{}") ?? {}; } catch {}
    if (metadata.posting_key === key || (storagePath && metadata.storage_path === storagePath)) return true;
    if (vendor && reference && bill.vendor_name && bill.reference) {
      if (documentPostingKey("", null, bill.vendor_name, bill.reference) === key) return true;
    }
    return !!metadata.document_name && !metadata.storage_path
      && metadata.document_name.toLowerCase() === docName.toLowerCase();
  });
  if (duplicate) throw new Error("This invoice has already been posted to the estimate.");
  return key;
}

/**
 * Posts extracted financial lines directly to the estimate_items table and attaches source bills inline.
 */
export async function postExtractedLinesToEstimate({
  dealId,
  docId,
  docName,
  docUrl,
  storagePath,
  vendor,
  docNumber,
  docDate,
  lines,
  taxPct,
  expectedInvoiceTotal,
}: {
  dealId: string;
  docId?: string;
  docName: string;
  docUrl?: string;
  storagePath?: string;
  vendor?: string | null;
  docNumber?: string | null;
  docDate?: string | null;
  lines: ExtractedFinancialLine[];
  taxPct?: number | null;
  expectedInvoiceTotal?: number;
}): Promise<{ estimateId: string; postedCount: number; attachedBillsCount: number }> {
  const cleanNumber = (v: unknown): number | null => {
    if (typeof v === "number" && !isNaN(v)) return v;
    if (typeof v === "string") {
      const cleaned = v.replace(/[^0-9.-]/g, "");
      const n = parseFloat(cleaned);
      return isNaN(n) ? null : n;
    }
    return null;
  };

  const isSalesTaxLine = (l: ExtractedFinancialLine) => {
    const desc = (l.description || "").toLowerCase();
    const isPropertyOrTransferTax =
      l.spineCategory === "HOLD" ||
      l.spineCategory === "ACQ" ||
      l.costCode === "HOLD-500" ||
      l.costCode === "ACQ-120" ||
      /\b(property\s*tax|ad\s*valorem|real\s*estate\s*tax|transfer\s*tax|stamp\s*tax|intangible\s*tax|proration)\b/.test(
        desc,
      );
    if (isPropertyOrTransferTax) return false;
    return /\b(sales\s*tax|vat)\b/.test(desc) || /^tax$/.test(desc.trim());
  };

  const filteredLines = lines.filter((l) => {
    return !l.isExcluded && (expectedInvoiceTotal !== undefined || !isSalesTaxLine(l));
  });

  if (expectedInvoiceTotal !== undefined) {
    const cents = filteredLines.reduce((sum, line) => sum + Math.round(100 * (
      cleanNumber(line.total) ?? ((cleanNumber(line.quantity) ?? 1) * (cleanNumber(line.unitCost) ?? 0))
    )), 0);
    if (filteredLines.some((line) => line.attachAsBill === false)
      || !Number.isFinite(expectedInvoiceTotal) || expectedInvoiceTotal <= 0
      || cents !== Math.round(expectedInvoiceTotal * 100)) {
      throw new Error("Bill line amounts must add up to the invoice total. Adjust the line amounts or attach the full invoice to one line.");
    }
  }

  if (!filteredLines.length) throw new Error("Select at least one valid line to post.");
  const { data: user } = await supabase.auth.getUser();
  const userId = user?.user?.id;
  if (!userId) throw new Error("Sign in again to post this document.");
  const estimateId = await getOrCreateEstimateForDeal(dealId);
  const postingKey = await ensureInvoiceIsNotPosted(estimateId, docName, storagePath, vendor, docNumber);
  let vendorId: string | null = null;
  if (vendor?.trim()) {
    const { data: matches } = await supabase.from("company_vendors")
      .select("id, name").ilike("name", vendor.trim()).limit(20);
    const normalizedVendor = vendor.trim().toLowerCase();
    vendorId = matches?.find((candidate) => candidate.name.trim().toLowerCase() === normalizedVendor)?.id ?? null;
  }

  // Separate lines into those targeting existing estimate items vs new estimate items
  const existingTargetLines = filteredLines.filter(
    (l) => l.targetEstimateItemId && l.targetEstimateItemId !== "NEW"
  );
  const newTargetLines = filteredLines.filter(
    (l) => !l.targetEstimateItemId || l.targetEstimateItemId === "NEW"
  );

  const selectedIds = [...new Set(existingTargetLines.map((line) => line.targetEstimateItemId as string))];
  if (selectedIds.length) {
    const { data, error } = await supabase.from("estimate_items").select("id")
      .eq("estimate_id", estimateId).in("id", selectedIds);
    if (error) throw new Error(error.message);
    if (data?.length !== selectedIds.length) throw new Error("Choose lines from the destination estimate before posting.");
  }

  const billsToCreate: any[] = [];
  let attachedBillsCount = 0;

  // 1. Process lines that target EXISTING estimate items
  for (const [index, l] of existingTargetLines.entries()) {
    const qty = cleanNumber(l.quantity) ?? 1;
    let unitCost = cleanNumber(l.unitCost);
    const total = cleanNumber(l.total) ?? ((unitCost ?? 0) * qty);

    if (vendorId) {
      const { error: itemVendorError } = await supabase
        .from("estimate_items")
        .update({ vendor_id: vendorId } as never)
        .eq("id", l.targetEstimateItemId as string)
        .eq("estimate_id", estimateId);
      if (itemVendorError) throw new Error(`Could not assign the bill vendor to its estimate line: ${itemVendorError.message}`);
    }

    if (l.attachAsBill !== false) {
      const bill = {
        id: await stableDocumentRowId(estimateId, postingKey, "bill", index),
        estimate_id: estimateId,
        item_id: l.targetEstimateItemId as string,
        owner_id: userId,
        vendor_id: vendorId,
        vendor_name: vendor || null,
        reference: docNumber || (docName ? docName.replace(/\.[^/.]+$/, "") : "Invoice"),
        amount: total,
        bill_date: docDate || new Date().toISOString().slice(0, 10),
        status: "unpaid",
        notes: JSON.stringify({
          notes: "Foreman extracted from " + (docName || "invoice"),
          document_name: docName,
          document_url: docUrl || null,
          storage_path: storagePath || null,
          posting_key: postingKey,
        }),
        created_at: new Date().toISOString(),
      };
      billsToCreate.push(bill);
      attachedBillsCount++;
    }

    // Existing line matched - bill will link directly to l.targetEstimateItemId
  }

  // 2. Process lines that create NEW estimate items
  if (newTargetLines.length > 0) {
    const newItemsPayload = await Promise.all(newTargetLines.map(async (l, index) => {
      const enteredQuantity = cleanNumber(l.quantity) ?? 1;
      const total = cleanNumber(l.total);
      const qty = total !== null && enteredQuantity === 0 ? 1 : enteredQuantity;
      const unitCost = total !== null ? total / qty : cleanNumber(l.unitCost);

      const spineCode = l.spineCategory || "CON";
      const spineCat = getSpineCategory(spineCode);
      const spineLabel = `${spineCat.code} · ${spineCat.name}`;
      const subcatLabel = l.subcategory || l.categoryName || spineCat.subcategories[0]?.name || "General";

      return {
        id: await stableDocumentRowId(estimateId, postingKey, "line", index),
        estimate_id: estimateId,
        owner_id: userId,
        category: "materials" as const,
        category_name: spineLabel,
        line_type: subcatLabel,
        description: l.costCode ? `[${l.costCode}] ${l.description}` : l.description,
        quantity: qty,
        unit: l.unit || "ea",
        unit_cost: unitCost ?? 0,
        markup_pct: 0,
        vendor_id: vendorId,
      };
    }));

    const { data: createdRows, error } = await supabase.from("estimate_items")
      .upsert(newItemsPayload, { onConflict: "id", ignoreDuplicates: true }).select("id");

    if (error) {
      throw new Error(`Failed to post line items: ${error.message}`);
    }

    if (newItemsPayload.length > 0) {
      const unbilledLines = newItemsPayload.flatMap((item, index) =>
        newTargetLines[index].attachAsBill === false && createdRows?.some((created) => created.id === item.id)
          ? [{
              item_id: newItemsPayload[index].id,
              description: item.description,
              amount: item.quantity * item.unit_cost,
            }]
          : [],
      );
      if (unbilledLines.length > 0 && createdRows?.length) {
        await logDealActivity({
          deal_id: dealId,
          activity_type: "estimate_created",
          title: `Posted estimate lines from "${docName}"`,
          description: unbilledLines.map((line) =>
            `${line.description}: ${line.amount.toLocaleString("en-US", { style: "currency", currency: "USD" })}`,
          ).join("\n"),
          file_name: docName,
          file_url: docUrl,
          storage_path: storagePath,
          metadata: { estimate_id: estimateId, lines: unbilledLines },
        });
      }
      for (const [i, l] of newTargetLines.entries()) {
        if (l.attachAsBill === false) continue;
        const createdId = newItemsPayload[i].id;
        const qty = cleanNumber(l.quantity) ?? 1;
        const unitCost = cleanNumber(l.unitCost) ?? 0;
        const total = cleanNumber(l.total) ?? (unitCost * qty);

        const bill = {
          id: await stableDocumentRowId(estimateId, postingKey, "bill", existingTargetLines.length + i),
          estimate_id: estimateId,
          item_id: createdId,
          owner_id: userId,
          vendor_id: vendorId,
          vendor_name: vendor || null,
          reference: docNumber || (docName ? docName.replace(/\.[^/.]+$/, "") : "Invoice"),
          amount: total,
          bill_date: docDate || new Date().toISOString().slice(0, 10),
          status: "unpaid",
          notes: JSON.stringify({
            notes: "Foreman extracted from " + (docName || "invoice"),
            document_name: docName,
            document_url: docUrl || null,
            storage_path: storagePath || null,
            posting_key: postingKey,
          }),
          created_at: new Date().toISOString(),
        };
        billsToCreate.push(bill);
        attachedBillsCount++;
      }
    }
  }

  // 3. Persist all inline attached bills to estimate_item_bills & localStorage
  if (billsToCreate.length > 0) {
    const { error } = await supabase.from("estimate_item_bills").insert(billsToCreate as any);
    if (error) throw new Error(`Estimate lines were added, but their bills could not be saved: ${error.message}`);
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem(`estimate-bills:${estimateId}`);
        const list = raw ? JSON.parse(raw) : [];
        list.unshift(...billsToCreate);
        localStorage.setItem(`estimate-bills:${estimateId}`, JSON.stringify(list));
      } catch (e) {
        console.warn("[postExtractedLinesToEstimate] localStorage mirror warning:", e);
      }
    }
  }

  const finalTaxPct = expectedInvoiceTotal === undefined ? taxPct : null;
  if (finalTaxPct != null) {
    await supabase
      .from("estimates")
      .update({ tax_pct: finalTaxPct } as any)
      .eq("id", estimateId);
  }

  // 4. Ensure document is preserved in the deal's Document Vault
  if (dealId && docName) {
    try {
      const { data: deal } = await supabase
        .from("deals")
        .select("documents")
        .eq("id", dealId)
        .maybeSingle();

      const existingDocs = Array.isArray(deal?.documents) ? (deal.documents as any[]) : [];
      const hasMatch = existingDocs.some(
        (d: any) =>
          d.id === docId ||
          d.name === docName ||
          (storagePath && (d.storage_path === storagePath || d.path === storagePath))
      );

      const docRecord = {
        id: docId || `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        deal_id: dealId,
        parent_id: null,
        kind: "file",
        name: docName,
        storage_path: storagePath || null,
        mime_type: "application/pdf",
        size_bytes: null,
        created_at: new Date().toISOString(),
        url: docUrl || null,
        extracted_data: {
          isRelevant: true,
          vendor,
          docNumber,
          docDate,
          items: lines,
        },
      };

      if (!hasMatch) {
        const nextDocs = [docRecord, ...existingDocs];
        await supabase
          .from("deals")
          .update({ documents: nextDocs as never })
          .eq("id", dealId);
      } else {
        const nextDocs = existingDocs.map((d: any) =>
          d.id === docId || d.name === docName || (storagePath && (d.storage_path === storagePath || d.path === storagePath))
            ? { ...d, ...docRecord, folder: "Bills & Invoices", category: "Vendor Invoice" }
            : d
        );
        await supabase
          .from("deals")
          .update({ documents: nextDocs as never })
          .eq("id", dealId);
      }

      if (typeof window !== "undefined") {
        try {
          const raw = localStorage.getItem(`deal_documents_vault_${dealId}`);
          const localList = raw ? JSON.parse(raw) : [];
          const matchIdx = localList.findIndex((d: any) => d.id === docRecord.id || d.name === docName);
          if (matchIdx >= 0) {
            localList[matchIdx] = { ...localList[matchIdx], ...docRecord, folder: "Bills & Invoices", category: "Vendor Invoice" };
          } else {
            localList.unshift({ ...docRecord, folder: "Bills & Invoices", category: "Vendor Invoice" });
          }
          localStorage.setItem(`deal_documents_vault_${dealId}`, JSON.stringify(localList));
        } catch {}
      }
    } catch (e) {
      console.warn("[postExtractedLinesToEstimate] Vault sync warning:", e);
    }
  }

  // 5. If this document has an ACQ purchase price line (e.g. ALTA / Settlement Statement / Closing Statement),
  // sync directly to deal_acquisition and underwriting calculator overrides!
  const landLine = lines.find((l) =>
    l.costCode === "ACQ-100" ||
    (/sale price|purchase price|contract.*sales.*price/i.test(l.description || ""))
  );
  const landPrice = landLine ? (cleanNumber(landLine.total) || cleanNumber(landLine.unitCost) || 0) : 0;

  if (dealId && landPrice > 0) {
    try {
      const acqFeeTotal = lines
        .filter((l) => (l.costCode === "ACQ-120" || l.costCode === "ACQ-130" || l.costCode === "ACQ-140") && !l.isExcluded && !l.isOffset)
        .reduce((sum, l) => sum + (cleanNumber(l.total) || 0), 0);
      const taxesTotal = lines
        .filter((l) =>
          !l.isExcluded &&
          !l.isOffset &&
          (l.costCode === "HOLD-500" || l.costCode === "HOLD-100" || (/tax/i.test(l.description || "") && !/reserve|impound|escrow|holdback/i.test(l.description || "")))
        )
        .reduce((sum, l) => sum + (cleanNumber(l.total) || 0), 0);
      const lenderFeesTotal = lines
        .filter((l) => (l.spineCategory === "FIN" || l.costCode?.startsWith("FIN-")) && !l.isExcluded && !l.isOffset)
        .reduce((sum, l) => sum + (cleanNumber(l.total) || 0), 0);

      const allocations = {
        land_purchase: landPrice,
        acquisition_fee: acqFeeTotal,
        taxes: taxesTotal,
        lender_fees: lenderFeesTotal,
        insurance: 0,
        commissions: 0,
        credits: 0,
        other: 0,
      };

      const { data: u } = await supabase.auth.getUser();
      await supabase.from("deal_acquisition").upsert({
        deal_id: dealId,
        owner_id: u?.user?.id || undefined,
        purchase_price: landPrice,
        settlement_allocations: allocations,
        settlement_doc_type: "alta",
        settlement_file_name: docName,
        settlement_extracted_at: new Date().toISOString(),
        actual_close_date: docDate || "2023-07-26",
        status: "closed",
      } as any, { onConflict: "deal_id" });

      // Also update deals table with underwriting_overrides
      const { data: dealRow } = await supabase.from("deals").select("feasibility_data").eq("id", dealId).maybeSingle();
      const fData = (dealRow?.feasibility_data || {}) as Record<string, any>;
      const curOverrides = (fData.underwriting_overrides || {}) as Record<string, any>;
      curOverrides.land_cost = landPrice;
      if (acqFeeTotal > 0) curOverrides.acq_fee = acqFeeTotal;
      if (lenderFeesTotal > 0) curOverrides.financing_cost = lenderFeesTotal;

      await supabase.from("deals").update({
        feasibility_data: { ...fData, underwriting_overrides: curOverrides } as any,
      } as never).eq("id", dealId);

      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(`deal_uw_overrides_${dealId}`, JSON.stringify(curOverrides));
          localStorage.setItem(`deal_acquisition_${dealId}`, JSON.stringify({
            deal_id: dealId,
            purchase_price: landPrice,
            settlement_allocations: allocations,
            actual_close_date: docDate || "2023-07-26",
          }));
        } catch {}
      }
    } catch (acqSyncErr) {
      console.warn("[postExtractedLinesToEstimate] deal_acquisition sync warning:", acqSyncErr);
    }
  } else if (dealId) {
    // 6. If this document has lender fees or interest (e.g. Lender Statement / FIN lines),
    // sync to underwriting overrides financing_cost
    const finLines = lines.filter((l) => (l.spineCategory === "FIN" || l.costCode?.startsWith("FIN-")) && !l.isExcluded && !l.isOffset);
    const totalFinCost = finLines.reduce((sum, l) => sum + (cleanNumber(l.total) || 0), 0);
    if (totalFinCost > 0) {
      try {
        const { data: dealRow } = await supabase.from("deals").select("feasibility_data").eq("id", dealId).maybeSingle();
        const fData = (dealRow?.feasibility_data || {}) as Record<string, any>;
        const curOverrides = (fData.underwriting_overrides || {}) as Record<string, any>;
        curOverrides.financing_cost = (Number(curOverrides.financing_cost) || 0) + totalFinCost;

        await supabase.from("deals").update({
          feasibility_data: { ...fData, underwriting_overrides: curOverrides } as any,
        } as never).eq("id", dealId);

        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(`deal_uw_overrides_${dealId}`, JSON.stringify(curOverrides));
          } catch {}
        }
      } catch (finSyncErr) {
        console.warn("[postExtractedLinesToEstimate] financing_cost sync warning:", finSyncErr);
      }
    }
  }

  return { estimateId, postedCount: filteredLines.length, attachedBillsCount };
}

/**
 * Attaches a single document directly as an inline bill to an existing or new estimate line item.
 */
export async function attachDocumentAsInlineBillToEstimate({
  dealId,
  estimateId,
  targetEstimateItemId,
  docName,
  docUrl,
  storagePath,
  vendor,
  docNumber,
  docDate,
  amount,
  notes,
  newItemDescription,
  spineCategory = "CON",
  subcategory = "Finishes",
  costCode = "09-9000",
}: {
  dealId?: string | null;
  estimateId?: string | null;
  targetEstimateItemId: string;
  docName: string;
  docUrl?: string | null;
  storagePath?: string | null;
  vendor?: string | null;
  docNumber?: string | null;
  docDate?: string | null;
  amount: number;
  notes?: string | null;
  newItemDescription?: string;
  spineCategory?: SpineCategory;
  subcategory?: string;
  costCode?: string;
}): Promise<{ estimateId: string; billId: string; itemId: string; targetDescription: string }> {
  let resolvedEstId = estimateId;
  if (!resolvedEstId) {
    if (!dealId) throw new Error("dealId or estimateId is required to attach bill");
    resolvedEstId = await getOrCreateEstimateForDeal(dealId);
  }

  const { data: user } = await supabase.auth.getUser();
  const userId = user?.user?.id || "";

  const postingKey = await ensureInvoiceIsNotPosted(resolvedEstId, docName, storagePath, vendor, docNumber);
  let finalItemId: string | null = targetEstimateItemId;
  let targetDescription = "Estimate Cost Line";

  if (targetEstimateItemId === "UNASSIGNED") {
    finalItemId = null;
    targetDescription = "Unassigned Line (Pending Match)";
  } else if (!finalItemId || finalItemId === "NEW") {
    const spineCat = getSpineCategory(spineCategory);
    const spineLabel = `${spineCat.code} · ${spineCat.name}`;
    const desc = newItemDescription || docName.replace(/\.[^/.]+$/, "").replace(/[_-]/g, " ");

    const itemId = await stableDocumentRowId(resolvedEstId, postingKey, "line", 0);
    const { error } = await supabase
      .from("estimate_items")
      .upsert({
        id: itemId,
        estimate_id: resolvedEstId,
        owner_id: userId,
        category: "materials" as const,
        category_name: spineLabel,
        line_type: subcategory || spineCat.subcategories[0]?.name || "General",
        description: costCode ? `[${costCode}] ${desc}` : desc,
        quantity: 1,
        unit: "ls",
        unit_cost: amount,
        markup_pct: 0,
      }, { onConflict: "id", ignoreDuplicates: true });

    if (error) {
      throw new Error(`Failed to create new estimate item: ${error?.message}`);
    }

    finalItemId = itemId;
    targetDescription = desc;
  } else {
    const { data: item, error } = await supabase.from("estimate_items").select("description")
      .eq("estimate_id", resolvedEstId).eq("id", finalItemId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!item) throw new Error("Choose a line from the destination estimate.");
    targetDescription = item.description;
  }

  // Create the bill object
  const billId = await stableDocumentRowId(resolvedEstId, postingKey, "bill", 0);
  const cleanRef = docNumber || (docName ? docName.replace(/\.[^/.]+$/, "") : "Invoice");
  const billDateVal = docDate || new Date().toISOString().slice(0, 10);

  const dbBill = {
    id: billId,
    estimate_id: resolvedEstId,
    item_id: finalItemId,
    owner_id: userId,
    vendor_id: null,
    vendor_name: vendor || null,
    reference: cleanRef,
    amount: Math.round(amount * 100) / 100,
    bill_date: billDateVal,
    status: "unpaid",
    notes: JSON.stringify({
      notes: notes || `Foreman attached from ${docName}`,
      document_name: docName,
      document_url: docUrl || null,
      storage_path: storagePath || null,
      posting_key: postingKey,
    }),
    document_file_name: docName,
    document_storage_path: storagePath || null,
  };

  const clientBill = {
    ...dbBill,
    created_at: new Date().toISOString(),
    document_name: docName,
    document_url: docUrl || null,
    storage_path: storagePath || null,
  };

  const { error: billError } = await supabase.from("estimate_item_bills").insert([dbBill] as any);
  if (billError) throw new Error(`Could not post document to the estimate line: ${billError.message}`);

  // Mirror the saved bill for instant UI reactivity
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(`estimate-bills:${resolvedEstId}`);
      const list = raw ? JSON.parse(raw) : [];
      list.unshift(clientBill);
      localStorage.setItem(`estimate-bills:${resolvedEstId}`, JSON.stringify(list));
    } catch (e) {
      console.warn("[attachDocumentAsInlineBillToEstimate] localStorage error:", e);
    }
  }

  // Ensure document is preserved in the deal's Document Vault & marked relevant/attached
  if (dealId && docName) {
    try {
      const attachedExtractionData: ExtractedDocumentData = {
        isRelevant: true,
        vendor: vendor || null,
        docNumber: docNumber || null,
        docDate: docDate || null,
        grandTotal: amount,
        subtotal: amount,
        detectedType: "VENDOR_INVOICE",
        items: [
          {
            id: `ext_bill_${billId}`,
            description: newItemDescription || docName,
            total: amount,
            quantity: 1,
            unit: "ls",
            unitCost: amount,
            confidence: 1.0,
            needsReview: false,
            isExcluded: false,
            pageNum: 1,
            attachAsBill: true,
          } as any,
        ],
        source: "buildos-bill-attachment",
      };

      // Overwrite any stale "isRelevant: false" cache
      saveStoredExtraction(docName, attachedExtractionData);
      if (storagePath) saveStoredExtraction(storagePath, attachedExtractionData);

      const { data: deal } = await supabase
        .from("deals")
        .select("documents")
        .eq("id", dealId)
        .maybeSingle();

      const existingDocs = Array.isArray(deal?.documents) ? (deal.documents as any[]) : [];
      const hasMatch = existingDocs.some(
        (d: any) =>
          d.name === docName ||
          (storagePath && (d.storage_path === storagePath || d.path === storagePath))
      );

      const docRecord = {
        id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        deal_id: dealId,
        parent_id: null,
        kind: "file",
        name: docName,
        storage_path: storagePath || null,
        mime_type: "application/pdf",
        size_bytes: null,
        created_at: new Date().toISOString(),
        url: docUrl || null,
        folder: "Bills & Invoices",
        category: "Vendor Invoice",
        amount,
        vendor: vendor || null,
        extracted_data: attachedExtractionData,
      };

      let nextDocs: any[];
      if (!hasMatch) {
        nextDocs = [docRecord, ...existingDocs];
      } else {
        nextDocs = existingDocs.map((d: any) =>
          d.name === docName || (storagePath && (d.storage_path === storagePath || d.path === storagePath))
            ? { ...d, ...docRecord, id: d.id }
            : d
        );
      }

      await supabase
        .from("deals")
        .update({ documents: nextDocs as never })
        .eq("id", dealId);

      if (typeof window !== "undefined") {
        try {
          const raw = localStorage.getItem(`deal_documents_vault_${dealId}`);
          const localList = raw ? JSON.parse(raw) : [];
          const matchIdx = localList.findIndex(
            (d: any) => d.name === docName || (storagePath && (d.storage_path === storagePath || d.path === storagePath))
          );
          if (matchIdx >= 0) {
            localList[matchIdx] = { ...localList[matchIdx], ...docRecord, id: localList[matchIdx].id };
          } else {
            localList.unshift(docRecord);
          }
          localStorage.setItem(`deal_documents_vault_${dealId}`, JSON.stringify(localList));
        } catch {}
      }
    } catch (e) {
      console.warn("[attachDocumentAsInlineBillToEstimate] Vault sync warning:", e);
    }
  }

  return {
    estimateId: resolvedEstId,
    billId,
    itemId: finalItemId || "",
    targetDescription,
  };
}
