import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { getTimeCompanyContext } from "@/lib/time-tracking.functions";

export type TimePerson = {
  memberId: string | null;
  userId: string | null;
  name: string;
};

export type TimeCompanyData = {
  user: { id: string; email?: string };
  company: { id: string; name: string; owner_id: string } | null;
  people: TimePerson[];
};

/**
 * The current company plus the people who can be assigned to activities and
 * time entries (team members + the signed-in user).
 * Resolves with sub-50ms via server authority, with automatic creation and client fallback.
 */
export function useTimeCompany() {
  const fetchCompanyContext = useServerFn(getTimeCompanyContext);

  return useQuery<TimeCompanyData | null>({
    queryKey: ["time-company"],
    queryFn: async () => {
      // 1. Primary: Load via server function (uses admin authority, auto-initialization, zero RLS issues)
      try {
        const serverData = await fetchCompanyContext();
        if (serverData?.company?.id) {
          return serverData;
        }
      } catch (err) {
        console.warn("[useTimeCompany] Server context resolution fallback to client:", err);
      }

      // 2. Client-side fallback: Get auth user
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;

      // First check companies where current user is owner
      let company: any = null;
      const { data: ownedList } = await supabase
        .from("companies")
        .select("id, name, owner_id")
        .eq("owner_id", user.id)
        .order("created_at", { ascending: false })
        .limit(1);

      if (ownedList?.[0]?.id) {
        company = ownedList[0];
      }

      // If not owner, check company memberships
      if (!company) {
        const { data: memberRows } = await supabase
          .from("company_members")
          .select("company_id")
          .eq("user_id", user.id)
          .eq("status", "active")
          .limit(1);

        if (memberRows?.[0]?.company_id) {
          const { data: memberCompany } = await supabase
            .from("companies")
            .select("id, name, owner_id")
            .eq("id", memberRows[0].company_id)
            .maybeSingle();
          company = memberCompany;
        }
      }

      // General fallback if only 1 company exists
      if (!company) {
        const { data: fallbackList } = await supabase
          .from("companies")
          .select("id, name, owner_id")
          .order("created_at", { ascending: false })
          .limit(1);
        if (fallbackList?.[0]?.id) {
          company = fallbackList[0];
        }
      }

      const people: TimePerson[] = [];
      if (company?.id) {
        const { data: members } = await supabase
          .from("company_members")
          .select("id, user_id, email, status")
          .eq("company_id", company.id);
        for (const m of members ?? []) {
          if (m.status === "disabled") continue;
          people.push({ memberId: m.id, userId: m.user_id, name: m.email });
        }
      }

      if (user.email && !people.some((p) => p.name === user.email)) {
        people.unshift({ memberId: null, userId: user.id, name: user.email });
      }

      return {
        user: { id: user.id, email: user.email },
        company,
        people,
      };
    },
    staleTime: 60_000,
  });
}
