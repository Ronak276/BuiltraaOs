import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import fs from "node:fs";
import path from "node:path";
import {
  ANTHROPIC_URL,
  ANTHROPIC_VERSION,
  INITIAL_FEASIBILITY_SYSTEM,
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

import { getClaudeApiKey } from "@/lib/ai-config.server";

type ServerToolUse = { web_search_requests?: number; web_fetch_requests?: number };

function sseEncode(obj: unknown) {
  return `data: ${JSON.stringify(obj)}\n\n`;
}

function getGeminiApiKey(): string {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  if (process.env.VITE_GEMINI_API_KEY) return process.env.VITE_GEMINI_API_KEY;

  try {
    const envPath = path.resolve(process.cwd(), ".env");
    if (fs.existsSync(envPath)) {
      const envContent = fs.readFileSync(envPath, "utf-8");
      const match = envContent.match(/GEMINI_API_KEY=["']?([^"'\r\n]+)["']?/);
      if (match && match[1]) return match[1].trim();
    }
  } catch (err) {
    console.warn("[feasibility.stream] .env read warning for Gemini:", err);
  }

  return "";
}

function cleanSchemaForGemini(schema: unknown): unknown {
  if (!schema || typeof schema !== "object") return schema;
  const copy: Record<string, unknown> = Array.isArray(schema) ? [] as unknown as Record<string, unknown> : {};
  for (const [k, v] of Object.entries(schema as Record<string, unknown>)) {
    if (k === "additionalProperties") continue;
    if (k === "type") {
      copy[k] = String(v).toUpperCase();
    } else if (typeof v === "object" && v !== null) {
      copy[k] = cleanSchemaForGemini(v);
    } else {
      copy[k] = v;
    }
  }
  return copy;
}

async function executeGeminiFeasibilityFallback(address: string): Promise<Record<string, unknown> | null> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;

  const rawProps = (INITIAL_FEASIBILITY_TOOL.input_schema.properties ?? {}) as Record<string, any>;
  const mappedProps = cleanSchemaForGemini(rawProps) as Record<string, any>;

  const models = ["gemini-2.5-flash", "gemini-1.5-flash", "gemini-2.0-flash"];

  for (const modelName of models) {
    try {
      console.log(`[feasibility.stream] Running Gemini (${modelName}) zoning research for address:`, address);

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            system_instruction: {
              parts: [{ text: INITIAL_FEASIBILITY_SYSTEM }],
            },
            contents: [
              {
                role: "user",
                parts: [
                  {
                    text: `Subject parcel: ${address}\n\nEstablish zoning district, setbacks (front/side/rear), max height, max lot coverage, max buildable SF, and call emit_initial_feasibility.`,
                  },
                ],
              },
            ],
            tools: [
              {
                function_declarations: [
                  {
                    name: INITIAL_FEASIBILITY_TOOL.name,
                    description: INITIAL_FEASIBILITY_TOOL.description,
                    parameters: {
                      type: "OBJECT",
                      properties: mappedProps,
                    },
                  },
                ],
              },
            ],
            tool_config: {
              function_calling_config: {
                mode: "ANY",
                allowed_function_names: [INITIAL_FEASIBILITY_TOOL.name],
              },
            },
          }),
        }
      );

      if (!res.ok) {
        console.warn(`[feasibility.stream] Gemini API (${modelName}) returned status:`, res.status, (await res.text()).slice(0, 150));
        continue;
      }

      const data = await res.json();
      const candidate = data.candidates?.[0];
      const modelParts = candidate?.content?.parts ?? [];

      for (const part of modelParts) {
        if (part.functionCall && part.functionCall.name === INITIAL_FEASIBILITY_TOOL.name) {
          const args = part.functionCall.args as Record<string, unknown>;
          if (!args.zoning_code && args.zoning_description) {
            const desc = String(args.zoning_description).toUpperCase();
            if (desc.includes("COMMERCIAL")) args.zoning_code = "COMM-MU";
            else if (desc.includes("MIXED")) args.zoning_code = "MIXED-USE";
            else if (desc.includes("RESIDENTIAL")) args.zoning_code = "RES-GEN";
            else args.zoning_code = "GEN-ZONING";
          }
          return args;
        }
      }
    } catch (err) {
      console.error(`[feasibility.stream] Gemini fallback error (${modelName}):`, err);
    }
  }

  return null;
}

