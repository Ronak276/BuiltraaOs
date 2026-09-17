// Server functions for sending notification emails via Resend API.
import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";

export type NotificationCategory = "billing_invoices" | "project_updates" | "test";

export interface SendNotificationInput {
  recipientEmail: string;
  userId?: string;
  category: NotificationCategory;
  title: string;
  message: string;
  details?: Array<{ label: string; value: string }>;
  actionUrl?: string;
  actionLabel?: string;
}

export interface SendNotificationResult {
  success: boolean;
  id?: string;
  error?: string;
  skipped?: boolean;
}

function getSupabaseAdmin() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || "";
  let wsTransport: any;
  if (typeof window === "undefined") {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ws = require("ws");
      if (typeof globalThis.WebSocket === "undefined") {
        (globalThis as any).WebSocket = ws;
      }
      wsTransport = ws;
    } catch {}
  }
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    ...(wsTransport ? { realtime: { transport: wsTransport } } : {}),
  });
}

// Generate premium, responsive HTML email template
function buildEmailHtml(params: {
  category: NotificationCategory;
  title: string;
  message: string;
  details?: Array<{ label: string; value: string }>;
  actionUrl?: string;
  actionLabel?: string;
}): string {
  const badgeConfig = {
    billing_invoices: {
      bg: "#ecfdf5",
      text: "#059669",
      border: "#a7f3d0",
      label: "Billing & Invoices",
    },
    project_updates: {
      bg: "#eff6ff",
      text: "#2563eb",
      border: "#bfdbfe",
      label: "Project & Site Update",
    },
    test: {
      bg: "#f5f3ff",
      text: "#7c3aed",
      border: "#ddd6fe",
      label: "Test Notification",
    },
  }[params.category];

  const actionUrl = params.actionUrl || "https://buildbuddy.com/settings";
  const actionLabel = params.actionLabel || "View in BuildOS";

  const detailsRows = params.details && params.details.length > 0
    ? `
      <table style="width: 100%; border-collapse: collapse; margin: 24px 0 20px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <tbody>
          ${params.details
            .map(
              (d, idx) => `
            <tr style="border-bottom: ${idx === params.details!.length - 1 ? 'none' : '1px solid #e2e8f0'};">
              <td style="padding: 12px 16px; font-size: 12px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #64748b; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; width: 40%;">${d.label}</td>
              <td style="padding: 12px 16px; font-size: 13px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; font-weight: 600; text-align: right;">${d.value}</td>
            </tr>
          `
            )
            .join("")}
        </tbody>
      </table>
    `
    : "";

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${params.title}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 40px 16px;">
    <tr>
      <td align="center">
        <!-- Main Card -->
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 560px; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 20px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.05), 0 8px 10px -6px rgba(0, 0, 0, 0.02);">
          
          <!-- Header -->
          <tr>
            <td style="padding: 32px 36px 20px; border-bottom: 1px solid #f1f5f9;">
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="left">
                    <span style="font-size: 20px; font-weight: 800; letter-spacing: -0.5px; color: #0f172a; display: inline-flex; align-items: center; gap: 8px;">
                      ⚡ Build<span style="color: #2563eb;">OS</span>
                    </span>
                  </td>
                  <td align="right">
                    <span style="display: inline-block; padding: 4px 12px; font-size: 11px; font-weight: 700; color: ${badgeConfig.text}; background-color: ${badgeConfig.bg}; border: 1px solid ${badgeConfig.border}; border-radius: 9999px; text-transform: uppercase; letter-spacing: 0.5px;">
                      ${badgeConfig.label}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Content -->
          <tr>
            <td style="padding: 32px 36px;">
              <h1 style="margin: 0 0 14px; font-size: 22px; font-weight: 700; color: #0f172a; line-height: 1.35; letter-spacing: -0.3px;">
                ${params.title}
              </h1>
              <p style="margin: 0 0 20px; font-size: 15px; line-height: 1.6; color: #475569;">
                ${params.message}
              </p>

              ${detailsRows}

              <!-- Action Button -->
              <table role="presentation" border="0" cellspacing="0" cellpadding="0" style="margin-top: 28px; width: 100%;">
                <tr>
                  <td align="center">
                    <a href="${actionUrl}" target="_blank" style="display: block; width: 100%; text-align: center; box-sizing: border-box; background-color: #0f172a; color: #ffffff; text-decoration: none; padding: 14px 24px; font-size: 14px; font-weight: 700; border-radius: 12px; letter-spacing: 0.2px;">
                      ${actionLabel} &rarr;
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding: 24px 36px 32px; background-color: #f8fafc; border-top: 1px solid #f1f5f9; text-align: center;">
              <p style="margin: 0 0 8px; font-size: 12px; color: #64748b; line-height: 1.5;">
                You received this alert based on your notification settings in BuildOS.
              </p>
              <p style="margin: 0; font-size: 12px; color: #94a3b8;">
                <a href="${actionUrl}" style="color: #2563eb; text-decoration: underline;">Manage Notification Preferences</a> &bull; BuildOS Platform
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();
}

