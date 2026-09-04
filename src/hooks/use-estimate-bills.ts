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

export const billsKey = (estimateId: string) => ["estimate-bills", estimateId] as const;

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

export function useEstimateBills(estimateId: string) {
  const query = useQuery({
    queryKey: billsKey(estimateId),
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

      // Merge with localStorage
      let localBills: EstimateBill[] = [];
      try {
        const raw = localStorage.getItem(`estimate-bills:${estimateId}`);
        if (raw) localBills = JSON.parse(raw);
      } catch {/* noop */}

      const byId = new Map<string, EstimateBill>();
      for (const b of localBills) byId.set(b.id, b);
      for (const b of remoteBills) byId.set(b.id, { ...byId.get(b.id), ...b });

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

export function useBillActions(estimateId: string) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: billsKey(estimateId) });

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

      // Always save to localStorage for instant responsiveness & offline/unmigrated table support
      try {
        const raw = localStorage.getItem(`estimate-bills:${estimateId}`);
        const list: EstimateBill[] = raw ? JSON.parse(raw) : [];
        list.unshift(newBill);
        localStorage.setItem(`estimate-bills:${estimateId}`, JSON.stringify(list));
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
          // Table may not be active in Supabase yet; local persistence ensures it succeeds
        }
      }

      await refresh();
      return true;
    },

    async update(id: string, patch: Partial<Omit<EstimateBill, "id" | "estimate_id" | "item_id">>) {
      try {
        const raw = localStorage.getItem(`estimate-bills:${estimateId}`);
        if (raw) {
          const list: EstimateBill[] = JSON.parse(raw);
          const idx = list.findIndex((b) => b.id === id);
          if (idx >= 0) {
            list[idx] = { ...list[idx], ...patch };
            localStorage.setItem(`estimate-bills:${estimateId}`, JSON.stringify(list));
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
        const raw = localStorage.getItem(`estimate-bills:${estimateId}`);
        if (raw) {
          const list: EstimateBill[] = JSON.parse(raw);
          const filtered = list.filter((b) => b.id !== id);
          localStorage.setItem(`estimate-bills:${estimateId}`, JSON.stringify(filtered));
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
