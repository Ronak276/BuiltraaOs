/**
 * Ask Foreman (Finance) — turns a plain-language request into report
 * parameters. It never returns figures: the client assembles the report from
 * platform data using the parameters chosen here.
 */
import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { MODEL } from "@/lib/ai-model";
import { reportAiError } from "@/lib/ai-error";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

const SYSTEM = `You turn a construction developer's plain-language request for a financial report into report parameters for BuildOS Finance.

You never produce numbers, estimates or projections. You only choose parameters. Reply with ONE JSON object, no prose, no code fence:
{
  "title": short report name,
  "source": "bills" | "costs",       // bills = money actually posted (has dates and vendors); costs = full budget/cost lines
  "date_from": "YYYY-MM-DD" | null,
  "date_to": "YYYY-MM-DD" | null,
  "categories": [strings],            // free-text category or line matches, [] for all
  "vendors": [strings],               // vendor name matches, [] for all
  "group_by": "category" | "vendor" | "project" | "line",
  "min_amount": number | null,
  "note": one short sentence, plain language, saying what you built and naming anything the platform does not hold
}
Vendor filters only work with source "bills". If the request needs data BuildOS does not store, still return the nearest report you can and say what is missing in "note".`;

export const Route = createFileRoute("/api/finance-report")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const apiKey = process.env.ANTHROPIC_API_KEY;
        if (!apiKey) return new Response("Missing ANTHROPIC_API_KEY", { status: 500 });

        const auth = request.headers.get("authorization");
        if (!auth?.startsWith("Bearer ")) return new Response("Unauthorized", { status: 401 });
        const token = auth.slice(7);
        const supabase = createClient<Database>(
          process.env.SUPABASE_URL!,
          process.env.SUPABASE_PUBLISHABLE_KEY!,
          {
            global: { headers: { Authorization: `Bearer ${token}` } },
            auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
          },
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

        const body = (await request.json()) as { prompt: string; scope?: string; project?: string | null };
        const today = new Date().toISOString().slice(0, 10);

        const res = await fetch(ANTHROPIC_URL, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": ANTHROPIC_VERSION,
          },
          body: JSON.stringify({
            model: MODEL,
            max_tokens: 800,
            system: `${SYSTEM}\n\nToday is ${today}. Current scope: ${body.scope ?? "portfolio"}${
              body.project ? ` (one project selected)` : ""
            }.`,
            messages: [{ role: "user", content: String(body.prompt ?? "").slice(0, 2000) }],
          }),
        });

        if (!res.ok) {
          const detail = await res.text();
          const message = reportAiError("finance-report", res.status, detail, "Finance reports");
          return new Response(JSON.stringify({ error: message }), {
            status: res.status === 401 || res.status === 403 ? 502 : res.status,
            headers: { "content-type": "application/json" },
          });
        }

        const json = (await res.json()) as { content?: { type: string; text?: string }[] };
        const text = (json.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
        const match = text.match(/\{[\s\S]*\}/);
        if (!match) {
          return new Response(
            JSON.stringify({ error: "Foreman could not turn that into a report. Try naming the costs, dates or vendors you want." }),
            { status: 422, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(match[0], { status: 200, headers: { "content-type": "application/json" } });
      },
    },
  },
});