export const sendNotificationEmail = createServerFn({ method: "POST" })
  .validator((data: SendNotificationInput) => {
    if (!data.recipientEmail || !data.recipientEmail.includes("@")) {
      throw new Error("A valid recipient email address is required.");
    }
    if (!data.title || !data.message) {
      throw new Error("Title and message are required.");
    }
    return data;
  })
  .handler(async ({ data }): Promise<SendNotificationResult> => {
    const resendKey = process.env.RESEND_API_KEY;
    if (!resendKey) {
      return { success: false, error: "RESEND_API_KEY is not configured in server environment." };
    }

    // 1. Check user preferences if userId is provided (unless it's a direct test)
    if (data.userId && data.category !== "test") {
      try {
        const supabase = getSupabaseAdmin();
        const settingKey = `notification_preferences:${data.userId}`;
        const { data: row } = await (supabase as any)
          .from("app_settings")
          .select("value")
          .eq("key", settingKey)
          .maybeSingle();

        if (row?.value) {
          const prefs = JSON.parse(row.value);
          // Check specific toggle
          if (data.category === "billing_invoices" && prefs.billing_invoices === false) {
            console.log(`[notification] Skipped: user ${data.userId} disabled billing_invoices`);
            return { success: true, skipped: true, error: "Billing & invoices notifications are disabled in user settings." };
          }
          if (data.category === "project_updates" && prefs.project_updates === false) {
            console.log(`[notification] Skipped: user ${data.userId} disabled project_updates`);
            return { success: true, skipped: true, error: "Project & site notifications are disabled in user settings." };
          }
        }
      } catch (err) {
        console.warn("[notification] Preference check warning:", err);
      }
    }

    // 2. Build HTML and dispatch via Resend
    const html = buildEmailHtml({
      category: data.category,
      title: data.title,
      message: data.message,
      details: data.details,
      actionUrl: data.actionUrl,
      actionLabel: data.actionLabel,
    });

    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: "BuildOS <onboarding@resend.dev>",
          to: [data.recipientEmail.trim()],
          subject: data.title,
          html,
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        console.error("[resend] send error:", res.status, errText);
        let errorMsg = `Resend delivery failed (${res.status})`;
        try {
          const json = JSON.parse(errText);
          if (json.message) errorMsg = json.message;
        } catch {}
        return { success: false, error: errorMsg };
      }

      const resData = (await res.json()) as { id: string };
      console.log(`[notification] Sent successfully to ${data.recipientEmail}: ${resData.id}`);
      return { success: true, id: resData.id };
    } catch (err: any) {
      console.error("[resend] exception:", err);
      return { success: false, error: err?.message || "Failed to reach email service" };
    }
  });
