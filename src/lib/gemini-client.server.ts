import fs from "node:fs";
import path from "node:path";

export const GEMINI_MODEL = "gemini-3.5-flash-lite";

function stripQuotes(val: string): string {
  const t = val.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1).trim();
  }
  return t;
}

function isPlaceholderKey(key: string): boolean {
  const lower = key.toLowerCase();
  return (
    !key ||
    lower.includes("your_anthropic_api_key") ||
    lower.includes("your_gemini_api_key") ||
    lower.includes("placeholder")
  );
}

/**
 * Resolves the active Gemini API key from (in order):
 * 1. Explicit non-placeholder Gemini key passed in (e.g. if it starts with AIza / AQ.)
 * 2. process.env.GEMINI_API_KEY / VITE_GEMINI_API_KEY
 * 3. .env file on disk
 */
export function getGeminiApiKey(overrideKey?: string): string {
  if (overrideKey) {
    const clean = stripQuotes(overrideKey);
    // Ignore Anthropic keys or placeholders if a caller passes the old key variable
    if (clean && !isPlaceholderKey(clean) && !clean.startsWith("sk-ant-")) {
      return clean;
    }
  }

  const envKey = stripQuotes(process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || "");
  if (envKey && !isPlaceholderKey(envKey)) return envKey;

  try {
    const envPath = path.resolve(process.cwd(), ".env");
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, "utf8");
      const match = content.match(/^(?:VITE_)?GEMINI_API_KEY=(.+)$/m);
      if (match?.[1]) {
        const diskKey = stripQuotes(match[1]);
        if (diskKey && !isPlaceholderKey(diskKey)) return diskKey;
      }
    }
  } catch {
    // ignore fs read errors
  }

  return "";
}

function sanitizeSchema(schema: unknown): unknown {
  if (!schema || typeof schema !== "object") return schema;
  if (Array.isArray(schema)) return schema.map(sanitizeSchema);

  const obj = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === "$schema" || k === "additionalProperties" || k === "default") continue;
    if (k === "type" && Array.isArray(v)) {
      const nonNull = v.find((t) => t !== "null");
      out[k] = nonNull ?? "string";
      continue;
    }
    out[k] = sanitizeSchema(v);
  }
  return out;
}

function convertMessages(
  messages: Array<{ role: string; content: unknown }>,
): Array<{ role: "user" | "model"; parts: Array<Record<string, unknown>> }> {
  const toolNameById = new Map<string, string>();
  const contents: Array<{ role: "user" | "model"; parts: Array<Record<string, unknown>> }> = [];

  for (const msg of messages || []) {
    const role: "user" | "model" = msg.role === "assistant" || msg.role === "model" ? "model" : "user";
    const parts: Array<Record<string, unknown>> = [];

    if (typeof msg.content === "string") {
      if (msg.content.trim()) parts.push({ text: msg.content });
    } else if (Array.isArray(msg.content)) {
      for (const block of msg.content) {
        if (!block || typeof block !== "object") continue;
        const b = block as Record<string, unknown>;
        if (b.type === "text" && typeof b.text === "string") {
          if (b.text.length > 0) parts.push({ text: b.text });
        } else if ((b.type === "image" || b.type === "document") && b.source && typeof b.source === "object") {
          const src = b.source as Record<string, unknown>;
          if (src.type === "base64" && typeof src.data === "string") {
            parts.push({
              inlineData: {
                mimeType: (src.media_type as string) || (b.type === "document" ? "application/pdf" : "image/png"),
                data: src.data,
              },
            });
          }
        } else if (b.type === "tool_use" && typeof b.name === "string") {
          if (typeof b.id === "string") toolNameById.set(b.id, b.name);
          parts.push({
            functionCall: {
              name: b.name,
              args: (b.input && typeof b.input === "object" ? b.input : {}) as Record<string, unknown>,
            },
          });
        } else if (b.type === "tool_result") {
          const toolName = (typeof b.tool_use_id === "string" && toolNameById.get(b.tool_use_id)) || "tool";
          let resultText = "";
          if (typeof b.content === "string") {
            resultText = b.content;
          } else if (Array.isArray(b.content)) {
            resultText = b.content
              .map((c: any) => (c?.type === "text" ? c.text : JSON.stringify(c)))
              .join("\n");
          } else {
            resultText = JSON.stringify(b.content ?? {});
          }
          parts.push({
            functionResponse: {
              name: toolName,
              response: { result: resultText },
            },
          });
        }
      }
    }

    if (parts.length === 0) continue;

    // Merge consecutive turns of the same role for Gemini API compliance
    const prev = contents[contents.length - 1];
    if (prev && prev.role === role) {
      prev.parts.push(...parts);
    } else {
      contents.push({ role, parts });
    }
  }

  return contents;
}

