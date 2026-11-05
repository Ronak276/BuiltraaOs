import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MODEL } from "@/lib/ai-model";

/**
 * Get current Claude API key configuration status for Settings UI.
 */
export const getAiConfigStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { getClaudeApiKeyWithMeta, isAppSettingsTableReady } = await import("./ai-config.server");
    const meta = await getClaudeApiKeyWithMeta({ userId: context.userId, bypassCache: true });
    const tableReady = await isAppSettingsTableReady();

    return {
      isConfigured: !!meta.apiKey,
      maskedKey: meta.maskedKey,
      source: meta.source,
      tableReady,
      defaultModel: MODEL,
      fallbackModel: "claude-sonnet-5-5",
    };
  });

/**
 * Save Claude API key into the Supabase database.
 */
export const setClaudeApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        apiKey: z.string().min(1, "API key cannot be empty").trim(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { saveClaudeApiKey, testAnthropicKey } = await import("./ai-config.server");

    // Test the key with Anthropic first to ensure it's valid before saving
    const testRes = await testAnthropicKey(data.apiKey);
    if (!testRes.ok) {
      return {
        ok: false as const,
        error: `Invalid API key: ${testRes.error}`,
      };
    }

    const saveRes = await saveClaudeApiKey(data.apiKey, context.userId);
    if (!saveRes.ok) {
      return {
        ok: false as const,
        error: saveRes.error || "Failed to save key in database",
      };
    }

    return {
      ok: true as const,
      message: "Claude API key verified and stored successfully in the database.",
      latencyMs: testRes.latencyMs,
    };
  });

/**
 * Clear the Claude API key from the database.
 */
export const removeClaudeApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { deleteClaudeApiKey } = await import("./ai-config.server");
    const res = await deleteClaudeApiKey(context.userId);
    return res;
  });

/**
 * Test the active Claude connection or a custom key string.
 */
export const testClaudeConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        apiKey: z.string().optional(),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { getClaudeApiKey, testAnthropicKey } = await import("./ai-config.server");
    let keyToTest = data.apiKey?.trim();

    if (!keyToTest) {
      keyToTest = await getClaudeApiKey({ userId: context.userId });
    }

    if (!keyToTest) {
      return {
        ok: false as const,
        error: "No Claude API key is configured. Please enter and save an API key first.",
      };
    }

    const testRes = await testAnthropicKey(keyToTest);
    return testRes;
  });
