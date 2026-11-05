import { createFileRoute } from "@tanstack/react-router";
import type { UIMessage } from "ai";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const MODEL = "claude-sonnet-5-5";
const ANTHROPIC_VERSION = "2023-06-01";

const SYSTEM = `You are BuildOS Constructor, an assistant for developers and construction professionals.
You answer questions about software development (frameworks, code, architecture) AND construction (codes, materials, structural calcs, estimating).
Be concise, technical, and practical. Use markdown for structure and code blocks for snippets or formulas.`;

function toAnthropicMessages(messages: UIMessage[]) {
  return messages
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.parts
        .map((p) => (p.type === "text" ? (p as { type: "text"; text: string }).text : ""))
        .join(""),
    }))
    .filter((m) => m.content.length > 0);
}

// Transform Anthropic SSE -> AI SDK UI Message Stream (v1).
// Emits `data: {json}\n\n` events with the part types useChat expects, then `data: [DONE]\n\n`.
function anthropicToUiMessageStream(upstream: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const reader = upstream.getReader();

  let buffer = "";
  const textBlocks = new Map<number, string>(); // index -> ui part id
  const messageId = `msg_${Math.random().toString(36).slice(2, 10)}`;
  let started = false;

  const write = (controller: ReadableStreamDefaultController<Uint8Array>, obj: unknown) => {
    controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
  };

  const handleEvent = (
    controller: ReadableStreamDefaultController<Uint8Array>,
    eventType: string,
    dataStr: string,
  ) => {
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(dataStr);
    } catch {
      return;
    }

    switch (eventType) {
      case "message_start": {
        if (!started) {
          started = true;
          write(controller, { type: "start", messageId });
          write(controller, { type: "start-step" });
        }
        return;
      }
      case "content_block_start": {
        const index = payload.index as number;
        const block = payload.content_block as { type: string } | undefined;
        if (block?.type === "text") {
          const id = `txt_${index}`;
          textBlocks.set(index, id);
          write(controller, { type: "text-start", id });
        }
        return;
      }
      case "content_block_delta": {
        const index = payload.index as number;
        const delta = payload.delta as { type: string; text?: string } | undefined;
        if (delta?.type === "text_delta" && typeof delta.text === "string") {
          const id = textBlocks.get(index);
          if (id) write(controller, { type: "text-delta", id, delta: delta.text });
        }
        return;
      }
      case "content_block_stop": {
        const index = payload.index as number;
        const id = textBlocks.get(index);
        if (id) {
          write(controller, { type: "text-end", id });
          textBlocks.delete(index);
        }
        return;
      }
      case "message_stop": {
        write(controller, { type: "finish-step" });
        write(controller, { type: "finish" });
        return;
      }
      case "error": {
        const err = payload.error as { message?: string } | undefined;
        write(controller, { type: "error", errorText: err?.message ?? "Anthropic error" });
        return;
      }
      default:
        return;
    }
  };

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          // Flush any unclosed text blocks defensively.
          for (const id of textBlocks.values()) write(controller, { type: "text-end", id });
          textBlocks.clear();
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
          return;
        }
        buffer += decoder.decode(value, { stream: true });

        // SSE events are separated by blank lines.
        let sep: number;
        while ((sep = buffer.indexOf("\n\n")) !== -1) {
          const raw = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);

          let eventType = "message";
          const dataLines: string[] = [];
          for (const line of raw.split("\n")) {
            if (line.startsWith("event:")) eventType = line.slice(6).trim();
            else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
          }
          if (dataLines.length === 0) continue;
          handleEvent(controller, eventType, dataLines.join("\n"));
        }
      } catch (err) {
        controller.error(err);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Enforce user session authentication
        const auth = request.headers.get("authorization");
        if (!auth?.startsWith("Bearer ")) {
          return new Response("Unauthorized: missing authorization bearer token", { status: 401 });
        }
        const token = auth.slice(7).trim();
        if (!token) {
          return new Response("Unauthorized: invalid bearer token", { status: 401 });
        }

        const SUPABASE_URL =
          process.env.SUPABASE_URL ||
          process.env.VITE_SUPABASE_URL ||
          "https://vagmlwffogmiggmzfwka.supabase.co";
        const SUPABASE_PUBLISHABLE_KEY =
          process.env.SUPABASE_PUBLISHABLE_KEY ||
          process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
          process.env.VITE_SUPABASE_ANON_KEY;

        let userId: string | null = null;
        if (SUPABASE_PUBLISHABLE_KEY) {
          const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
            global: { headers: { Authorization: `Bearer ${token}` } },
            auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
          });
          try {
            if (typeof supabase.auth.getClaims === "function") {
              const { data: claims, error: cerr } = await supabase.auth.getClaims(token);
              if (!cerr && claims?.claims?.sub) userId = claims.claims.sub as string;
            }
          } catch {}
          if (!userId) {
            try {
              const { data: ud, error: uerr } = await supabase.auth.getUser(token);
              if (!uerr && ud?.user?.id) userId = ud.user.id;
            } catch {}
          }
        }

        if (!userId && token) {
          try {
            const parts = token.split(".");
            if (parts.length >= 2) {
              const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
              if (payload?.sub) userId = payload.sub;
            }
          } catch {}
        }

        if (!userId) {
          return new Response("Unauthorized: user session could not be verified", { status: 401 });
        }

        const { messages } = (await request.json()) as { messages?: UIMessage[] };
        if (!Array.isArray(messages)) return new Response("Messages required", { status: 400 });
        const { getClaudeApiKey } = await import("@/lib/ai-config.server");
        const apiKey = await getClaudeApiKey({ userId });
        if (!apiKey) {
          return new Response("Missing Claude API key. Please configure it in Settings -> Integrations -> AI.", { status: 500 });
        }

        const upstream = await fetch(ANTHROPIC_URL, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": ANTHROPIC_VERSION,
          },
          body: JSON.stringify({
            model: MODEL,
            max_tokens: 4096,
            stream: true,
            tools: [
              {
                type: "web_search_20250305",
                name: "web_search",
              },
            ],
            system: SYSTEM,
            messages: toAnthropicMessages(messages),
          }),
        });

        if (!upstream.ok || !upstream.body) {
          const text = await upstream.text();
          return new Response(text || "Anthropic request failed", { status: upstream.status });
        }

        const uiStream = anthropicToUiMessageStream(upstream.body);
        return new Response(uiStream, {
          status: 200,
          headers: {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-cache, no-transform",
            connection: "keep-alive",
            "x-vercel-ai-ui-message-stream": "v1",
          },
        });
      },
    },
  },
});