function buildAnthropicSseFromResponse(anthropicJson: {
  id: string;
  model: string;
  content: Array<Record<string, unknown>>;
  stop_reason: string;
  usage: { input_tokens: number; output_tokens: number };
}): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const emit = (controller: ReadableStreamDefaultController<Uint8Array>, event: string, data: unknown) => {
    controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  };

  return new ReadableStream<Uint8Array>({
    start(controller) {
      emit(controller, "message_start", {
        type: "message_start",
        message: {
          id: anthropicJson.id,
          type: "message",
          role: "assistant",
          model: anthropicJson.model,
          content: [],
          stop_reason: null,
          usage: { input_tokens: anthropicJson.usage.input_tokens, output_tokens: 0 },
        },
      });

      anthropicJson.content.forEach((block, index) => {
        if (block.type === "text") {
          const text = String(block.text ?? "");
          emit(controller, "content_block_start", {
            type: "content_block_start",
            index,
            content_block: { type: "text", text: "" },
          });
          if (text) {
            emit(controller, "content_block_delta", {
              type: "content_block_delta",
              index,
              delta: { type: "text_delta", text },
            });
          }
          emit(controller, "content_block_stop", { type: "content_block_stop", index });
        } else if (block.type === "tool_use") {
          emit(controller, "content_block_start", {
            type: "content_block_start",
            index,
            content_block: {
              type: "tool_use",
              id: block.id,
              name: block.name,
              input: {},
            },
          });
          emit(controller, "content_block_delta", {
            type: "content_block_delta",
            index,
            delta: {
              type: "input_json_delta",
              partial_json: JSON.stringify(block.input ?? {}),
            },
          });
          emit(controller, "content_block_stop", { type: "content_block_stop", index });
        }
      });

      emit(controller, "message_delta", {
        type: "message_delta",
        delta: { stop_reason: anthropicJson.stop_reason, stop_sequence: null },
        usage: { output_tokens: anthropicJson.usage.output_tokens },
      });
      emit(controller, "message_stop", { type: "message_stop" });
      controller.close();
    },
  });
}

/**
 * Accepts an Anthropic Messages API request body and executes it against
 * Google Gemini (`gemini-2.5-flash`) using `GEMINI_API_KEY`, returning an
 * Anthropic-compatible `Response` (JSON or SSE stream).
 */
