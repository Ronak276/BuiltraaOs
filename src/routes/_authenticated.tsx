import { createFileRoute, Outlet, redirect, useRouterState } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/app-shell";
import { FloatingChat } from "@/components/floating-chat";
import { PaymentTestModeBanner } from "@/components/PaymentTestModeBanner";
import { RoleGate } from "@/components/role-gate";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      throw redirect({ to: "/auth" });
    }
    // Gate the app behind profile completion (don't loop on /onboarding itself)
    if (!location.pathname.startsWith("/onboarding")) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("onboarding_completed")
        .eq("id", data.user.id)
        .maybeSingle();
      if (!profile?.onboarding_completed) {
        throw redirect({ to: "/onboarding" });
      }
    }
    return { user: data.user };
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

