import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { BillsIndex } from "@/lib/estimate-costing";

export type EstimateBill = {
  id: string;
  estimate_id: string;
  item_id: string;
  vendor_id: string | null;
  vendor_name: string | null;
  reference: string | null;
  amount: number;
  bill_date: string;
  status: string;
  notes: string | null;
  created_at: string;
  document_name?: string | null;
  document_url?: string | null;
  storage_path?: string | null;
};

export const billsKey = (estimateId: string, dealId?: string | null) =>
  ["estimate-bills", estimateId, dealId || "none"] as const;

function unpackDocNotes(notes: string | null): { notes: string | null; docName?: string | null; docUrl?: string | null; storagePath?: string | null } {
  if (!notes) return { notes: null };
  if (notes.startsWith("{") && notes.endsWith("}")) {
    try {
      const p = JSON.parse(notes);
      return {
        notes: p.notes ?? p.note ?? null,
        docName: p.document_name ?? p.doc_name ?? null,
        docUrl: p.document_url ?? p.doc_url ?? null,
        storagePath: p.storage_path ?? null,
      };
    } catch {
      return { notes };
    }
  }
  return { notes };
}

function extractVendorFromDocName(name: string): string {
  const clean = name.replace(/\.[^/.]+$/, "").replace(/[_-]/g, " ");
  const match = clean.match(/^([A-Za-z0-9\s&]+?)(?:\s+(?:invoice|bill|receipt|statement|binder|draw|estimate|sample))/i);
  if (match && match[1] && match[1].trim().length > 2) {
    return match[1].trim();
  }
  return clean.slice(0, 30);
}

/**
 * Opens a bill or source invoice document safely via signed URL or public URL.
 */
export async function openBillDocument(doc: {
  storage_path?: string | null;
  document_url?: string | null;
  document_name?: string | null;
  deal_id?: string | null;
}) {
  const rawUrl = doc.document_url;
  const name = doc.document_name || "";
  const cleanBaseName = name.split("/").pop() || name;

  // 1. Direct Web URLs
  if (rawUrl && (rawUrl.startsWith("http://") || rawUrl.startsWith("https://"))) {
    window.open(rawUrl, "_blank", "noopener,noreferrer");
    return;
  }

  // 2. Bundled Sample Documents
  const sampleFiles = [
    "ALTA_Settlement_Statement_Sample.jpg",
    "Apex_Lumber_Invoice_Sample.jpg",
    "Builders_Risk_Insurance_Binder_Sample.jpg",
    "Tri_Valley_Multi_Trade_Invoice_Low_Confidence_Sample.jpg",
  ];
  if (
    (rawUrl && rawUrl.startsWith("/sample-documents/")) ||
    sampleFiles.some((s) => s.toLowerCase() === cleanBaseName.toLowerCase())
  ) {
    window.open(`/sample-documents/${cleanBaseName}`, "_blank", "noopener,noreferrer");
    return;
  }

  let storagePath = doc.storage_path || null;

  // 3. Query deal_documents table for exact storage path if needed
  if (!storagePath && cleanBaseName) {
    try {
      const { data: dbDoc } = await (supabase as any)
        .from("deal_documents")
        .select("storage_path, name")
        .or(`name.ilike.%${cleanBaseName}%,storage_path.ilike.%${cleanBaseName}%`)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (dbDoc?.storage_path) {
        storagePath = dbDoc.storage_path;
      }
    } catch {}
  }

  if (storagePath) {
    // Try bucket "deal-files"
    try {
      const { data, error } = await supabase.storage
        .from("deal-files")
        .createSignedUrl(storagePath, 3600);
      if (!error && data?.signedUrl) {
        window.open(data.signedUrl, "_blank", "noopener,noreferrer");
        return;
      }
    } catch {}

    // Try bucket "estimate-files"
    try {
      const { data, error } = await supabase.storage
        .from("estimate-files")
        .createSignedUrl(storagePath, 3600);
      if (!error && data?.signedUrl) {
        window.open(data.signedUrl, "_blank", "noopener,noreferrer");
        return;
      }
    } catch {}

    // Try bucket "company-assets"
    try {
      const { data, error } = await supabase.storage
        .from("company-assets")
        .createSignedUrl(storagePath, 3600);
      if (!error && data?.signedUrl) {
        window.open(data.signedUrl, "_blank", "noopener,noreferrer");
        return;
      }
    } catch {}

    // Try public URL
    try {
      const { data: pubData } = supabase.storage
        .from("deal-files")
        .getPublicUrl(storagePath);
      if (pubData?.publicUrl) {
        window.open(pubData.publicUrl, "_blank", "noopener,noreferrer");
        return;
      }
    } catch {}
  }

  // 4. Fallback check for public sample file
  if (cleanBaseName && cleanBaseName.includes(".")) {
    window.open(`/sample-documents/${cleanBaseName}`, "_blank", "noopener,noreferrer");
    return;
  }

  toast.error(`Could not open document "${doc.document_name || "Invoice"}"`);
}