export async function fetchGeminiMessages(
  anthropicBody: Record<string, unknown>,
  apiKeyOverride?: string,
): Promise<Response> {
  const apiKey = getGeminiApiKey(apiKeyOverride);
  if (!apiKey) {
    return new Response(
      JSON.stringify({ error: { message: "Missing GEMINI_API_KEY in environment." } }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }

  const contents = convertMessages((anthropicBody.messages as Array<{ role: string; content: unknown }>) || []);

  let systemText = "";
  if (typeof anthropicBody.system === "string") {
    systemText = anthropicBody.system;
  } else if (Array.isArray(anthropicBody.system)) {
    systemText = anthropicBody.system
      .map((s: any) => (typeof s?.text === "string" ? s.text : ""))
      .filter(Boolean)
      .join("\n\n");
  }

  const rawTools = Array.isArray(anthropicBody.tools) ? (anthropicBody.tools as Array<Record<string, unknown>>) : [];
  const functionDeclarations = rawTools
    .filter((t) => typeof t?.name === "string" && t.input_schema && typeof t.input_schema === "object")
    .map((t) => ({
      name: t.name as string,
      description: typeof t.description === "string" ? t.description : "",
      parameters: sanitizeSchema(t.input_schema),
    }));

  const geminiPayload: Record<string, unknown> = {
    contents: contents.length > 0 ? contents : [{ role: "user", parts: [{ text: "Hello" }] }],
    generationConfig: {
      maxOutputTokens: typeof anthropicBody.max_tokens === "number" ? anthropicBody.max_tokens : 4096,
      ...(typeof anthropicBody.temperature === "number" ? { temperature: anthropicBody.temperature } : {}),
    },
  };

  if (systemText.trim()) {
    geminiPayload.systemInstruction = { parts: [{ text: systemText }] };
  }

  if (functionDeclarations.length > 0) {
    geminiPayload.tools = [{ functionDeclarations }];
    const tc = anthropicBody.tool_choice as Record<string, unknown> | undefined;
    if (tc?.type === "tool" && typeof tc.name === "string") {
      geminiPayload.toolConfig = {
        functionCallingConfig: { mode: "ANY", allowedFunctionNames: [tc.name] },
      };
    } else if (tc?.type === "any") {
      geminiPayload.toolConfig = { functionCallingConfig: { mode: "ANY" } };
    } else {
      geminiPayload.toolConfig = { functionCallingConfig: { mode: "AUTO" } };
    }
  } else if (rawTools.some((t) => String(t?.type || "").startsWith("web_search") || t?.name === "web_search")) {
    geminiPayload.tools = [{ googleSearch: {} }];
  }

  const models = [GEMINI_MODEL, "gemini-3.5-flash", "gemini-2.5-flash"];
  let gRes: Response | null = null;
  let lastErrText = "";

  for (const model of models) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    try {
      gRes = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(geminiPayload),
        signal: AbortSignal.timeout(25000),
      });

      if (gRes.ok) break;
      lastErrText = await gRes.text();
      if (gRes.status !== 503 && gRes.status !== 429 && gRes.status !== 404) {
        break;
      }
    } catch (err) {
      lastErrText = err instanceof Error ? err.message : String(err);
    }
  }

  if (!gRes || !gRes.ok) {
    const status = gRes?.status ?? 503;
    return new Response(
      JSON.stringify({ error: { message: `Gemini API error (${status}): ${lastErrText.slice(0, 400)}` } }),
      { status, headers: { "Content-Type": "application/json" } },
    );
  }

  const gJson = (await gRes.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string; functionCall?: { name: string; args?: Record<string, unknown> } }> };
      finishReason?: string;
    }>;
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  };

  const parts = gJson.candidates?.[0]?.content?.parts ?? [];
  const content: Array<Record<string, unknown>> = [];
  let hasToolUse = false;

  for (const part of parts) {
    if (typeof part.text === "string" && part.text.length > 0) {
      content.push({ type: "text", text: part.text });
    } else if (part.functionCall?.name) {
      hasToolUse = true;
      content.push({
        type: "tool_use",
        id: `toolu_${Math.random().toString(36).slice(2, 12)}`,
        name: part.functionCall.name,
        input: part.functionCall.args ?? {},
      });
    }
  }

  if (content.length === 0) {
    content.push({ type: "text", text: "" });
  }

  const anthropicJson = {
    id: `msg_${Math.random().toString(36).slice(2, 14)}`,
    type: "message",
    role: "assistant",
    model: GEMINI_MODEL,
    content,
    stop_reason: hasToolUse ? "tool_use" : "end_turn",
    usage: {
      input_tokens: gJson.usageMetadata?.promptTokenCount ?? 0,
      output_tokens: gJson.usageMetadata?.candidatesTokenCount ?? 0,
    },
  };

  if (anthropicBody.stream === true) {
    return new Response(buildAnthropicSseFromResponse(anthropicJson), {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      },
    });
  }

  return new Response(JSON.stringify(anthropicJson), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}
