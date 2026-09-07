import { supabase } from "@/integrations/supabase/client";

export type DealActivityItem = {
  id?: string;
  deal_id: string;
  actor?: string; // 'Foreman AI' | 'User' | 'System'
  activity_type:
    | "document_categorized"
    | "bill_posted"
    | "stage_change"
    | "estimate_created"
    | "general";
  title: string;
  description?: string | null;
  file_name?: string | null;
  file_url?: string | null;
  storage_path?: string | null;
  metadata?: Record<string, unknown>;
  created_at?: string;
};

/**
 * Log a deal activity (e.g. Foreman file processing, document upload, bill posting).
 * Writes to Supabase `deal_activities` table and falls back to localStorage/deal documents.
 */
export async function logDealActivity(item: DealActivityItem): Promise<void> {
  const actor = item.actor || "Foreman AI";
  const createdAt = item.created_at || new Date().toISOString();

  try {
    const { error } = await supabase.from("deal_activities" as any).insert({
      deal_id: item.deal_id,
      actor,
      activity_type: item.activity_type,
      title: item.title,
      description: item.description || null,
      file_name: item.file_name || null,
      file_url: item.file_url || null,
      storage_path: item.storage_path || null,
      metadata: item.metadata || {},
      created_at: createdAt,
    });

    if (error) {
      console.warn("[logDealActivity] Supabase insert note:", error.message);
      // Fallback to storing in localStorage for resilient UI display
      saveLocalActivity(item.deal_id, { ...item, actor, created_at: createdAt });
    }
  } catch (err) {
    console.warn("[logDealActivity] Exception:", err);
    saveLocalActivity(item.deal_id, { ...item, actor, created_at: createdAt });
  }
}

function saveLocalActivity(dealId: string, activity: DealActivityItem): void {
  try {
    const key = `deal_activities_fallback_${dealId}`;
    const raw = typeof window !== "undefined" ? localStorage.getItem(key) : null;
    const existing: DealActivityItem[] = raw ? JSON.parse(raw) : [];
    const updated = [{ ...activity, id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` }, ...existing];
    if (typeof window !== "undefined") {
      localStorage.setItem(key, JSON.stringify(updated.slice(0, 50)));
    }
  } catch {/* noop */}
}

export function getLocalActivities(dealId: string): DealActivityItem[] {
  try {
    const key = `deal_activities_fallback_${dealId}`;
    const raw = typeof window !== "undefined" ? localStorage.getItem(key) : null;
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}
