import { createFileRoute } from "@tanstack/react-router";
import fs from "fs";
import path from "path";

export interface SendEmailPayload {
  to: string[];
  subject: string;
  message?: string;
  reportTitle?: string;
  companyName?: string;
  attachments: {
    filename: string;
    content: string; // raw base64 string
    contentType?: string;
  }[];
}

// Pre-load logo asset from public if available
function getLogoData(): { base64: string } | null {
  try {
    const candidatePaths = [
      path.resolve(process.cwd(), "public/buildos-logo.png"),
      path.resolve(process.cwd(), "public/buildos-logo.jpg"),
    ];
    for (const p of candidatePaths) {
      if (fs.existsSync(p)) {
        const buf = fs.readFileSync(p);
        return { base64: buf.toString("base64") };
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export const Route = createFileRoute("/api/send-report-email")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const resendKey = process.env.RESEND_API_KEY;
          if (!resendKey) {
            return new Response(
              JSON.stringify({
                error: "RESEND_API_KEY is not configured in server environment.",
              }),
              { status: 500, headers: { "Content-Type": "application/json" } }
            );
          }

          const body = (await request.json()) as SendEmailPayload;
          if (!body.to || !Array.isArray(body.to) || body.to.length === 0) {
            return new Response(
              JSON.stringify({ error: "At least one recipient email address is required." }),
              { status: 400, headers: { "Content-Type": "application/json" } }
            );
          }

          if (!body.attachments || body.attachments.length === 0) {
            return new Response(
              JSON.stringify({ error: "No export attachment provided." }),
              { status: 400, headers: { "Content-Type": "application/json" } }
            );
          }

          const subject = body.subject || `${body.reportTitle || "Report"} — BuildOS`;
          const company = body.companyName || "BuildOS Enterprise";
          const userNote = body.message ? body.message.replace(/\n/g, "<br/>") : "";

          const logoData = getLogoData();

          const html = `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 28px; color: #181a22; background-color: #ffffff; border: 1px solid #e1e3eb; border-radius: 10px; box-shadow: 0 4px 12px rgba(0,0,0,0.03);">
              
              <!-- Brand Header with Official Logo -->
              <div style="border-bottom: 2px solid #28306e; padding-bottom: 20px; margin-bottom: 24px;">
                <table cellpadding="0" cellspacing="0" border="0" style="width: 100%;">
                  <tr>
                    <td style="vertical-align: middle;">
                      ${
                        logoData
                          ? `<img src="cid:buildos-logo" alt="BuildOS" height="34" style="height: 34px; max-height: 34px; width: auto; display: block; border: 0; outline: none;" />`
                          : `<table cellpadding="0" cellspacing="0" border="0">
                              <tr>
                                <td style="background-color: #28306e; border-radius: 6px; width: 34px; height: 34px; text-align: center; vertical-align: middle;">
                                  <span style="color: #ffffff; font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-size: 19px; font-weight: 800;">B</span>
                                </td>
                                <td style="padding-left: 10px; vertical-align: middle;">
                                  <span style="font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-size: 20px; font-weight: 800; color: #28306e; letter-spacing: -0.02em;">BUILDOS</span>
                                </td>
                              </tr>
                            </table>`
                      }
                      <div style="font-size: 11px; font-weight: 700; color: #787c8a; text-transform: uppercase; letter-spacing: 0.08em; margin-top: 6px;">
                        ${company}
                      </div>
                    </td>
                    <td style="text-align: right; vertical-align: middle;">
                      <span style="display: inline-block; background-color: #f0f3ff; border: 1px solid #d4ddf7; border-radius: 6px; padding: 5px 12px; font-size: 11px; font-weight: 700; color: #28306e; text-transform: uppercase; letter-spacing: 0.05em;">
                        Official Export
                      </span>
                    </td>
                  </tr>
                </table>
              </div>
              
              <!-- Document Title -->
              <h2 style="font-size: 19px; color: #181a22; margin: 0 0 14px; font-weight: 700; letter-spacing: -0.01em;">
                ${body.reportTitle || "Report Ready for Review"}
              </h2>
              
              <!-- Optional Note -->
              ${
                userNote
                  ? `<div style="background-color: #f7f8fb; border-left: 4px solid #4252a8; padding: 14px 18px; margin-bottom: 22px; font-size: 14px; line-height: 1.5; color: #222; border-radius: 0 6px 6px 0;">
                      ${userNote}
                    </div>`
                  : `<p style="font-size: 14px; line-height: 1.6; color: #4b5563; margin-bottom: 22px;">
                      Please find the requested static, corporate-branded report export attached directly to this email.
                    </p>`
              }

              <!-- Attached Files Box -->
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px 18px; margin-bottom: 26px;">
                <p style="margin: 0 0 10px; font-size: 11px; font-weight: 700; color: #28306e; text-transform: uppercase; letter-spacing: 0.06em;">
                  Attached Documents:
                </p>
                <ul style="margin: 0; padding-left: 20px; font-size: 13px; color: #1e293b; line-height: 1.6;">
                  ${body.attachments.map((a) => `<li><strong>${a.filename}</strong></li>`).join("")}
                </ul>
              </div>

              <!-- Footer -->
              <div style="border-top: 1px solid #e1e3eb; padding-top: 16px; font-size: 11px; color: #94a3b8; display: flex; justify-content: space-between;">
                <span>Underwritten on BuildOS.</span>
                <span style="float: right;">Generated ${new Date().toLocaleDateString("en-US", { dateStyle: "medium" })}</span>
              </div>
            </div>
          `;

          // Format attachments for Resend API
          const resendAttachments: {
            filename: string;
            content: string;
            content_id?: string;
            disposition?: string;
          }[] = body.attachments.map((att) => ({
            filename: att.filename,
            content: att.content,
          }));

          // Add inline logo attachment if found
          if (logoData) {
            resendAttachments.push({
              filename: "buildos-logo.png",
              content: logoData.base64,
              content_id: "buildos-logo",
              disposition: "inline",
            });
          }

          const resendResponse = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${resendKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: "BuildOS Reports <onboarding@resend.dev>",
              to: body.to,
              subject,
              html,
              attachments: resendAttachments,
            }),
          });

          if (!resendResponse.ok) {
            const errText = await resendResponse.text();
            let cleanMsg = `Resend error (${resendResponse.status}): ${errText}`;
            try {
              const errJson = JSON.parse(errText);
              if (errJson.message) {
                cleanMsg = errJson.message;
              }
            } catch {
              // fallback to raw text
            }
            console.error("Resend API error:", resendResponse.status, errText);
            return new Response(
              JSON.stringify({ error: cleanMsg }),
              { status: resendResponse.status, headers: { "Content-Type": "application/json" } }
            );
          }

          const resData = await resendResponse.json();
          return new Response(JSON.stringify({ success: true, data: resData }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          console.error("Email handler error:", msg);
          return new Response(JSON.stringify({ error: msg }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
      },
    },
  },
});