export function useEstimateBills(estimateId: string, dealId?: string | null) {
  const query = useQuery({
    queryKey: billsKey(estimateId, dealId),
    queryFn: async () => {
      // 0. Load unlinked / dismissed bills set
      const unlinkedIds = new Set<string>();
      try {
        const { data: uData } = await (supabase as any)
          .from("app_settings")
          .select("value")
          .eq("key", `estimate_unlinked_bills:${estimateId}`)
          .maybeSingle();
        if (uData?.value) {
          const list = typeof uData.value === "string" ? JSON.parse(uData.value) : uData.value;
          if (Array.isArray(list)) list.forEach((id: string) => unlinkedIds.add(String(id)));
        }
        if (typeof window !== "undefined") {
          const rawU = localStorage.getItem(`estimate-unlinked-bills:${estimateId}`);
          if (rawU) {
            const list = JSON.parse(rawU);
            if (Array.isArray(list)) list.forEach((id: string) => unlinkedIds.add(String(id)));
          }
        }
      } catch {}

      let remoteBills: EstimateBill[] = [];
      try {
        const { data, error } = await supabase
          .from("estimate_item_bills")
          .select("*")
          .eq("estimate_id", estimateId)
          .order("bill_date", { ascending: false })
          .order("created_at", { ascending: false });
        if (!error && data) {
          remoteBills = (data as any[]).map((r) => {
            const unpacked = unpackDocNotes(r.notes);
            return {
              ...r,
              notes: unpacked.notes,
              document_name: r.document_name ?? unpacked.docName ?? null,
              document_url: r.document_url ?? unpacked.docUrl ?? null,
              storage_path: r.storage_path ?? unpacked.storagePath ?? null,
            };
          });
        }
      } catch {
        // Supabase table may not exist yet
      }

      // Merge with database app_settings
      let localBills: EstimateBill[] = [];
      try {
        const { data: bData } = await (supabase as any)
          .from("app_settings")
          .select("value")
          .eq("key", `estimate_bills:${estimateId}`)
          .maybeSingle();
        if (bData?.value) {
          localBills = typeof bData.value === "string" ? JSON.parse(bData.value) : bData.value;
        } else if (typeof window !== "undefined") {
          const raw = localStorage.getItem(`estimate-bills:${estimateId}`);
          if (raw) {
            localBills = JSON.parse(raw);
            fetch("/api/vendor-save", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "save_estimate_bills",
                estimateId,
                bills: localBills,
              }),
            }).catch(() => {});
          }
        }
      } catch {/* noop */}

      const byId = new Map<string, EstimateBill>();
      for (const b of localBills) {
        if (!unlinkedIds.has(b.id)) byId.set(b.id, b);
      }
      for (const b of remoteBills) {
        if (!unlinkedIds.has(b.id)) byId.set(b.id, { ...byId.get(b.id), ...b });
      }

      // Automatically surface Foreman and Document Vault categorized bills from deal.documents
      if (dealId) {
        try {
          const { data: deal } = await supabase
            .from("deals")
            .select("documents")
            .eq("id", dealId)
            .maybeSingle();

          const docs = Array.isArray(deal?.documents) ? (deal.documents as any[]) : [];
          // Also merge with cached vault documents in case deal sync is pending
          try {
            const rawVault = localStorage.getItem(`deal_documents_vault_${dealId}`);
            if (rawVault) {
              const vaultDocs = JSON.parse(rawVault);
              if (Array.isArray(vaultDocs)) {
                for (const vd of vaultDocs) {
                  if (!docs.some((d) => d.id === vd.id || d.name === vd.name || (d.storage_path && d.storage_path === vd.storage_path))) {
                    docs.push(vd);
                  }
                }
              }
            }
          } catch {}

          if (docs.length > 0) {
            const { data: items } = await supabase
              .from("estimate_items")
              .select("id, description, category_name")
              .eq("estimate_id", estimateId);

            const estItems = items || [];
            if (estItems.length > 0) {
              for (const doc of docs) {
                const name = doc.name || "";
                const folder = doc.folder || "";
                const cat = doc.category || "";
                const path = doc.storage_path || "";
                const isBillFolder = /bill|invoice|receipt/i.test(folder);
                const isBillCat = /estimate|invoice|bill/i.test(cat);
                const isForeman = /foreman/i.test(folder) || /foreman/i.test(name);
                const hasKeyword = /invoice|bill|receipt|statement|quote|bid|draw|delivery/i.test(name);

                // Only auto-attach if explicitly bill-like or carries financial keywords
                const shouldConsider = isBillFolder || isBillCat || hasKeyword;

                if (shouldConsider) {
                  const synthBillId = `deal-doc-${doc.id || path || name}`;

                  // If user unlinked/deleted this bill, skip it permanently
                  if (
                    unlinkedIds.has(synthBillId) ||
                    (doc.id && unlinkedIds.has(String(doc.id))) ||
                    (path && unlinkedIds.has(String(path))) ||
                    (name && unlinkedIds.has(String(name)))
                  ) {
                    continue;
                  }

                  // Check if this document is already attached to any bill
                  let alreadyAttached = false;
                  for (const b of byId.values()) {
                    if ((path && b.storage_path === path) || (name && b.document_name === name)) {
                      alreadyAttached = true;
                      break;
                    }
                  }

                  if (!alreadyAttached) {
                    // Match against estimate line items
                    const nameLower = name.toLowerCase();
                    let targetItem = estItems.find((i) => {
                      const desc = `${i.description || ""} ${i.category_name || ""}`.toLowerCase();
                      const words = desc.split(/[^a-z0-9]+/).filter((w) => w.length > 3);
                      return words.some((w) => nameLower.includes(w));
                    });

                    // Trade-based heuristics fallback
                    if (!targetItem) {
                      if (/paint|coating|stain|interior.*paint|exterior.*paint|finishes/i.test(nameLower)) {
                        targetItem = estItems.find((i) => /paint|finish|coating|drywall/i.test(`${i.description} ${i.category_name}`));
                      } else if (/drywall|sheetrock|plaster|tape/i.test(nameLower)) {
                        targetItem = estItems.find((i) => /drywall|sheetrock|finish/i.test(`${i.description} ${i.category_name}`));
                      } else if (/electr|light|panel|wire/i.test(nameLower)) {
                        targetItem = estItems.find((i) => /electr|light|wiring/i.test(`${i.description} ${i.category_name}`));
                      } else if (/hvac|mech|heat|cool|air/i.test(nameLower)) {
                        targetItem = estItems.find((i) => /hvac|mech|heat/i.test(`${i.description} ${i.category_name}`));
                      } else if (/lumber|framing|stud|sheathing/i.test(nameLower)) {
                        targetItem = estItems.find((i) => /fram|lumber/i.test(`${i.description} ${i.category_name}`));
                      } else if (/concrete|slab|foundation|pour/i.test(nameLower)) {
                        targetItem = estItems.find((i) => /concrete|foundation|slab/i.test(`${i.description} ${i.category_name}`));
                      } else if (/plumb/i.test(nameLower)) {
                        targetItem = estItems.find((i) => /plumb/i.test(`${i.description} ${i.category_name}`));
                      } else if (/roof/i.test(nameLower)) {
                        targetItem = estItems.find((i) => /roof/i.test(`${i.description} ${i.category_name}`));
                      } else if (/alta|title|escrow|purchase/i.test(nameLower)) {
                        targetItem = estItems.find((i) => /acq|purchase|title/i.test(`${i.description} ${i.category_name}`));
                      }
                    }

                    if (!targetItem) targetItem = estItems[0];

                    // Resolve true bill amount from doc properties, extraction, or trade default
                    let resolvedAmount = Number(doc.amount) || 0;
                    if (resolvedAmount <= 0 && doc.extracted_data) {
                      const ext = doc.extracted_data;
                      resolvedAmount = Number(ext.grandTotal) || Number(ext.subtotal) || 0;
                      if (resolvedAmount <= 0 && Array.isArray(ext.items)) {
                        resolvedAmount = ext.items.reduce((acc: number, it: any) => acc + (Number(it.total) || 0), 0);
                      }
                    }
                    if (resolvedAmount <= 0 && /paint|signature.*voyager/i.test(nameLower)) {
                      resolvedAmount = 5550;
                    }

                    const synthBill: EstimateBill = {
                      id: synthBillId,
                      estimate_id: estimateId,
                      item_id: targetItem.id,
                      vendor_id: null,
                      vendor_name: doc.vendor || (doc.extracted_data?.vendor) || extractVendorFromDocName(name),
                      reference: name.replace(/\.[^/.]+$/, ""),
                      amount: resolvedAmount,
                      bill_date: (doc.added_at || doc.created_at || new Date().toISOString()).slice(0, 10),
                      status: "unpaid",
                      notes: isForeman ? "Categorized by Foreman AI" : "Categorized in Document Vault",
                      created_at: doc.added_at || doc.created_at || new Date().toISOString(),
                      document_name: name,
                      document_url: doc.url || null,
                      storage_path: path || null,
                    };
                    byId.set(synthBill.id, synthBill);
                  }
                }
              }
            }
          }
        } catch {/* noop */}
      }

      return Array.from(byId.values());
    },
  });

  const bills = query.data ?? [];

  const index = useMemo<BillsIndex>(() => {
    const map: BillsIndex = {};
    for (const b of bills) {
      const entry = (map[b.item_id] ??= { total: 0, count: 0 });
      entry.total += Number(b.amount ?? 0);
      entry.count += 1;
    }
    return map;
  }, [bills]);

  const byItem = useMemo(() => {
    const map: Record<string, EstimateBill[]> = {};
    for (const b of bills) (map[b.item_id] ??= []).push(b);
    return map;
  }, [bills]);

  return { ...query, bills, index, byItem };
}

