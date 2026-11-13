import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

// ─── Types ────────────────────────────────────────────────────────────────────

export type COStatus = "pending" | "approved" | "rejected";
export type COType = "internal" | "owner_facing";

export interface ChangeOrder {
  id: string;
  estimate_id: string;
  line_item_id?: string | null;
  line_item_description?: string | null;
  co_number: number;
  description: string;
  cost_impact: number;
  co_type: COType;
  status: COStatus;
  requested_by?: string | null;
  requested_by_name?: string | null;
  requested_at: string;
  approved_by?: string | null;
  approved_by_name?: string | null;
  approved_at?: string | null;
  rejection_reason?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface EstimateLockState {
  is_locked: boolean;
  is_budget?: boolean;
  locked_at?: string | null;
  locked_by?: string | null;
  locked_by_name?: string | null;
  approval_source?: "internal" | "client";
}

// ─── Storage helpers (app_settings as KV store) ───────────────────────────────

function coKey(estimateId: string) {
  return `change_orders:${estimateId}`;
}
function lockKey(estimateId: string) {
  return `estimate_lock:${estimateId}`;
}

async function readCOs(estimateId: string): Promise<ChangeOrder[]> {
  const { data } = await (supabaseAdmin as any)
    .from("app_settings")
    .select("value")
    .eq("key", coKey(estimateId))
    .maybeSingle();
  if (!data?.value) return [];
  try { return JSON.parse(data.value) as ChangeOrder[]; } catch { return []; }
}

async function writeCOs(estimateId: string, cos: ChangeOrder[]): Promise<void> {
  await (supabaseAdmin as any).from("app_settings").upsert(
    { key: coKey(estimateId), value: JSON.stringify(cos), updated_at: new Date().toISOString() },
    { onConflict: "key" }
  );
}

async function readLock(estimateId: string): Promise<EstimateLockState> {
  const { data } = await (supabaseAdmin as any)
    .from("app_settings")
    .select("value")
    .eq("key", lockKey(estimateId))
    .maybeSingle();
  if (!data?.value) return { is_locked: false };
  try { return JSON.parse(data.value) as EstimateLockState; } catch { return { is_locked: false }; }
}

async function writeLock(estimateId: string, state: EstimateLockState): Promise<void> {
  await (supabaseAdmin as any).from("app_settings").upsert(
    { key: lockKey(estimateId), value: JSON.stringify(state), updated_at: new Date().toISOString() },
    { onConflict: "key" }
  );
}

// ─── Server Functions ─────────────────────────────────────────────────────────

export const getEstimateLock = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: { estimateId: string }) => data)
  .handler(async ({ data }) => {
    return readLock(data.estimateId);
  });

export const lockEstimate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { estimateId: string }) => data)
  .handler(async ({ data, context }) => {
    const userId = (context as any).userId as string;
    // Fetch user display name
    let userName = userId;
    try {
      const { data: userData } = await (supabaseAdmin as any).auth.admin.getUserById(userId);
      userName = userData?.user?.user_metadata?.full_name || userData?.user?.email || userId;
    } catch {}
    const state: EstimateLockState = {
      is_locked: true,
      is_budget: true,
      locked_at: new Date().toISOString(),
      locked_by: userId,
      locked_by_name: userName,
      approval_source: "internal",
    };
    await writeLock(data.estimateId, state);
    // Mark estimate as approved in Supabase
    try {
      await (supabaseAdmin as any)
        .from("estimates")
        .update({ status: "approved" })
        .eq("id", data.estimateId);
    } catch {}
    return { success: true, lock: state };
  });

export const unlockEstimate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { estimateId: string }) => data)
  .handler(async ({ data }) => {
    const state: EstimateLockState = { is_locked: false, is_budget: false };
    await writeLock(data.estimateId, state);
    try {
      await (supabaseAdmin as any)
        .from("estimates")
        .update({ status: "draft" })
        .eq("id", data.estimateId);
    } catch {}
    return { success: true };
  });

export const listChangeOrders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: { estimateId: string }) => data)
  .handler(async ({ data }) => {
    const cos = await readCOs(data.estimateId);
    return { changeOrders: cos };
  });

