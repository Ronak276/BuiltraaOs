import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  type CompanyRole,
  type PermissionKey,
  type PermissionMap,
  OWNER_PERMISSIONS,
  resolvePermissions,
} from "@/lib/permissions";

export type AccessInfo = {
  ready: boolean;
  userId: string | null;
  isOwner: boolean;
  role: CompanyRole;
  companyId: string | null;
  can: Record<PermissionKey, boolean>;
};

const OWNER_ACCESS = (userId: string | null, companyId: string | null): AccessInfo => ({
  ready: true,
  userId,
  isOwner: true,
  role: "super_admin",
  companyId,
  can: OWNER_PERMISSIONS,
});

/**
 * Who the signed-in person is inside their company, and what they can reach.
 * Account owners always get everything. Invited members get their role preset
 * plus any per-person overrides saved on their membership row.
 */
export function usePermissions(): AccessInfo {
  const { data } = useQuery({
    queryKey: ["access-permissions"],
    staleTime: 60_000,
    queryFn: async (): Promise<AccessInfo> => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return { ready: true, userId: null, isOwner: false, role: "limited", companyId: null, can: resolvePermissions("limited") };

      const { data: owned, error: ownerError } = await supabase
        .from("companies")
        .select("id")
        .eq("owner_id", user.id)
        .order("id")
        .limit(1)
        .maybeSingle();
      if (owned) return OWNER_ACCESS(user.id, owned.id);

      const { data: membership, error: membershipError } = await supabase
        .from("company_members")
        .select("company_id, role, permissions, status")
        .eq("user_id", user.id)
        .eq("status", "active")
        .order("company_id")
        .limit(1)
        .maybeSingle();

      if (ownerError || membershipError) return { ready: true, userId: user.id, isOwner: false, role: "limited", companyId: null, can: resolvePermissions("limited") };
      if (!membership) return OWNER_ACCESS(user.id, null);

      const saved = (membership.permissions ?? {}) as PermissionMap & { _industry_role?: CompanyRole };
      const role = membership.role === "limited" && !["capital", "owner"].includes(saved._industry_role ?? "") ? "limited" : (saved._industry_role ?? membership.role);
      return {
        ready: true,
        userId: user.id,
        isOwner: false,
        role,
        companyId: membership.company_id,
        can: resolvePermissions(role, saved),
      };
    },
  });

  return data ?? { ready: false, userId: null, isOwner: false, role: "limited", companyId: null, can: resolvePermissions("limited") };
}
