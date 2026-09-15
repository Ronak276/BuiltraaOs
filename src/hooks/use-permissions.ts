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
  userId: string | null;
  isOwner: boolean;
  role: CompanyRole;
  companyId: string | null;
  can: Record<PermissionKey, boolean>;
};

const OWNER_ACCESS = (userId: string | null, companyId: string | null): AccessInfo => ({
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
      if (!user) return OWNER_ACCESS(null, null);

      const { data: owned } = await supabase
        .from("companies")
        .select("id")
        .eq("owner_id", user.id)
        .maybeSingle();
      if (owned) return OWNER_ACCESS(user.id, owned.id);

      const { data: membership } = await supabase
        .from("company_members")
        .select("company_id, role, permissions, status")
        .eq("user_id", user.id)
        .eq("status", "active")
        .maybeSingle();

      if (!membership) return OWNER_ACCESS(user.id, null);

      const role = (membership.role ?? "member") as CompanyRole;
      return {
        userId: user.id,
        isOwner: false,
        role,
        companyId: membership.company_id,
        can: resolvePermissions(role, (membership.permissions ?? {}) as PermissionMap),
      };
    },
  });

  return data ?? OWNER_ACCESS(null, null);
}
