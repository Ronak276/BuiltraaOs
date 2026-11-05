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

function tryRepairJson(jsonStr: string): Record<string, unknown> | null {
  let s = jsonStr.trim();
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {}

  let inString = false;
  let escaped = false;
  const stack: string[] = [];

  for (let i = 0; i < s.length; i++) {
    const char = s[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === '\\') {
      escaped = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (char === '{' || char === '[') {
        stack.push(char);
      } else if (char === '}' && stack[stack.length - 1] === '{') {
        stack.pop();
      } else if (char === ']' && stack[stack.length - 1] === '[') {
        stack.pop();
      }
    }
  }

  let repaired = s;
  if (inString) repaired += '"';

  repaired = repaired.replace(/,\s*"[^"]*"?\s*$/, "");
  repaired = repaired.replace(/,\s*$/, "");
  repaired = repaired.replace(/:\s*$/, ": null");

  while (stack.length > 0) {
    const open = stack.pop();
    if (open === '{') repaired += '}';
    else if (open === '[') repaired += ']';
  }

  try {
    return JSON.parse(repaired);
  } catch {
    const result: Record<string, unknown> = {};
    // Strip out field_confidence object block so regex never matches keys/values inside field_confidence
    const strippedS = s.replace(/"field_confidence"\s*:\s*\{[^}]*\}/g, "");
    const CONFIDENCE_VALUES = new Set([
      "assumption",
      "estimate",
      "verified",
      "null",
      "none",
      "n/a",
      "unknown",
      "undefined",
      "unverified",
      "pending",
    ]);

    const zoningMatch = strippedS.match(/"zoning_code"\s*:\s*"([^"]+)"/);
    if (zoningMatch) {
      const candidate = zoningMatch[1].trim();
      if (!CONFIDENCE_VALUES.has(candidate.toLowerCase()) && candidate.length <= 25) {
        result.zoning_code = candidate;
      }
    }
    const addrMatch = strippedS.match(/"normalized_address"\s*:\s*"([^"]+)"/);
    if (addrMatch) result.normalized_address = addrMatch[1];
    const parcelMatch = strippedS.match(/"parcel_id"\s*:\s*"([^"]+)"/);
    if (parcelMatch) result.parcel_id = parcelMatch[1];
    const descMatch = strippedS.match(/"zoning_description"\s*:\s*"([^"]+)/);
    if (descMatch) {
      const candidateDesc = descMatch[1].trim();
      if (!CONFIDENCE_VALUES.has(candidateDesc.toLowerCase())) {
        result.zoning_description = candidateDesc;
      }
    }
    const urlMatch = strippedS.match(/"zoning_source_url"\s*:\s*"([^"]+)"/);
    if (urlMatch) result.zoning_source_url = urlMatch[1];

    const frontMatch = strippedS.match(/"front"\s*:\s*"?([0-9.]+)/i);
    const sideMatch = strippedS.match(/"side"\s*:\s*"?([0-9.]+)/i);
    const rearMatch = strippedS.match(/"rear"\s*:\s*"?([0-9.]+)/i);
    if (frontMatch || sideMatch || rearMatch) {
      result.setbacks = {
        front: frontMatch ? parseFloat(frontMatch[1]) : null,
        side: sideMatch ? parseFloat(sideMatch[1]) : null,
        rear: rearMatch ? parseFloat(rearMatch[1]) : null,
      };
    }

    const heightMatch = strippedS.match(/"max_height_ft"\s*:\s*"?([0-9.]+)/i);
    if (heightMatch) result.max_height_ft = parseFloat(heightMatch[1]);

    const covMatch = strippedS.match(/"max_lot_coverage_pct"\s*:\s*"?([0-9.]+)/i);
    if (covMatch) result.max_lot_coverage_pct = parseFloat(covMatch[1]);

    const bldMatch = strippedS.match(/"max_buildable_sf"\s*:\s*"?([0-9.]+)/i);
    if (bldMatch) result.max_buildable_sf = parseFloat(bldMatch[1]);

    const lotSizeMatch = strippedS.match(/"lot_size_sf"\s*:\s*"?([0-9.]+)/i);
    if (lotSizeMatch) {
      result.county_property_data = {
        lot_size_sf: parseFloat(lotSizeMatch[1]),
      };
    }

    const confMatch = strippedS.match(/"zoning_confidence"\s*:\s*"([^"]+)"/);
    if (confMatch) result.zoning_confidence = confMatch[1];

    const outcomeMatch = strippedS.match(/"research_outcome"\s*:\s*"([^"]+)/);
    if (outcomeMatch) result.research_outcome = outcomeMatch[1].trim();

    const authorityMatch = strippedS.match(/"governing_authority"\s*:\s*"([^"]+)/);
    if (authorityMatch) result.governing_authority = authorityMatch[1].trim();

    const notesMatch = strippedS.match(/"planner_notes"\s*:\s*"([^"]+)/);
    if (notesMatch) result.planner_notes = notesMatch[1].trim();

    const unblockMatch = strippedS.match(/"unblocking_requirements"\s*:\s*"([^"]+)/);
    if (unblockMatch) result.unblocking_requirements = unblockMatch[1].trim();

    const statusMatch = strippedS.match(/"address_match_status"\s*:\s*"([^"]+)"/);
    if (statusMatch) result.address_match_status = statusMatch[1].trim();

    if (result.zoning_code || result.normalized_address || result.research_outcome) return result;
    return null;
  }
}

