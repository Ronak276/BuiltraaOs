import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MODEL } from "@/lib/ai-model";
import { reportAiError } from "@/lib/ai-error";
import { SAVE_OFFER } from "@/lib/subscription-plans";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

/** Hard cap: Foreman may probe at most this many times before it must comply. */
export const MAX_RETENTION_QUESTIONS = 5;

const Turn = z.object({ role: z.enum(["user", "assistant"]), text: z.string() });

const ChatInput = z.object({
  intent: z.enum(["cancel", "downgrade"]),
  currentPlan: z.string(),
  targetPlan: z.string().nullable(),
  quoteSummary: z.string(),
  messages: z.array(Turn).max(40),
});

const REPLY_TOOL = {
  name: "emit_reply",
  description: "Reply to the customer and state whether the requested change may now proceed.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["reply", "allow_change", "offer"],
    properties: {
      reply: {
        type: "string",
        description:
          "What Foreman says next. Conversational, warm, 1-3 short sentences, like a text message. No markdown, no bullet lists, no tables.",
      },
      allow_change: {
        type: "boolean",
        description:
          "True when the customer should now be shown the confirm button for their change. Set true whenever they have made clear they still want it.",
      },
      offer: {
        type: ["string", "null"],
        description: `Set to "${SAVE_OFFER.id}" to put the ${SAVE_OFFER.label} save offer on the table. Null otherwise. Offer it at most once.`,
      },
    },
  },
} as const;

function buildSystem(input: z.infer<typeof ChatInput>, questionsUsed: number, forced: boolean) {
  const remaining = Math.max(0, MAX_RETENTION_QUESTIONS - questionsUsed);
  return `You are Foreman, the assistant inside BuildOS, a construction development platform. A customer wants to ${input.intent === "cancel" ? "cancel their subscription" : "move to a smaller plan"}.

Their plan: ${input.currentPlan}${input.targetPlan ? `. They want: ${input.targetPlan}` : ""}.
What the change means for them: ${input.quoteSummary}

How to behave:
- Be genuinely useful first. Ask what isn't working, and try to solve it — a missing feature, a confusing screen, a price problem, a project that ended.
- Warm and human, like a good email or text. Short sentences. Never markdown, bullet lists, tables or dividers.
- You may make the customer's case for staying at most ${MAX_RETENTION_QUESTIONS} times in total. You have used ${questionsUsed}. ${remaining} left.
- The only discount you may ever offer is ${SAVE_OFFER.label}. Offer it once at most, and only if price is the real reason. Never invent other discounts, credits, free months, or features.
- Never guilt, never stall, never repeat a question they already answered.
${forced ? `- YOU HAVE USED ALL ${MAX_RETENTION_QUESTIONS} ATTEMPTS. Stop persuading. Acknowledge their decision kindly, tell them what happens next in one sentence, and set allow_change to true.` : "- The moment they say they still want to go ahead, respect it: set allow_change to true and stop persuading."}
- Never claim a payment was taken or refunded. Billing is handled by the confirm step, not by you.
Always answer through the emit_reply tool.`;
}

/**
 * Foreman's retention conversation. It may push back up to five times, then it
 * must let the customer through — enforced here, not left to the model.
 */
export const foremanSubscriptionChat = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => ChatInput.parse(input))
  .handler(async ({ data }) => {
    const apiKey = process.env['ANTHROPIC_API_KEY'];
    if (!apiKey) throw new Error("Missing ANTHROPIC_API_KEY");

    const questionsUsed = data.messages.filter((m) => m.role === "assistant").length;
    const forced = questionsUsed >= MAX_RETENTION_QUESTIONS;

    const res = await fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1024,
        system: buildSystem(data, questionsUsed, forced),
        tools: [REPLY_TOOL],
        tool_choice: { type: "tool", name: REPLY_TOOL.name },
        messages:
          data.messages.length > 0
            ? data.messages.map((m) => ({ role: m.role, content: m.text }))
            : [
                {
                  role: "user" as const,
                  content:
                    data.intent === "cancel"
                      ? "I'd like to cancel my subscription."
                      : "I'd like to move to a smaller plan.",
                },
              ],
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      const message = reportAiError("subscription-chat", res.status, text, "Foreman");
      // A broken assistant must never trap someone in their own subscription.
      return {
        reply: `${message} You can still make this change yourself — the confirm button below is enabled.`,
        allowChange: true,
        offer: null as string | null,
        questionsUsed,
        forced: true,
      };
    }

    const json = (await res.json()) as { content: Array<{ type: string; name?: string; input?: unknown }> };
    const tool = json.content.find((c) => c.type === "tool_use" && c.name === REPLY_TOOL.name);
    const out = (tool?.input ?? {}) as { reply?: string; allow_change?: boolean; offer?: string | null };

    return {
      reply:
        out.reply?.trim() ||
        "Understood. Whenever you're ready, use the confirm button below and I'll take care of the rest.",
      allowChange: forced || out.allow_change === true,
      offer: out.offer === SAVE_OFFER.id ? SAVE_OFFER.id : null,
      questionsUsed: questionsUsed + 1,
      forced,
    };
  });