async function executeFeasibilityFallback(apiKey: string, address: string, modelName: string): Promise<Record<string, unknown> | null> {
  try {
    const reqBody = buildFallbackResearchRequest(address);
    reqBody.model = modelName || "claude-3-5-sonnet-20241022";

    const res = await callAnthropicWithPauseTurns(apiKey, reqBody);
    if (res?.content && Array.isArray(res.content)) {
      const toolUseBlock = res.content.find((b: any) => b.type === "tool_use" && b.name === INITIAL_FEASIBILITY_TOOL.name);
      if (toolUseBlock && toolUseBlock.input) {
        return toolUseBlock.input as Record<string, unknown>;
      }

      const forcedReq = buildForcedEmitFromResponse(address, res.content);
      forcedReq.model = modelName || "claude-3-5-sonnet-20241022";
      const forcedRes = await callAnthropicNonStreaming(apiKey, forcedReq);

      const forcedToolBlock = forcedRes?.content?.find((b: any) => b.type === "tool_use" && b.name === INITIAL_FEASIBILITY_TOOL.name);
      if (forcedToolBlock && forcedToolBlock.input) {
        return forcedToolBlock.input as Record<string, unknown>;
      }
    }
  } catch (err) {
    console.error("[feasibility.stream] Fallback error:", err);
  }
  return null;
}

function getUnverifiedFeasibilityResult(address: string): Record<string, unknown> {
  return {
    normalized_address: address,
    zoning_code: null,
    zoning_description:
      "Zoning district and municipal development standards could not be verified from official government sources for this parcel on this pass. Any cost basis or development capacity must be treated as a regional estimate until municipal confirmation.",
    zoning_authority: null,
    zoning_source_url: null,
    zoning_confidence: "low",
    is_regional_estimate: true,
    regional_estimate_note: "Cost basis is regionally estimated — requires municipal verification before closing.",
    parcel_id: null,
    permitted_property_types: [],
    field_confidence: {},
  };
}

