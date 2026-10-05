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
    const updated = cos.map((co) =>
      co.id === data.coId
        ? { ...co, status: "approved" as COStatus, approved_by: userId, approved_by_name: userName, approved_at: new Date().toISOString(), updated_at: new Date().toISOString() }
        : co
    );
    await writeCOs(data.estimateId, updated);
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

export function computeBudgetTotals(
  lineItems: { cost_total?: number; total?: number; category_name?: string }[],
  changeOrders: ChangeOrder[]
) {
  const approvedCOs = changeOrders.filter((co) => co.status === "approved");
  const pendingCOs = changeOrders.filter((co) => co.status === "pending");
  const originalTotal = lineItems.reduce((sum, item) => sum + (item.cost_total ?? item.total ?? 0), 0);
  const approvedChangeTotal = approvedCOs.reduce((sum, co) => sum + co.cost_impact, 0);
  const pendingChangeTotal = pendingCOs.reduce((sum, co) => sum + co.cost_impact, 0);
  return {
    originalTotal,
    approvedChangeTotal,
    pendingChangeTotal,
    currentTotal: originalTotal + approvedChangeTotal,
    approvedCOCount: approvedCOs.length,
    pendingCOCount: pendingCOs.length,
    totalCOCount: changeOrders.length,
  };
}
