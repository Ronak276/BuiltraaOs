import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export interface VerifiedAuthContext {
  userId: string;
  email?: string;
  companyId: string | null;
  role: string;
  isOwnerOrDeveloper: boolean;
}

/**
 * Validates request Bearer token strictly against Supabase authentication
 * and verifies company-level authorization. Never relies on unsigned JWT decoding.
 */
export async function authenticateApiRequest(
  request: Request
): Promise<{ auth: VerifiedAuthContext | null; errorResponse?: Response }> {
  const authHeader = request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return {
      auth: null,
      errorResponse: new Response(
        JSON.stringify({ error: "Unauthorized: missing bearer authorization header" }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      ),
    };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return {
      auth: null,
      errorResponse: new Response(
        JSON.stringify({ error: "Unauthorized: empty bearer token" }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      ),
    };
  }

  const SUPABASE_URL =
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    "https://vagmlwffogmiggmzfwka.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY =
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY;

  if (!SUPABASE_PUBLISHABLE_KEY) {
    return {
      auth: null,
      errorResponse: new Response(
        JSON.stringify({ error: "Server configuration error: missing Supabase key" }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      ),
    };
  }

  const userClient = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });

  let userId: string | null = null;
  let userEmail: string | undefined;

  // 1. Strict Cryptographic Verification via Supabase Auth
  try {
    const { data: claimsData, error: claimsErr } = await userClient.auth.getClaims(token);
    if (!claimsErr && claimsData?.claims?.sub) {
      userId = claimsData.claims.sub as string;
      userEmail = (claimsData.claims.email as string) || undefined;
    }
  } catch {}

  if (!userId) {
    try {
      const { data: userData, error: userErr } = await userClient.auth.getUser(token);
      if (!userErr && userData?.user?.id) {
        userId = userData.user.id;
        userEmail = userData.user.email || undefined;
      }
    } catch {}
  }

  // Strictly reject if not cryptographically verified by Supabase
  if (!userId) {
    return {
      auth: null,
      errorResponse: new Response(
        JSON.stringify({ error: "Unauthorized: invalid or expired session token" }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      ),
    };
  }

  // 2. Company-Level Authorization Check
  let companyId: string | null = null;
  let role = "member";
  let isOwnerOrDeveloper = false;

  try {
    // Check if user is company owner
    const { data: ownedComp } = await userClient
      .from("companies")
      .select("id")
      .eq("owner_id", userId)
      .limit(1)
      .maybeSingle();

    if (ownedComp) {
      companyId = ownedComp.id;
      role = "owner";
      isOwnerOrDeveloper = true;
    } else {
      // Check active company membership
      const { data: membership } = await userClient
        .from("company_members")
        .select("company_id, role, permissions")
        .eq("user_id", userId)
        .eq("status", "active")
        .limit(1)
        .maybeSingle();

      if (membership) {
        companyId = membership.company_id;
        role = (membership as any).permissions?._industry_role || membership.role || "member";
        isOwnerOrDeveloper =
          role === "developer" || role === "super_admin" || role === "admin" || role === "owner";
      }
    }
  } catch (err) {
    console.warn("[authenticateApiRequest] Company resolution error:", err);
  }

  return {
    auth: {
      userId,
      email: userEmail,
      companyId,
      role,
      isOwnerOrDeveloper,
    },
  };
}

