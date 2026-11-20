import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export function financeRequestClient(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return null;
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient<Database>(url, key, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function mayWriteEstimateBills(request: Request, estimateId: unknown) {
  const client = financeRequestClient(request);
  if (!client || typeof estimateId !== "string") return false;
  const { data: estimate } = await client.from("estimates").select("owner_id").eq("id", estimateId).maybeSingle();
  if (!estimate) return false;
  const result = await client.rpc("cu_workspace_permission", { resource_owner: estimate.owner_id, permission_key: "edit" });
  return result.data === true && !result.error;
}
