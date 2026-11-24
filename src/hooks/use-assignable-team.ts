import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/use-permissions";

export type TaskAssigneeOption = { email: string; name: string };

export function useTaskAssignees(enabled = true) {
  const { ready, companyId, userId } = usePermissions();
  return useQuery({
    queryKey: ["task-assignees", companyId, userId],
    enabled: enabled && ready && !!userId,
    queryFn: async (): Promise<TaskAssigneeOption[]> => {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!user) return [];

      const result = companyId
        ? await supabase.from("company_members").select("email, user_id, display_name, permissions")
          .eq("company_id", companyId).eq("status", "active")
        : null;
      if (result?.error) throw result.error;
      const members = result?.data ?? [];
      const ids = [...new Set([user.id, ...members.flatMap((member) => member.user_id ? [member.user_id] : [])])];
      const { data: profiles } = await supabase.from("profiles").select("id, full_name, display_name").in("id", ids);
      const profileNames = new Map(profiles?.map((profile) => [profile.id, profile.full_name || profile.display_name]));
      const options = new Map<string, TaskAssigneeOption>();
      for (const member of members) {
        const saved = member.permissions as { display_name?: string } | null;
        const name = saved?.display_name || member.display_name
          || (member.user_id && profileNames.get(member.user_id));
        options.set(member.email.toLowerCase(), { email: member.email, name: name || emailName(member.email) });
      }
      if (user.email && !options.has(user.email.toLowerCase())) {
        const name = profileNames.get(user.id);
        options.set(user.email.toLowerCase(), { email: user.email, name: name || emailName(user.email) });
      }
      return [...options.values()].sort((a, b) => a.name.localeCompare(b.name) || a.email.localeCompare(b.email));
    },
  });
}

function emailName(email: string): string {
  const local = email.split("@")[0].replace(/[._-]+/g, " ");
  return local.replace(/\b\w/g, (letter) => letter.toUpperCase()) || "Team member";
}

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
