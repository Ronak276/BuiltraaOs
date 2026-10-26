import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Link } from "@tanstack/react-router";
import { AlertTriangle } from "lucide-react";
import { pastDueState } from "@/lib/billing-account";

export function PaymentTestModeBanner() {
  const { data: sub } = useQuery({
    queryKey: ["payment-banner-subscription"],
    queryFn: async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return null;

      const { data } = await supabase
        .from("account_subscriptions")
        .select("owner_id, status, plan_id, past_due_since, suspended_at")
        .eq("owner_id", user.id)
        .maybeSingle();
      return data;
    },
    staleTime: 60_000,
  });

  // If the account has a past due invoice/subscription, show the past due warning
  if (sub?.past_due_since) {
    const due = pastDueState(sub);
    return (
      <div className="w-full bg-amber-500/15 border-b border-amber-500/30 px-4 py-2 text-center text-xs text-amber-700 dark:text-amber-300 flex items-center justify-center gap-2">
        <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <span>
          A payment didn't go through.{" "}
          {due.daysLeft > 0 ? `Access pauses in ${due.daysLeft} days.` : "Access pauses today."}{" "}
          <Link to="/settings" className="font-semibold underline ml-1">
            Update payment
          </Link>
        </span>
      </div>
    );
  }

  // When account billing status is active, agree with the status and do not show conflicting warnings
  if (sub?.status === "active") {
    return null;
  }

  // If the user's subscription is canceled or suspended, warn accurately
  if (sub?.status === "canceled" || sub?.suspended_at) {
    return (
      <div className="w-full bg-destructive/10 border-b border-destructive/20 px-4 py-2 text-center text-xs text-destructive flex items-center justify-center gap-2">
        <AlertTriangle className="size-4 shrink-0" />
        <span>
          Your subscription is currently inactive.{" "}
          <Link to="/settings" className="font-semibold underline ml-1">
            Reactivate plan
          </Link>
        </span>
      </div>
    );
  }

  return null;
}
