import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import {
  ANTHROPIC_URL,
  ANTHROPIC_VERSION,
  INITIAL_FEASIBILITY_TOOL,
  buildInitialFeasibilityStreamRequest,
  buildFallbackResearchRequest,
  buildForcedEmitFromResponse,
  buildInitialFeasibilityDealPatch,
  formatFeasibilitySummary,
  callAnthropicNonStreaming,
  callAnthropicWithPauseTurns,
  markFeasibilityJobError,
  FEASIBILITY_CODE_REV,
  type FeasibilityDebug,
} from "@/lib/foreman-feasibility";

type ContentBlock = { type: string; id?: string; name?: string; text?: string; input?: Record<string, unknown> };
type ServerToolUse = { web_search_requests?: number; web_fetch_requests?: number };

function sseEncode(obj: unknown) {
  return `data: ${JSON.stringify(obj)}\n\n`;
}

// Streams the initial feasibility pass (SSE) instead of blocking a single
// awaited request — keeps the connection actively flowing so it doesn't hit
// idle-connection timeouts, and gives the client live progress instead of
// silence, while web_search/web_fetch stay enabled with no artificial time
// budget. See CLAUDE.md for why the earlier blocking design had disabled
// web_search.
export const Route = createFileRoute("/api/feasibility/stream")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const apiKey = process.env.ANTHROPIC_API_KEY;
        if (!apiKey) return new Response("Missing ANTHROPIC_API_KEY", { status: 500 });

        const auth = request.headers.get("authorization");
        if (!auth?.startsWith("Bearer ")) return new Response("Unauthorized", { status: 401 });
        const token = auth.slice(7);

        const supabase = createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
          global: { headers: { Authorization: `Bearer ${token}` } },
          auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
        });
        const { data: claims, error: cerr } = await supabase.auth.getClaims(token);
        if (cerr || !claims?.claims?.sub) return new Response("Unauthorized", { status: 401 });
        const userId = claims.claims.sub as string;

        const body = (await request.json()) as { deal_id?: string };
        if (!body.deal_id) return new Response("deal_id required", { status: 400 });
        const dealId = body.deal_id;

        const { data: deal, error: dealErr } = await supabase
          .from("deals")
          .select("id, owner_id, address, city, state")
          .eq("id", dealId)
          .single();
        if (dealErr) return new Response(dealErr.message, { status: 500 });
        if (deal.owner_id !== userId) return new Response("Forbidden", { status: 403 });
        if (!deal.address) return new Response("Deal has no address", { status: 400 });

        // address/city/state are separate columns — city and state are
        // required for the model to find the right jurisdiction's code, so
        // this must be the combined line, not the bare street address alone.
        const address = [deal.address, deal.city, deal.state].filter(Boolean).join(", ");

        // Mark running immediately so any Realtime-subscribed client (and the
        // stale-job check) sees accurate state from the moment work starts.
        await supabase
          .from("deals")
          .update({
            status: "Feasibility",
            feasibility_data: {
              job: { status: "running", address, code_rev: FEASIBILITY_CODE_REV },
            } as never,
          })
          .eq("id", dealId);

        const encoder = new TextEncoder();

        let upstreamReader: ReadableStreamDefaultReader<Uint8Array> | undefined;

        // TEMPORARY per-run instrumentation — persisted to feasibility_data.__debug
        // so a test surfaces exactly how many searches/fetches actually fired.
        const debug: FeasibilityDebug = {
          emitted_via: "none",
          web_search_requests: 0,
          web_fetch_requests: 0,
          stream_block_types: [],
          code_rev: FEASIBILITY_CODE_REV,
          supabase_host: (() => {
            try {
              return new URL(process.env.SUPABASE_URL!).hostname;
            } catch {
              return "unknown";
            }
          })(),
        };
        const addToolUsage = (u: ServerToolUse | undefined) => {
          if (!u) return;
          if (typeof u.web_search_requests === "number") debug.web_search_requests += u.web_search_requests;
          if (typeof u.web_fetch_requests === "number") debug.web_fetch_requests += u.web_fetch_requests;
        };

        const stream = new ReadableStream<Uint8Array>({
          async start(controller: ReadableStreamDefaultController<Uint8Array>) {
            // If the browser disconnects mid-stream (nav away, tab close),
            // controller.enqueue()/close() throw "Invalid state: Controller
            // is already closed". That's the client going away, not the job
            // failing — the DB write (the actual job result) already
            // happened or is about to; losing the ability to notify a dead
            // connection must never itself be recorded as the job's error.
            const safely = (fn: () => void) => {
              try {
                fn();
              } catch (e) {
                console.warn("[feasibility.stream] client likely disconnected", { dealId, error: e });
              }
            };
            const emit = (obj: unknown) => safely(() => controller.enqueue(encoder.encode(sseEncode(obj))));
            const close = () => safely(() => controller.close());

            const finishError = async (message: string) => {
              await markFeasibilityJobError(supabase, dealId, message);
              emit({ type: "error", error: message });
              close();
            };

            const finishComplete = async (emitted: Record<string, unknown>) => {
              const patch = buildInitialFeasibilityDealPatch(emitted, debug);
              const { error } = await supabase.from("deals").update(patch as never).eq("id", dealId);
              if (error) {
                await finishError(error.message);
                return;
              }
              emit({ type: "complete", summary: formatFeasibilitySummary(emitted) });
              close();
            };

            try {
              emit({ type: "status", message: "Starting zoning research…" });

              // No anthropic-beta header — web_search/web_fetch are GA as of
              // the current tool versions used in buildInitialFeasibilityStreamRequest.
              const upstream = await fetch(ANTHROPIC_URL, {
                method: "POST",
                headers: {
                  "content-type": "application/json",
                  "x-api-key": apiKey,
                  "anthropic-version": ANTHROPIC_VERSION,
                },
                body: JSON.stringify(buildInitialFeasibilityStreamRequest(address)),
              });

              if (!upstream.ok || !upstream.body) {
                await finishError(`Anthropic ${upstream.status}: ${await upstream.text()}`);
                return;
              }

              const reader = upstream.body.getReader();
              upstreamReader = reader;
              const decoder = new TextDecoder();
              let buffer = "";
              const blocks = new Map<number, { type: string; name?: string; json: string }>();
              let emitted: Record<string, unknown> | null = null;

              const handleEvent = (eventType: string, dataStr: string) => {
                let payload: Record<string, unknown>;
                try {
                  payload = JSON.parse(dataStr);
                } catch {
                  return;
                }
                switch (eventType) {
                  case "content_block_start": {
                    const index = payload.index as number;
                    const block = payload.content_block as { type: string; name?: string } | undefined;
                    if (!block) return;
                    blocks.set(index, { type: block.type, name: block.name, json: "" });
                    debug.stream_block_types.push(block.name ? `${block.type}:${block.name}` : block.type);
                    if (block.type === "server_tool_use" && block.name === "web_search") {
                      emit({ type: "status", message: "Searching for the municipal zoning code…" });
                    } else if (block.type === "server_tool_use" && block.name === "web_fetch") {
                      emit({ type: "status", message: "Fetching the code page…" });
                    }
                    return;
                  }
                  case "message_delta": {
                    // Cumulative usage (incl. server_tool_use counts) rides on
                    // message_delta as the turn progresses.
                    const usage = payload.usage as { server_tool_use?: ServerToolUse } | undefined;
                    if (usage?.server_tool_use) {
                      // message_delta usage is cumulative, so overwrite rather
                      // than add for the stream's own contribution.
                      debug.web_search_requests = usage.server_tool_use.web_search_requests ?? debug.web_search_requests;
                      debug.web_fetch_requests = usage.server_tool_use.web_fetch_requests ?? debug.web_fetch_requests;
                    }
                    // The final message_delta carries stop_reason — the only
                    // way to tell a clean end_turn from max_tokens/pause_turn
                    // when the stream ends without emitting.
                    const delta = payload.delta as { stop_reason?: string | null } | undefined;
                    if (delta?.stop_reason) debug.stream_stop_reason = delta.stop_reason;
                    return;
                  }
                  case "content_block_delta": {
                    const index = payload.index as number;
                    const delta = payload.delta as { type: string; partial_json?: string } | undefined;
                    if (delta?.type === "input_json_delta" && typeof delta.partial_json === "string") {
                      const b = blocks.get(index);
                      if (b) b.json += delta.partial_json;
                    }
                    return;
                  }
                  case "content_block_stop": {
                    const index = payload.index as number;
                    const b = blocks.get(index);
                    if (b?.type === "tool_use" && b.name === INITIAL_FEASIBILITY_TOOL.name) {
                      try {
                        emitted = JSON.parse(b.json || "{}");
                      } catch (e) {
                        console.error("[feasibility.stream] failed to parse emit tool input", { dealId, error: e });
                      }
                    }
                    return;
                  }
                  case "error": {
                    const err = payload.error as { message?: string } | undefined;
                    throw new Error(err?.message ?? "Anthropic stream error");
                  }
                  default:
                    return;
                }
              };

              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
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
                  handleEvent(eventType, dataLines.join("\n"));
                }
              }

              if (emitted) {
                debug.emitted_via = "stream";
                await finishComplete(emitted);
                return;
              }

              // Streamed pass ended without emitting. Fallback step 1: a
              // non-streaming call that STILL HAS the web tools, so it
              // researches for real instead of answering from memory.
              emit({ type: "status", message: "Finalizing zoning research…" });
              const research = await callAnthropicWithPauseTurns(
                apiKey,
                buildFallbackResearchRequest(address),
                (count) => {
                  debug.fallback_pause_continuations = count;
                  emit({ type: "status", message: "Continuing zoning research…" });
                },
              );
              addToolUsage((research.usage as { server_tool_use?: ServerToolUse } | undefined)?.server_tool_use);
              const researchContent = (research.content ?? []) as ContentBlock[];
              const researchEmit = researchContent.find(
                (b) => b.type === "tool_use" && b.name === INITIAL_FEASIBILITY_TOOL.name,
              );
              if (researchEmit?.input) {
                debug.emitted_via = "fallback_research";
                await finishComplete(researchEmit.input as Record<string, unknown>);
                return;
              }

              // Fallback step 2: step 1 researched but returned text instead of
              // emitting. Force the emit tool, passing step 1's REAL response
              // content back so it emits from what it actually fetched.
              const forced = await callAnthropicNonStreaming(
                apiKey,
                buildForcedEmitFromResponse(address, research.content),
              );
              addToolUsage((forced.usage as { server_tool_use?: ServerToolUse } | undefined)?.server_tool_use);
              const forcedContent = (forced.content ?? []) as ContentBlock[];
              const forcedEmit = forcedContent.find(
                (b) => b.type === "tool_use" && b.name === INITIAL_FEASIBILITY_TOOL.name,
              );
              if (!forcedEmit?.input) {
                await finishError("emit_initial_feasibility returned no structured output");
                return;
              }
              debug.emitted_via = "fallback_forced";
              await finishComplete(forcedEmit.input as Record<string, unknown>);
            } catch (err) {
              const message = err instanceof Error ? err.message : String(err);
              console.error("[feasibility.stream] failed", { dealId, message, err });
              await finishError(message);
            }
          },
          cancel() {
            // Client disconnected — stop reading from Anthropic rather than
            // pulling a full research response nobody will see.
            void upstreamReader?.cancel();
          },
        });

        return new Response(stream, {
          status: 200,
          headers: {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-cache, no-transform",
            connection: "keep-alive",
          },
        });
      },
    },
  },
});
