import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { type UserRole, isUserRole } from "@/lib/user-role";

/**
 * Coarse account-type spine. Reads profiles.user_role and narrows it to the
 * two-value union. Returns null while loading or when the row is missing —
 * callers treat null as "not yet homeowner" (same behaviour the old
 * useIsLandowner had while the profile loaded).
 */
export function useUserRole(): UserRole | null {
  const { data } = useQuery({
    queryKey: ["profile", "user_role"],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;
      const { data } = await supabase
        .from("profiles")
        .select("user_role")
        .eq("id", user.id)
        .maybeSingle();
      const role = data?.user_role;
      return isUserRole(role) ? role : null;
    },
    staleTime: 60_000,
  });
  return data ?? null;
}

export function useIsHomeowner() {
  return useUserRole() === "homeowner";
}
