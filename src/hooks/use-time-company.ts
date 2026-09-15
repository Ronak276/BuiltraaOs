import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type TimePerson = {
  memberId: string | null;
  userId: string | null;
  name: string;
};

/**
 * The current company plus the people who can be assigned to activities and
 * time entries (team members + the signed-in user).
 */
export function useTimeCompany() {
  return useQuery({
    queryKey: ["time-company"],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;

      const { data: company } = await supabase
        .from("companies").select("id, name, owner_id").limit(1).maybeSingle();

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

      return { user, company, people };
    },
  });
}
