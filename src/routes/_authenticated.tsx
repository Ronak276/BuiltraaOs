import { createFileRoute, Outlet, redirect, useRouterState } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/app-shell";
import { FloatingChat } from "@/components/floating-chat";
import { PaymentTestModeBanner } from "@/components/PaymentTestModeBanner";
import { RoleGate } from "@/components/role-gate";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location, context }) => {
    // Use local session first (0ms) instead of making a blocking /auth/v1/user
    // network round-trip on every single page navigation.
    const { data: sessionData } = await supabase.auth.getSession();
    let user = sessionData.session?.user ?? null;
    if (!user) {
      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user) {
        throw redirect({ to: "/auth" });
      }
      user = data.user;
    }

    // Cache onboarding_completed in QueryClient so navigating between pages
    // doesn't block on a Supabase profile query on every click.
    if (!location.pathname.startsWith("/onboarding")) {
      const onboardingDone = await context.queryClient.ensureQueryData({
        queryKey: ["auth", "onboarding-completed", user.id],
        staleTime: 5 * 60_000,
        queryFn: async () => {
          const { data: profile } = await supabase
            .from("profiles")
            .select("onboarding_completed")
            .eq("id", user.id)
            .maybeSingle();
          return Boolean(profile?.onboarding_completed);
        },
      });
      if (!onboardingDone) {
        context.queryClient.removeQueries({ queryKey: ["auth", "onboarding-completed", user.id] });
        throw redirect({ to: "/onboarding" });
      }
    }
    return { user };
  },
  component: AuthedLayout,
});

function AuthedLayout() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const onChatPage = pathname.startsWith("/chat");
  return (
    <AppShell>
      <PaymentTestModeBanner />
      <Outlet />
      {!onChatPage && <FloatingChat />}
      <RoleGate />
    </AppShell>
  );
}

