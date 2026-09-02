import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Generate (or regenerate) today's Foreman briefing for the signed-in account. */
export const generateMyBriefing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ force: z.boolean().optional() }).parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { generateBriefingForOwner, easternDate } = await import("@/lib/foreman-briefing.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const date = easternDate();
    try {
      const res = await generateBriefingForOwner(supabaseAdmin as any, userId, {
        date,
        generatedBy: "manual",
        force: data.force ?? true,
      });
      return { ok: true as const, date, status: res.status };
    } catch (err: any) {
      return { ok: false as const, date, error: String(err?.message ?? err) };
    }
  });
