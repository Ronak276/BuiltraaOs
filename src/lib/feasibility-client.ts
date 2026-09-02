import { supabase } from "@/integrations/supabase/client";

export type FeasibilityStreamEvent =
  | { type: "status"; message: string }
  | { type: "complete"; summary: string | null }
  | { type: "error"; error: string };

// Shared client-side driver for /api/feasibility/stream (SSE). Used by both
// the Foreman chat widget and the deal page's manual/auto-recovery triggers
// so there's one implementation of "open the stream and read it," not
// several slightly-different poll loops.
export async function runFeasibilityStream(
  dealId: string,
  onEvent?: (event: FeasibilityStreamEvent) => void,
): Promise<FeasibilityStreamEvent> {
  const { data: sess } = await supabase.auth.getSession();
  const token = sess.session?.access_token;
  if (!token) {
    const event: FeasibilityStreamEvent = { type: "error", error: "Not signed in" };
    onEvent?.(event);
    return event;
  }

  try {
    const res = await fetch("/api/feasibility/stream", {
      method: "POST",
      headers: { "content-type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ deal_id: dealId }),
    });
    if (!res.ok || !res.body) {
      const message = await res.text();
      const event: FeasibilityStreamEvent = { type: "error", error: message || `Feasibility failed (${res.status})` };
      onEvent?.(event);
      return event;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let final: FeasibilityStreamEvent = { type: "error", error: "Feasibility stream ended unexpectedly" };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sep: number;
      while ((sep = buffer.indexOf("\n\n")) !== -1) {
        const raw = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        const line = raw.split("\n").find((l) => l.startsWith("data:"));
        if (!line) continue;
        try {
          const event = JSON.parse(line.slice(5).trim()) as FeasibilityStreamEvent;
          onEvent?.(event);
          if (event.type === "complete" || event.type === "error") final = event;
        } catch {
          // ignore malformed chunk
        }
      }
    }

    return final;
  } catch (err) {
    const event: FeasibilityStreamEvent = { type: "error", error: err instanceof Error ? err.message : String(err) };
    onEvent?.(event);
    return event;
  }
}
