import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";


function html(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function page(body: string, status = 200) {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Builtraa bid request</title><style>body{font:16px system-ui;margin:3rem auto;max-width:660px;padding:0 1rem;color:#172036}p{white-space:pre-wrap}textarea{display:block;width:100%;min-height:8rem;margin:.5rem 0 1rem}</style><main>${body}</main></html>`, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    },
  });
}

async function invitation(token: string) {
  if (!/^[\w-]{43}$/.test(token)) return null;
  const { createHash } = await import("node:crypto");
  const { data, error } = await (supabaseAdmin as any).from("bid_invitations").select("id,status,expires_at,bid_requests!bid_invitations_request_id_fkey(subject,trade,scope,questions,attachments)")
    .eq("token_hash", createHash("sha256").update(token).digest("hex"))
    .gt("expires_at", new Date().toISOString()).in("status", ["sending", "sent", "opened", "responded"]).maybeSingle();
  if (error) throw error;
  return data;
}

export const Route = createFileRoute("/api/bid-response")({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        const token = new URL(request.url).searchParams.get("token") ?? "";
        try {
          const row = await invitation(token);
          if (!row?.bid_requests) return page("<h1>Bid link unavailable</h1><p>Ask your builder for a new link.</p>", 410);
          if (row.status === "sent" || row.status === "sending") {
            const result = await (supabaseAdmin as any).from("bid_invitations").update({ status: "opened", opened_at: new Date().toISOString() })
              .eq("id", row.id).in("status", ["sending", "sent"]);
            if (result.error) throw result.error;
          }
          const bid = row.bid_requests;
          const files = await Promise.all((bid.attachments as Array<{ name: string; path: string; bucket: string }>).map(async (file) => {
            const { data } = await supabaseAdmin.storage.from(file.bucket).createSignedUrl(file.path, 300, { download: file.name });
            return data?.signedUrl
              ? `<li><a href="${html(data.signedUrl)}">${html(file.name)}</a></li>`
              : `<li>${html(file.name)} (unavailable)</li>`;
          }));
          return page(`<h1>${html(bid.subject)}</h1><p>${html(bid.trade)}</p><h2>Scope</h2><p>${html(bid.scope)}</p>
            ${bid.questions ? `<h2>Questions</h2><p>${html(bid.questions)}</p>` : ""}
            <h2>Plan files</h2><ul>${files.join("")}</ul>
            ${row.status === "responded" ? "<p>Your response was submitted.</p>" :
              `<form action="/api/bid-response" method="post"><input name="token" type="hidden" value="${token}">
              <p><label for="bid-amount">Total bid (USD)</label> <input id="bid-amount" name="bidAmount" type="number" min="0.01" max="999999999999.99" step="0.01" required></p>
              <p><label for="lead-time">Lead time in days (optional)</label> <input id="lead-time" name="leadTime" type="number" min="0" max="3650" step="1"></p>
              <label for="response">Scope notes and answers</label><textarea id="response" name="response" maxlength="12000" required></textarea><button>Submit response</button></form>`}`);
        } catch {
          return page("<h1>Bid request could not be loaded</h1><p>Please try again.</p>", 500);
        }
      },
      POST: async ({ request }: { request: Request }) => {
        try {
          if (Number(request.headers.get("content-length") || 0) > 128 * 1024) return page("<h1>Response is too large.</h1>", 413);
          const form = await request.formData();
          const row = await invitation(String(form.get("token") ?? ""));
          if (!row) return page("<h1>Bid link unavailable</h1>", 410);
          const response = String(form.get("response") ?? "").trim();
          if (!response || response.length > 12000) return page("<h1>Enter a response of up to 12,000 characters.</h1>", 422);
          const rawAmount = String(form.get("bidAmount") ?? "").trim();
          const rawLead = String(form.get("leadTime") ?? "").trim();
          if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(rawAmount) || Number(rawAmount) <= 0 ||
            (rawLead && (!/^\d{1,4}$/.test(rawLead) || Number(rawLead) > 3650))) {
            return page("<h1>Enter a valid positive bid amount and lead time.</h1>", 422);
          }
          if (row.status !== "responded") {
            const now = new Date().toISOString();
            const result = await (supabaseAdmin as any).from("bid_invitations").update({ response, bid_amount: Number(rawAmount), lead_time_days: rawLead ? Number(rawLead) : null, status: "responded", responded_at: now })
              .eq("id", row.id).in("status", ["sending", "sent", "opened"]).gt("expires_at", now);
            if (result.error) throw result.error;
          }
          return page("<h1>Response received</h1><p>Your builder can now view your response.</p>");
        } catch {
          return page("<h1>Response could not be saved</h1><p>Please try again.</p>", 500);
        }
      },
    },
  },
} as Parameters<ReturnType<typeof createFileRoute<"/api/bid-response">>>[0] & { server: unknown });
