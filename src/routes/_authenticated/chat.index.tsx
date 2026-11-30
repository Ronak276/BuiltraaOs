import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/chat/")({
  head: () => ({ meta: [{ title: "Builtraa — Foreman" }] }),
  component: ChatIndex,
});


function ChatIndex() {
  const navigate = useNavigate();
  useEffect(() => {
    (async () => {
      const { data: threads } = await supabase.from("chat_threads").select("id").order("updated_at", { ascending: false }).limit(1);
      if (threads && threads[0]) {
        navigate({ to: "/chat/$threadId", params: { threadId: threads[0].id }, replace: true });
        return;
      }
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase.from("chat_threads").insert({ owner_id: user.id, title: "New chat" }).select().single();
      if (data) navigate({ to: "/chat/$threadId", params: { threadId: data.id }, replace: true });
    })();
  }, [navigate]);
  return <div className="p-8 text-muted-foreground">Loading chat...</div>;
}
