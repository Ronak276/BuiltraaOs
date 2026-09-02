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
};

export const billsKey = (estimateId: string) => ["estimate-bills", estimateId] as const;

export function useEstimateBills(estimateId: string) {
  const query = useQuery({
    queryKey: billsKey(estimateId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("estimate_item_bills")
        .select("*")
        .eq("estimate_id", estimateId)
        .order("bill_date", { ascending: false })
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as EstimateBill[];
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
    }) {
      const { data: auth } = await supabase.auth.getUser();
      const user = auth.user;
      if (!user) {
        toast.error("You're signed out — sign in again to record a bill.");
        return false;
      }
      const { error } = await supabase.from("estimate_item_bills").insert({
        estimate_id: estimateId,
        item_id: input.itemId,
        owner_id: user.id,
        amount: input.amount,
        bill_date: input.billDate,
        vendor_id: input.vendorId ?? null,
        vendor_name: input.vendorName ?? null,
        reference: input.reference ?? null,
        status: input.status ?? "unpaid",
        notes: input.notes ?? null,
      });
      if (error) {
        toast.error(error.message);
        return false;
      }
      await refresh();
      return true;
    },

    async update(id: string, patch: Partial<Omit<EstimateBill, "id" | "estimate_id" | "item_id">>) {
      const { error } = await supabase.from("estimate_item_bills").update(patch).eq("id", id);
      if (error) {
        toast.error(error.message);
        return false;
      }
      await refresh();
      return true;
    },

    async remove(id: string) {
      const { error } = await supabase.from("estimate_item_bills").delete().eq("id", id);
      if (error) {
        toast.error(error.message);
        return false;
      }
      await refresh();
      return true;
    },
  };
}
