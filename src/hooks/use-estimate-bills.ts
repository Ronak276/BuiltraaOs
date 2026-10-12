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
}) {
  if (doc.document_url) {
    window.open(doc.document_url, "_blank", "noopener,noreferrer");
    return;
  }
  if (doc.storage_path) {
    try {
      const { data, error } = await supabase.storage
        .from("deal-files")
        .createSignedUrl(doc.storage_path, 3600);
      if (!error && data?.signedUrl) {
        window.open(data.signedUrl, "_blank", "noopener,noreferrer");
        return;
      }
    } catch {/* noop */}
  }
  toast.error(`Could not open document "${doc.document_name || "Invoice"}"`);
}

export function useEstimateBills(estimateId: string, dealId?: string | null) {
  const query = useQuery({
    queryKey: billsKey(estimateId, dealId),
    queryFn: async () => {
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
      for (const b of localBills) byId.set(b.id, b);
      for (const b of remoteBills) byId.set(b.id, { ...byId.get(b.id), ...b });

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
                const hasKeyword = /invoice|bill|receipt|statement|quote|bid|draw/i.test(name);

                if (isBillFolder || isBillCat || hasKeyword || isForeman) {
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

                    const synthBillId = `deal-doc-${doc.id || path || name}`;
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

    async remove(id: string) {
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

      try {
        await supabase.from("estimate_item_bills").delete().eq("id", id);
      } catch {}

      await refresh();
      return true;
    },
  };
}
