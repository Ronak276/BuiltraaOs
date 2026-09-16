/**
 * Whether the signed-in person can use the platform right now.
 *
 * Access follows the account that pays: an account owner's own plan, or for a
 * team member, the plan of the company that invited them. When a payment is
 * more than five days late the whole account — owner and team — is paused
 * until it's settled.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { pastDueState } from "@/lib/billing-account";

export function useAccountAccess() {
  const q = useQuery({
    queryKey: ["account-access"],
    staleTime: 60_000,
    queryFn: async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return null;

      const { data: own } = await supabase
        .from("account_subscriptions")
        .select("owner_id, past_due_since, suspended_at")
        .eq("owner_id", user.id)
        .maybeSingle();

      let row = own;
      if (!row) {
        const { data: sub } = await supabase
          .from("account_subscriptions")
          .select("owner_id, past_due_since, suspended_at")
          .neq("owner_id", user.id)
          .limit(1)
          .maybeSingle();
        row = sub;
      }

      const state = pastDueState(row);
      return { isOwner: row?.owner_id === user.id, ...state };
    },
  });

  return {
    loading: q.isLoading,
    isOwner: q.data?.isOwner ?? true,
    pastDue: q.data?.isPastDue ?? false,
    daysLeft: q.data?.daysLeft ?? 0,
    daysPastDue: q.data?.daysPastDue ?? 0,
    suspended: q.data?.suspended ?? false,
  };
}