export const createChangeOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: {
    estimateId: string;
    lineItemId?: string;
    lineItemDescription?: string;
    description: string;
    costImpact: number;
    coType: COType;
    notes?: string;
  }) => data)
  .handler(async ({ data, context }) => {
    const userId = (context as any).userId as string;
    let userName = userId;
    try {
      const { data: userData } = await (supabaseAdmin as any).auth.admin.getUserById(userId);
      userName = userData?.user?.user_metadata?.full_name || userData?.user?.email || userId;
    } catch {}

    const existing = await readCOs(data.estimateId);
    const nextNumber = existing.length + 1;

    const newCO: ChangeOrder = {
      id: crypto.randomUUID(),
      estimate_id: data.estimateId,
      line_item_id: data.lineItemId ?? null,
      line_item_description: data.lineItemDescription ?? null,
      co_number: nextNumber,
      description: data.description,
      cost_impact: data.costImpact,
      co_type: data.coType ?? "internal",
      status: "pending",
      requested_by: userId,
      requested_by_name: userName,
      requested_at: new Date().toISOString(),
      notes: data.notes ?? null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    await writeCOs(data.estimateId, [...existing, newCO]);
    return { success: true, changeOrder: newCO };
  });

export const approveChangeOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { estimateId: string; coId: string }) => data)
  .handler(async ({ data, context }) => {
    const userId = (context as any).userId as string;
    let userName = userId;
    try {
      const { data: userData } = await (supabaseAdmin as any).auth.admin.getUserById(userId);
      userName = userData?.user?.user_metadata?.full_name || userData?.user?.email || userId;
    } catch {}

    const cos = await readCOs(data.estimateId);
    const targetCO = cos.find((co) => co.id === data.coId);
    const updated = cos.map((co) =>
      co.id === data.coId
        ? { ...co, status: "approved" as COStatus, approved_by: userId, approved_by_name: userName, approved_at: new Date().toISOString(), updated_at: new Date().toISOString() }
        : co
    );
    await writeCOs(data.estimateId, updated);

    // Apply approved change order impact to the estimate line item's actual_cost
    if (targetCO && targetCO.cost_impact) {
      try {
        const { data: items } = await (supabaseAdmin as any)
          .from("estimate_items")
          .select("id, description, category_name, actual_cost, unit_cost, quantity, cost_total")
          .eq("estimate_id", data.estimateId);

        if (items && items.length > 0) {
          let matchedItem: any = null;
          if (targetCO.line_item_id) {
            matchedItem = items.find((i: any) => i.id === targetCO.line_item_id);
          }
          if (!matchedItem && (targetCO.line_item_description || targetCO.description)) {
            const queryText = (targetCO.line_item_description || targetCO.description || "").toLowerCase();
            // Try matching Dumpster or other keyword in line item description
            matchedItem = items.find((i: any) => {
              const itemDesc = (i.description || "").toLowerCase();
              if (itemDesc && queryText.includes(itemDesc)) return true;
              if (itemDesc && queryText.split(/\s+/).some((w) => w.length > 3 && itemDesc.includes(w))) return true;
              return false;
            });
          }

          if (matchedItem) {
            const baseline = Number(matchedItem.actual_cost) > 0
              ? Number(matchedItem.actual_cost)
              : (Number(matchedItem.quantity || 1) * Number(matchedItem.unit_cost || 0)) || Number(matchedItem.cost_total || 0);
            const newActual = Math.max(0, baseline + Number(targetCO.cost_impact || 0));

            await (supabaseAdmin as any)
              .from("estimate_items")
              .update({ actual_cost: newActual })
              .eq("id", matchedItem.id);
          }
        }
      } catch (lineErr) {
        console.error("Error updating estimate line item actual_cost on CO approval:", lineErr);
      }
    }

    return { success: true };
  });

export const rejectChangeOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { estimateId: string; coId: string; reason?: string }) => data)
  .handler(async ({ data }) => {
    const cos = await readCOs(data.estimateId);
    const updated = cos.map((co) =>
      co.id === data.coId
        ? { ...co, status: "rejected" as COStatus, rejection_reason: data.reason ?? null, updated_at: new Date().toISOString() }
        : co
    );
    await writeCOs(data.estimateId, updated);
    return { success: true };
  });

// ─── Budget Math ──────────────────────────────────────────────────────────────

export function getItemCost(item: {
  cost_total?: number | string | null;
  total?: number | string | null;
  unit_cost?: number | string | null;
  quantity?: number | string | null;
  markup_pct?: number | string | null;
}): number {
  if (item.cost_total != null && Number.isFinite(Number(item.cost_total)) && Number(item.cost_total) > 0) {
    return Number(item.cost_total);
  }
  if (item.total != null && Number.isFinite(Number(item.total)) && Number(item.total) > 0) {
    return Number(item.total);
  }
  const qty = Number(item.quantity ?? 1);
  const uc = Number(item.unit_cost ?? 0);
  const markup = Number(item.markup_pct ?? 0);
  const base = (Number.isFinite(qty) ? qty : 1) * (Number.isFinite(uc) ? uc : 0);
  const total = base * (1 + (Number.isFinite(markup) ? markup : 0) / 100);
  return Number.isFinite(total) ? total : 0;
}

export function computeBudgetTotals(
  lineItems: {
    cost_total?: number | string | null;
    total?: number | string | null;
    unit_cost?: number | string | null;
    quantity?: number | string | null;
    markup_pct?: number | string | null;
    category_name?: string;
  }[],
  changeOrders: ChangeOrder[],
  taxesAndMargins?: { taxPct?: number | string | null; marginPct?: number | string | null }
) {
  const approvedCOs = changeOrders.filter((co) => co.status === "approved");
  const pendingCOs = changeOrders.filter((co) => co.status === "pending");
  const subtotal = lineItems.reduce((sum, item) => sum + getItemCost(item), 0);
  const taxPct = Number(taxesAndMargins?.taxPct ?? 0);
  const marginPct = Number(taxesAndMargins?.marginPct ?? 0);
  const tax = subtotal * (taxPct / 100);
  const margin = (subtotal + tax) * (marginPct / 100);
  const originalTotal = subtotal + tax + margin;

  const approvedChangeTotal = approvedCOs.reduce((sum, co) => sum + co.cost_impact, 0);
  const pendingChangeTotal = pendingCOs.reduce((sum, co) => sum + co.cost_impact, 0);
  return {
    subtotal,
    originalTotal,
    approvedChangeTotal,
    pendingChangeTotal,
    currentTotal: originalTotal + approvedChangeTotal,
    approvedCOCount: approvedCOs.length,
    pendingCOCount: pendingCOs.length,
    totalCOCount: changeOrders.length,
  };
}