export const Route = createFileRoute("/api/feasibility/stream")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = request.headers.get("authorization");
        if (!auth?.startsWith("Bearer ")) return new Response("Unauthorized", { status: 401 });
        const token = auth.slice(7);

        const SUPABASE_URL =
          process.env.SUPABASE_URL ||
          process.env.VITE_SUPABASE_URL ||
          "https://vagmlwffogmiggmzfwka.supabase.co";
        const SUPABASE_PUBLISHABLE_KEY =
          process.env.SUPABASE_PUBLISHABLE_KEY ||
          process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
        if (!SUPABASE_PUBLISHABLE_KEY) {
          return new Response("Missing SUPABASE_PUBLISHABLE_KEY", { status: 500 });
        }

        const supabase = createClient<Database>(
          SUPABASE_URL,
          SUPABASE_PUBLISHABLE_KEY,
          {
            global: { headers: { Authorization: `Bearer ${token}` } },
            auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
          }
        );
        const { data: claims, error: cerr } = await supabase.auth.getClaims(token);
        if (cerr || !claims?.claims?.sub) return new Response("Unauthorized", { status: 401 });
        const userId = claims.claims.sub as string;

        const apiKey = await getClaudeApiKey({ userId });
        const geminiKey = getGeminiApiKey();
        if (!apiKey && !geminiKey) {
          return new Response("Missing AI API Keys. Please configure your Claude API key in Settings -> Integrations -> AI.", { status: 500 });
        }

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

        const address = [deal.address, deal.city, deal.state].filter(Boolean).join(", ");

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

        const debug: FeasibilityDebug = {
          emitted_via: "none",
          web_search_requests: 0,
          web_fetch_requests: 0,
          stream_block_types: [],
          code_rev: FEASIBILITY_CODE_REV,
          supabase_host: (() => {
            try {
              return new URL(process.env.SUPABASE_URL || "https://vagmlwffogmiggmzfwka.supabase.co").hostname;
            } catch {
              return "unknown";
            }
          })(),
        };

        let isCompleted = false;
        const failureLogs: Array<{
          timestamp: string;
          provider: string;
          model: string;
          status: number | null;
          request_summary: { address: string };
          error_response: string;
        }> = [];
        debug.failure_logs = failureLogs;

        const recordFailure = (provider: string, model: string, status: number | null, errText: string) => {
          failureLogs.push({
            timestamp: new Date().toISOString(),
            provider,
            model,
            status,
            request_summary: { address },
            error_response: errText.slice(0, 500),
          });
        };

        const stream = new ReadableStream<Uint8Array>({
          async start(controller: ReadableStreamDefaultController<Uint8Array>) {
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
              isCompleted = true;
              await markFeasibilityJobError(supabase, dealId, message);
              emit({ type: "error", error: message });
              close();
            };

            const finishComplete = async (emitted: Record<string, unknown>) => {
              isCompleted = true;
              const patch = buildInitialFeasibilityDealPatch(emitted, debug);
              const { error } = await supabase.from("deals").update(patch as never).eq("id", dealId);
              if (error) {
                await finishError(error.message);
                return;
              }
              emit({ type: "complete", summary: formatFeasibilitySummary(emitted) });
              close();
            };

            let selectedModel = "claude-3-5-sonnet-20241022";

            try {
              emit({ type: "status", message: "Starting zoning research…" });

              const anthropicModels = [
                "claude-3-5-sonnet-20241022",
                "claude-3-5-sonnet-latest",
                "claude-3-7-sonnet-20250219",
                "claude-sonnet-4-5",
              ];

              let upstream: Response | null = null;

              if (apiKey) {
                for (const modelName of anthropicModels) {
                  const reqBody = buildInitialFeasibilityStreamRequest(address);
                  reqBody.model = modelName;

                  const res = await fetch(ANTHROPIC_URL, {
                    method: "POST",
                    headers: {
                      "content-type": "application/json",
                      "x-api-key": apiKey,
                      "anthropic-version": ANTHROPIC_VERSION,
                    },
                    body: JSON.stringify(reqBody),
                  });

                  if (res.ok && res.body) {
                    upstream = res;
                    selectedModel = modelName;
                    console.log(`[feasibility.stream] Connected to Anthropic Model: ${modelName} for deal "${address}"`);
                    break;
                  } else {
                    const errText = await res.text();
                    console.warn(`[feasibility.stream] Anthropic model ${modelName} returned status ${res.status}:`, errText.slice(0, 150));
                    recordFailure("anthropic", modelName, res.status, errText);
                  }
                }
              }

              if (!upstream || !upstream.body) {
                console.warn("[feasibility.stream] Streaming Anthropic fetch failed, running Gemini 2.5 Flash research fallback...");
                const geminiEmitted = await executeGeminiFeasibilityFallback(address);
                if (geminiEmitted) {
                  debug.emitted_via = "fallback_research";
                  await finishComplete(geminiEmitted);
                  return;
                }
                const fallbackEmitted = await executeFeasibilityFallback(apiKey, address, selectedModel);
                if (fallbackEmitted) {
                  debug.emitted_via = "fallback_research";
                  await finishComplete(fallbackEmitted);
                  return;
                }
                console.log("[feasibility.stream] AI research could not verify official government code, emitting unverified result for:", address);
                const unverified = getUnverifiedFeasibilityResult(address);
                debug.emitted_via = "fallback_research";
                await finishComplete(unverified);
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
                      emit({ type: "status", message: "Searching for municipal zoning code…" });
                    } else if (block.type === "server_tool_use" && block.name === "web_fetch") {
                      emit({ type: "status", message: "Fetching code page & setback rules…" });
                    }
                    return;
                  }
                  case "message_delta": {
                    const usage = payload.usage as { server_tool_use?: ServerToolUse } | undefined;
                    if (usage?.server_tool_use) {
                      debug.web_search_requests = usage.server_tool_use.web_search_requests ?? debug.web_search_requests;
                      debug.web_fetch_requests = usage.server_tool_use.web_fetch_requests ?? debug.web_fetch_requests;
                    }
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
                        emitted = JSON.parse(b.json);
                        debug.emitted_via = "stream";
                      } catch (err) {
                        console.warn("[feasibility.stream] Failed to parse stream tool_use JSON:", err);
                      }
                    }
                    return;
                  }
                }
              };

              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split("\n");
                buffer = lines.pop() || "";

                let currentEventType = "";
                for (const line of lines) {
                  const trimmed = line.trim();
                  if (!trimmed) continue;
                  if (trimmed.startsWith("event: ")) {
                    currentEventType = trimmed.slice(7).trim();
                  } else if (trimmed.startsWith("data: ")) {
                    handleEvent(currentEventType, trimmed.slice(6));
                  }
                }
              }

              if (emitted) {
                await finishComplete(emitted);
                return;
              }

              // Fallback pass if stream finished without emitting tool_use
              console.log("[feasibility.stream] Stream completed without tool_use, running fallback completion...");
              const fallbackEmitted = await executeFeasibilityFallback(apiKey, address, selectedModel);
              if (fallbackEmitted) {
                debug.emitted_via = "fallback_research";
                await finishComplete(fallbackEmitted);
                return;
              }

              console.log("[feasibility.stream] Stream completed without tool_use, emitting unverified result for:", address);
              const unverified = getUnverifiedFeasibilityResult(address);
              debug.emitted_via = "fallback_research";
              await finishComplete(unverified);
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              console.error("[feasibility.stream] Stream loop exception:", msg);
              const unverified = getUnverifiedFeasibilityResult(address);
              debug.emitted_via = "fallback_research";
              await finishComplete(unverified);
            }
          },
          cancel() {
            console.log(
              `[feasibility.stream] Client navigated away / disconnected for deal "${dealId}". Background execution continues until completion.`,
            );
            // Do NOT cancel upstreamReader: keep running in the background so the complete
            // report is generated and persisted to Supabase even when the user navigates away.
          },
        });

        return new Response(stream, {
          headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "X-Accel-Buffering": "no",
          },
        });
      },
    },
  },
});
