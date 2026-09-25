import { useEffect, useRef } from "react";
import { useRouterState } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

/**
 * Opens a `user_sessions` row when a signed-in member loads the app, sends a
 * heartbeat every few minutes while the tab is visible, and closes the row on
 * sign-out / tab close. Powers the Team Activity report in Settings.
 */
const HEARTBEAT_MS = 3 * 60 * 1000;

export function useSessionTracker() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const sessionId = useRef<string | null>(null);
  const views = useRef(1);
  const path = useRef(pathname);
  path.current = pathname;

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    const start = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user || cancelled) return;

      let companyId: string | null = null;
      const { data: owned } = await supabase
        .from("companies").select("id").eq("owner_id", user.id).limit(1).maybeSingle();
      if (owned?.id) {
        companyId = owned.id;
      } else {
        const { data: member } = await supabase
          .from("company_members").select("company_id").eq("user_id", user.id).eq("status", "active").limit(1).maybeSingle();
        companyId = member?.company_id ?? null;
      }

      const displayName =
        (user.user_metadata?.["display_name"] as string | undefined) ||
        user.email ||
        "Team member";

      const { data, error } = await supabase
        .from("user_sessions")
        .insert({
          user_id: user.id,
          company_id: companyId,
          display_name: displayName,
          last_path: path.current,
          user_agent: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 300) : null,
        } as never)
        .select("id")
        .single();
      if (error || cancelled || !data) return;
      sessionId.current = data.id;

      timer = setInterval(() => {
        if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
        void beat();
      }, HEARTBEAT_MS);
    };

    const beat = async (end = false) => {
      if (!sessionId.current) return;
      await supabase
        .from("user_sessions")
        .update({
          last_seen_at: new Date().toISOString(),
          page_views: views.current,
          last_path: path.current,
          ...(end ? { ended_at: new Date().toISOString() } : {}),
        } as never)
        .eq("id", sessionId.current);
    };

    void start();

    const onHide = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") void beat();
    };
    document.addEventListener("visibilitychange", onHide);

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      document.removeEventListener("visibilitychange", onHide);
      void beat(true);
    };
  }, []);

  // Count navigations as engagement.
  useEffect(() => {
    views.current += 1;
  }, [pathname]);
}