async function executeFeasibilityFallback(apiKey: string, address: string, modelName: string): Promise<Record<string, unknown> | null> {
  try {
    const reqBody = buildFallbackResearchRequest(address);
    reqBody.model = modelName || "claude-sonnet-5-5";

    const res = await callAnthropicWithPauseTurns(apiKey, reqBody);
    if (res?.content && Array.isArray(res.content)) {
      const toolUseBlock = res.content.find((b: any) => b.type === "tool_use" && b.name === INITIAL_FEASIBILITY_TOOL.name);
      if (toolUseBlock && toolUseBlock.input) {
        return toolUseBlock.input as Record<string, unknown>;
      }

      const forcedReq = buildForcedEmitFromResponse(address, res.content);
      forcedReq.model = modelName || "claude-sonnet-5-5";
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
        let userId: string | null = null;
        try {
          if (typeof supabase.auth.getClaims === 'function') {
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
        if (!userId && token) {
          try {
            const parts = token.split('.');
            if (parts.length >= 2) {
              const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
              if (payload?.sub) userId = payload.sub;
            }
          } catch {}
        }
        if (!userId) return new Response("Unauthorized", { status: 401 });

        const apiKey = await getClaudeApiKey({ userId });
        if (!apiKey) {
          return new Response("Missing Claude API Key. Please configure your Claude API key in Settings -> Integrations -> AI.", { status: 500 });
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

        // Clean out custom lot or project designations (e.g. "20616 91st Ave S - Kent 14 Lot 3" -> "20616 91st Ave S")
        // so county assessor / GIS search tools can accurately resolve the physical parcel.
        const cleanStreet = deal.address
          .replace(/\s*[-–—]\s*(?:lot|unit|suite|bldg|building|phase|parcel|tract|kent)\b.*$/i, "")
          .replace(/\s+(?:lot|unit|ste|suite|bldg|building|phase|parcel|tract)\s+#?[0-9a-zA-Z-]+$/i, "")
          .trim() || deal.address;

        const address = [cleanStreet, deal.city, deal.state].filter(Boolean).join(", ");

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
              
              // Automatically attach Foreman Feasibility Report document into deals.documents under folder "Foreman"
              try {
                const { data: currentDeal } = await supabase
                  .from("deals")
                  .select("documents, address")
                  .eq("id", dealId)
                  .maybeSingle();

                const existingDocs = Array.isArray(currentDeal?.documents) ? currentDeal.documents : [];
                const reportFileName = `Feasibility_Report_${(currentDeal?.address || address || "Property").replace(/[^a-zA-Z0-9]/g, "_").slice(0, 30)}.pdf`;

                const foremanDoc = {
                  id: `doc_foreman_${Date.now()}`,
                  name: reportFileName,
                  folder: "Foreman",
                  category: "Feasibility & Zoning",
                  kind: "report",
                  source: "Foreman AI",
                  added_at: new Date().toISOString(),
                  notes: "Automated municipal zoning code, buildable envelope and feasibility evaluation generated by Foreman.",
                };

                (patch as any).documents = [foremanDoc, ...existingDocs.filter((d: any) => d.name !== reportFileName)];
              } catch (e) {
                console.warn("[feasibility.stream] Could not register Foreman document in vault:", e);
              }

              const { error } = await supabase.from("deals").update(patch as never).eq("id", dealId);
              if (error) {
                await finishError(error.message);
                return;
              }
              const summaryData = (patch.feasibility_data && typeof patch.feasibility_data === "object")
                ? (patch.feasibility_data as Record<string, unknown>)
                : emitted;
              emit({ type: "complete", summary: formatFeasibilitySummary(summaryData) });
              close();
            };

            let selectedModel = "claude-sonnet-5-5";

            try {
              emit({ type: "status", message: "Starting zoning research with Claude…" });

              const anthropicModels = [
                "claude-sonnet-5-5",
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
                console.warn("[feasibility.stream] Streaming Anthropic fetch failed, running Claude non-streaming fallback...");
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
                        console.warn("[feasibility.stream] Direct JSON.parse failed, attempting repair for stream tool_use JSON:", err);
                        const repaired = tryRepairJson(b.json);
                        if (repaired && (repaired.zoning_code || repaired.normalized_address)) {
                          emitted = repaired;
                          debug.emitted_via = "stream";
                          console.log("[feasibility.stream] Successfully repaired partial stream tool_use JSON!");
                        }
                      }
                    }
                    return;
                  }
                }
              };

              // Watchdog timer: If streaming takes more than 18 seconds without completion,
              // abort streaming and trigger fallback completion to prevent hanging jobs forever.
              let streamTimeoutId: NodeJS.Timeout | null = null;
              let isTimedOut = false;

              const readWithTimeout = async () => {
                const streamPromise = (async () => {
                  while (true) {
                    if (isTimedOut) break;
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
                })();

                const timeoutPromise = new Promise<void>((resolve) => {
                  streamTimeoutId = setTimeout(() => {
                    isTimedOut = true;
                    console.warn(`[feasibility.stream] 18s watchdog expired for "${address}". Aborting stream and running fallback.`);
                    try { reader.cancel(); } catch {}
                    resolve();
                  }, 18000);
                });

                await Promise.race([streamPromise, timeoutPromise]);
                if (streamTimeoutId) clearTimeout(streamTimeoutId);
              };

              await readWithTimeout();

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
