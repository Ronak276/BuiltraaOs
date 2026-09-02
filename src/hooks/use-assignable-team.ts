import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/**
 * People a task can be assigned to: every member of the companies the current
 * user belongs to, plus the current user. Returns their emails (display label
 * for now — will map to real team-member records next).
 */
export function useAssignableTeam() {
  const { data = [] } = useQuery({
    queryKey: ["assignable-team"],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return [] as string[];
      const { data: memberships } = await supabase.from("company_members").select("company_id");
      const companyIds = [...new Set((memberships ?? []).map((m) => m.company_id))];
      const names = new Set<string>();
      if (companyIds.length) {
        const { data: peers } = await supabase
          .from("company_members")
          .select("email")
          .in("company_id", companyIds);
        for (const pm of peers ?? []) if (pm.email) names.add(pm.email);
      }
      if (user.email) names.add(user.email);
      return [...names].sort();
    },
  });
  return data;
}
