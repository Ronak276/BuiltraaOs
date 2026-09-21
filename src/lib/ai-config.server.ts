import { supabaseAdmin } from "@/integrations/supabase/client.server";

// In-memory cache to prevent repeated database lookups during streaming / tool loops
let cachedApiKey: { key: string; source: "database" | "environment" | "none"; timestamp: number } | null = null;
const CACHE_TTL_MS = 60_000; // 1 minute

export function invalidateClaudeApiKeyCache() {
  cachedApiKey = null;
}

export function maskApiKey(key: string): string {
  if (!key) return "";
  const trimmed = key.trim();
  if (trimmed.length <= 12) return "••••••••";
  const start = trimmed.slice(0, 10);
  const end = trimmed.slice(-4);
  return `${start}••••••••${end}`;
}

/**
 * Checks if the app_settings table exists and is accessible.
 */
export async function isAppSettingsTableReady(): Promise<boolean> {
  try {
    const { error } = await (supabaseAdmin as any)
      .from("app_settings")
      .select("key")
      .limit(1);
    if (error) {
      if (error.code === "42P01" || error.message?.includes("does not exist")) {
        return false;
      }
      // If error is not table-missing, table still exists
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves the active Claude API key with source metadata.
 * 1. Checks app_settings table in Supabase.
 * 2. Checks platform_defaults if userId provided.
 * 3. Fallbacks to process.env.ANTHROPIC_API_KEY.
 */
export async function getClaudeApiKeyWithMeta(options?: { userId?: string; bypassCache?: boolean }): Promise<{
  apiKey: string;
  source: "database" | "environment" | "none";
  maskedKey: string;
  tableReady: boolean;
}> {
  const now = Date.now();
  if (!options?.bypassCache && cachedApiKey && now - cachedApiKey.timestamp < CACHE_TTL_MS) {
    return {
      apiKey: cachedApiKey.key,
      source: cachedApiKey.source,
      maskedKey: maskApiKey(cachedApiKey.key),
      tableReady: true,
    };
  }

  let dbKey = "";
  let tableReady = false;

  // 1. Try reading from app_settings
  try {
    const { data, error } = await (supabaseAdmin as any)
      .from("app_settings")
      .select("value")
      .eq("key", "claude_api_key")
      .maybeSingle();

    if (!error) {
      tableReady = true;
      if (data?.value && typeof data.value === "string") {
        dbKey = data.value.trim();
      }
    } else if (error.code !== "42P01" && !error.message?.includes("does not exist")) {
      // Table exists but maybe some other error
      tableReady = true;
    }
  } catch (err) {
    console.warn("[ai-config.server] app_settings read error:", err);
  }

  // 2. If no app_settings key and userId provided, check platform_defaults (fallback)
  if (!dbKey && options?.userId) {
    try {
      const { data } = await (supabaseAdmin as any)
        .from("platform_defaults")
        .select("claude_api_key")
        .eq("user_id", options.userId)
        .maybeSingle();
      if (data?.claude_api_key && typeof data.claude_api_key === "string") {
        dbKey = data.claude_api_key.trim();
      }
    } catch {
      // Column might not exist, ignore
    }
  }

  if (dbKey) {
    cachedApiKey = { key: dbKey, source: "database", timestamp: now };
    return {
      apiKey: dbKey,
      source: "database",
      maskedKey: maskApiKey(dbKey),
      tableReady,
    };
  }

  // 3. Fallback to environment variable if configured
  const envKey = process.env.ANTHROPIC_API_KEY || process.env.VITE_ANTHROPIC_API_KEY || "";
  if (envKey.trim()) {
    let trimmed = envKey.trim();
    if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
      trimmed = trimmed.slice(1, -1).trim();
    }
    cachedApiKey = { key: trimmed, source: "environment", timestamp: now };
    return {
      apiKey: trimmed,
      source: "environment",
      maskedKey: maskApiKey(trimmed),
      tableReady,
    };
  }

  cachedApiKey = { key: "", source: "none", timestamp: now };
  return {
    apiKey: "",
    source: "none",
    maskedKey: "",
    tableReady,
  };
}

/**
 * Returns the resolved Claude API key string for AI service handlers.
 */
export async function getClaudeApiKey(options?: { userId?: string }): Promise<string> {
  const result = await getClaudeApiKeyWithMeta(options);
  return result.apiKey;
}

/**
 * Saves the Claude API key to the database (app_settings table).
 */
export async function saveClaudeApiKey(
  apiKey: string,
  userId?: string,
): Promise<{ ok: boolean; error?: string }> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    return { ok: false, error: "API key cannot be empty" };
  }

  try {
    const { error } = await (supabaseAdmin as any)
      .from("app_settings")
      .upsert(
        {
          key: "claude_api_key",
          value: trimmed,
          description: "Anthropic Claude API Key for BuildOS AI services",
          updated_at: new Date().toISOString(),
          updated_by: userId || null,
        },
        { onConflict: "key" },
      );

    if (error) {
      if (error.code === "42P01" || error.message?.includes("does not exist")) {
        return {
          ok: false,
          error:
            "The app_settings table does not exist yet. Please run the SQL migration in Supabase SQL editor.",
        };
      }
      return { ok: false, error: error.message };
    }

    invalidateClaudeApiKeyCache();
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Failed to save Claude API key to database" };
  }
}

/**
 * Deletes the Claude API key from the database.
 */
export async function deleteClaudeApiKey(userId?: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const { error } = await (supabaseAdmin as any)
      .from("app_settings")
      .delete()
      .eq("key", "claude_api_key");

    if (error) {
      return { ok: false, error: error.message };
    }

    invalidateClaudeApiKeyCache();
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Failed to delete Claude API key" };
  }
}

/**
 * Tests an Anthropic API key by making a lightweight message call.
 */
export async function testAnthropicKey(apiKey: string): Promise<{
  ok: boolean;
  error?: string;
  model?: string;
  latencyMs?: number;
}> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    return { ok: false, error: "No API key provided to test" };
  }

  const start = Date.now();
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": trimmed,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-5",
        max_tokens: 1,
        messages: [{ role: "user", content: "ping" }],
      }),
    });

    const latencyMs = Date.now() - start;

    if (res.ok) {
      return { ok: true, model: "claude-sonnet-4-5", latencyMs };
    }

    let errDetail = `Anthropic API returned status ${res.status}`;
    try {
      const json = await res.json();
      if (json?.error?.message) {
        errDetail = json.error.message;
      }
    } catch {
      // fallback to status text
      const txt = await res.text().catch(() => "");
      if (txt) errDetail = txt;
    }

    return { ok: false, error: errDetail, latencyMs };
  } catch (err: any) {
    return {
      ok: false,
      error: `Connection to Anthropic failed: ${err?.message || String(err)}`,
      latencyMs: Date.now() - start,
    };
  }
}
