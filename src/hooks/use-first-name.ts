import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export function useFirstName(): string {
  const { data } = useQuery({
    queryKey: ["profile", "first_name"],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;
      const { data: profile } = await supabase
        .from("profiles")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle();
      const full = profile?.full_name?.trim();
      if (full) return full.split(/\s+/)[0];
      const email = user.email ?? "";
      const local = email.split("@")[0];
      if (local) return local.charAt(0).toUpperCase() + local.slice(1);
      return null;
    },
    staleTime: 5 * 60_000,
  });
  return data ?? "there";
}