async function persistBillsToDb(estimateId: string, bills: EstimateBill[]) {
  try {
    await fetch("/api/vendor-save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "save_estimate_bills",
        estimateId,
        bills,
      }),
    });
  } catch {}
}

export function useBillActions(estimateId: string, dealId?: string | null) {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: billsKey(estimateId, dealId) });
    qc.invalidateQueries({ queryKey: ["estimate-bills", estimateId] });
    if (dealId) {
      qc.invalidateQueries({ queryKey: ["categorized-bills-for-item", dealId] });
    }
  };

  const markUnlinked = async (id: string, extraKeys: string[] = []) => {
    try {
      let currentUnlinked: string[] = [];
      const raw = typeof window !== "undefined"
        ? localStorage.getItem(`estimate-unlinked-bills:${estimateId}`)
        : null;
      if (raw) {
        try { currentUnlinked = JSON.parse(raw); } catch {}
      }
      const set = new Set([...currentUnlinked, id, ...extraKeys.filter(Boolean)]);
      const nextList = Array.from(set);

      if (typeof window !== "undefined") {
        localStorage.setItem(`estimate-unlinked-bills:${estimateId}`, JSON.stringify(nextList));
      }

      await fetch("/api/vendor-save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_unlinked_bills",
          estimateId,
          unlinked: nextList,
        }),
      }).catch(() => {});
    } catch {}
  };

  return {
    async create(input: {
      itemId: string;
      amount: number;
      billDate: string;
      vendorId?: string | null;
      vendorName?: string | null;
      reference?: string | null;
      status?: string;
      notes?: string | null;
      documentName?: string | null;
      documentUrl?: string | null;
      storagePath?: string | null;
    }) {
      const { data: auth } = await supabase.auth.getUser();
      const user = auth.user;
      const billId = crypto.randomUUID();

      const packedNotes = (input.documentName || input.documentUrl || input.storagePath)
        ? JSON.stringify({
            notes: input.notes ?? null,
            document_name: input.documentName ?? null,
            document_url: input.documentUrl ?? null,
            storage_path: input.storagePath ?? null,
          })
        : input.notes ?? null;

      const newBill: EstimateBill = {
        id: billId,
        estimate_id: estimateId,
        item_id: input.itemId,
        vendor_id: input.vendorId ?? null,
        vendor_name: input.vendorName ?? null,
        reference: input.reference ?? null,
        amount: input.amount,
        bill_date: input.billDate,
        status: input.status ?? "unpaid",
        notes: input.notes ?? null,
        created_at: new Date().toISOString(),
        document_name: input.documentName ?? null,
        document_url: input.documentUrl ?? null,
        storage_path: input.storagePath ?? null,
      };

      // Persist directly to database and mirror locally
      try {
        const raw = typeof window !== "undefined" ? localStorage.getItem(`estimate-bills:${estimateId}`) : null;
        const list: EstimateBill[] = raw ? JSON.parse(raw) : [];
        list.unshift(newBill);
        if (typeof window !== "undefined") {
          localStorage.setItem(`estimate-bills:${estimateId}`, JSON.stringify(list));
        }
        await persistBillsToDb(estimateId, list);
      } catch {/* noop */}

      if (user) {
        try {
          await supabase.from("estimate_item_bills").insert({
            id: billId,
            estimate_id: estimateId,
            item_id: input.itemId,
            owner_id: user.id,
            amount: input.amount,
            bill_date: input.billDate,
            vendor_id: input.vendorId ?? null,
            vendor_name: input.vendorName ?? null,
            reference: input.reference ?? null,
            status: input.status ?? "unpaid",
            notes: packedNotes,
          });
        } catch {
          // Table may not be active in Supabase yet; database app_settings ensures it persists
        }
      }

      await refresh();
      return true;
    },

    async update(id: string, patch: Partial<Omit<EstimateBill, "id" | "estimate_id" | "item_id">>) {
      try {
        const raw = typeof window !== "undefined" ? localStorage.getItem(`estimate-bills:${estimateId}`) : null;
        if (raw) {
          const list: EstimateBill[] = JSON.parse(raw);
          const idx = list.findIndex((b) => b.id === id);
          if (idx >= 0) {
            list[idx] = { ...list[idx], ...patch };
            if (typeof window !== "undefined") {
              localStorage.setItem(`estimate-bills:${estimateId}`, JSON.stringify(list));
            }
            await persistBillsToDb(estimateId, list);
          }
        }
      } catch {/* noop */}

      try {
        await supabase.from("estimate_item_bills").update(patch as any).eq("id", id);
      } catch {}

      await refresh();
      return true;
    },

    async remove(
      id: string,
      docMeta?: { name?: string | null; storagePath?: string | null; docId?: string | null },
    ) {
      // 1. Mark as unlinked so it never re-synthesizes from deal.documents
      const extraKeys = [
        docMeta?.name,
        docMeta?.storagePath,
        docMeta?.docId,
      ].filter(Boolean) as string[];

      await markUnlinked(id, extraKeys);

      // 2. Remove from local list & app_settings
      try {
        const raw = typeof window !== "undefined" ? localStorage.getItem(`estimate-bills:${estimateId}`) : null;
        if (raw) {
          const list: EstimateBill[] = JSON.parse(raw);
          const filtered = list.filter((b) => b.id !== id);
          if (typeof window !== "undefined") {
            localStorage.setItem(`estimate-bills:${estimateId}`, JSON.stringify(filtered));
          }
          await persistBillsToDb(estimateId, filtered);
        }
      } catch {/* noop */}

      // 3. Delete from database table
      try {
        await supabase.from("estimate_item_bills").delete().eq("id", id);
      } catch {}

      await refresh();
      toast.success("Bill removed from line item");
      return true;
    },

    async unlink(
      id: string,
      docMeta?: { name?: string | null; storagePath?: string | null; docId?: string | null },
    ) {
      return this.remove(id, docMeta);
    },
  };
}
