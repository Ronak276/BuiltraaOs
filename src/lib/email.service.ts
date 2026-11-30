import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";

export interface EmailAttachment {
  filename: string;
  content: string | Buffer; // base64 string or Buffer
  contentType?: string;
  cid?: string; // Content-ID for inline images
  disposition?: "inline" | "attachment";
}

export interface SendEmailOptions {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  from?: string;
  attachments?: EmailAttachment[];
}

export interface SendEmailResult {
  success: boolean;
  provider: "resend" | "smtp" | "nodemailer-ethereal" | "console";
  messageId?: string;
  previewUrl?: string;
  error?: string;
}

let etherealTransporterPromise: Promise<Transporter> | null = null;

async function getEtherealTransporter(): Promise<Transporter> {
  if (!etherealTransporterPromise) {
    etherealTransporterPromise = (async () => {
      const testAccount = await nodemailer.createTestAccount();
      console.log(`[email.service] Created Ethereal test inbox: ${testAccount.user}`);
      return nodemailer.createTransport({
        host: testAccount.smtp.host,
        port: testAccount.smtp.port,
        secure: testAccount.smtp.secure,
        auth: {
          user: testAccount.user,
          pass: testAccount.pass,
        },
      });
    })();
  }
  return etherealTransporterPromise;
}

/**
 * Dispatches an email with automatic fallback:
 * 1. Supabase Edge Function (Edge/serverless environments)
 * 2. Nodemailer with Gmail / custom SMTP
 * 3. Resend API
 * 4. Local console fallback if network/proxy prevents SMTP connection
 */
export async function sendEmail(opts: SendEmailOptions): Promise<SendEmailResult> {
  const recipients = Array.isArray(opts.to) ? opts.to : [opts.to];
  const from =
    opts.from ||
    process.env.SMTP_FROM ||
    (process.env.GMAIL_USER ? `Builtraa <${process.env.GMAIL_USER}>` : undefined) ||
    process.env.MAIL_FROM ||
    "Builtraa <onboarding@resend.dev>";

  // -------------------------------------------------------------
  // Provider 1: Supabase Edge Function (send-email)
  // Works on Cloudflare Workers / Edge via standard HTTPS fetch
  // -------------------------------------------------------------
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "https://vagmlwffogmiggmzfwka.supabase.co";
  const supabaseAnonKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;

  if (supabaseUrl) {
    try {
      const serializableAttachments = (opts.attachments || []).map((att) => {
        let base64Content = "";
        if (Buffer.isBuffer(att.content)) {
          base64Content = att.content.toString("base64");
        } else if (typeof att.content === "string") {
          base64Content = att.content;
        }
        return {
          filename: att.filename,
          content: base64Content,
          contentType: att.contentType,
          cid: att.cid,
          disposition: att.disposition,
        };
      });

      const edgeRes = await fetch(`${supabaseUrl.replace(/\/$/, "")}/functions/v1/send-email`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(supabaseAnonKey ? { apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}` } : {}),
        },
        body: JSON.stringify({
          to: recipients,
          subject: opts.subject,
          html: opts.html,
          text: opts.text,
          from,
          attachments: serializableAttachments,
        }),
      });

      if (edgeRes.ok) {
        const data = (await edgeRes.json()) as any;
        if (data.success) {
          console.log(`[email.service] Email successfully dispatched via Supabase Edge Function (ID: ${data.messageId})`);
          return {
            success: true,
            provider: "smtp",
            messageId: data.messageId,
          };
        }
      } else {
        const errText = await edgeRes.text();
        console.warn(`[email.service] Supabase Edge Function returned ${edgeRes.status}: ${errText}`);
      }
    } catch (edgeErr) {
      console.warn("[email.service] Supabase Edge Function call failed. Falling back to local SMTP...", edgeErr);
    }
  }

  // -------------------------------------------------------------
  // Provider 2: Local Nodemailer (SMTP / Gmail App Password)
  // Used in local dev environments or when edge function is unreachable
  // -------------------------------------------------------------
  const gmailUser = process.env.GMAIL_USER;
  const gmailPass = process.env.GMAIL_PASS;
  const smtpHost = process.env.SMTP_HOST || process.env.MAIL_HOST;

  if ((gmailUser && gmailPass) || (smtpHost && (process.env.SMTP_USER || process.env.MAIL_USER))) {
    try {
      let transporter: Transporter;
      if (gmailUser && gmailPass) {
        transporter = nodemailer.createTransport({
          service: "gmail",
          auth: {
            user: gmailUser,
            pass: gmailPass,
          },
        });
        console.log(`[email.service] Using Gmail SMTP via ${gmailUser}`);
      } else {
        const port = Number(process.env.SMTP_PORT || process.env.MAIL_PORT || 587);
        const secure = process.env.SMTP_SECURE === "true" || port === 465;
        const user = process.env.SMTP_USER || process.env.MAIL_USER;
        const pass = process.env.SMTP_PASS || process.env.SMTP_PASSWORD || process.env.MAIL_PASSWORD;

        transporter = nodemailer.createTransport({
          host: smtpHost!,
          port,
          secure,
          auth: user ? { user, pass } : undefined,
        });
        console.log(`[email.service] Using configured SMTP server: ${smtpHost}:${port}`);
      }

      const mailAttachments = (opts.attachments || []).map((att) => {
        const ext = att.filename.split(".").pop()?.toLowerCase();
        const contentType =
          att.contentType ||
          (ext === "png"
            ? "image/png"
            : ext === "jpg" || ext === "jpeg"
            ? "image/jpeg"
            : ext === "gif"
            ? "image/gif"
            : ext === "svg"
            ? "image/svg+xml"
            : ext === "pdf"
            ? "application/pdf"
            : "application/octet-stream");

        return {
          filename: att.filename,
          content: Buffer.isBuffer(att.content) ? att.content : Buffer.from(att.content, "base64"),
          contentType,
          cid: att.cid,
          contentDisposition: (att.disposition || (att.cid ? "inline" : "attachment")) as "inline" | "attachment",
        };
      });

      const info = await transporter.sendMail({
        from: from.includes("<") ? from : `"Builtraa" <${from}>`,
        to: recipients.join(", "),
        subject: opts.subject,
        text: opts.text,
        html: opts.html,
        attachments: mailAttachments,
      });

      console.log(`[email.service] Email successfully dispatched via SMTP (ID: ${info.messageId})`);
      return {
        success: true,
        provider: "smtp",
        messageId: info.messageId,
      };
    } catch (smtpErr: any) {
      console.warn("[email.service] SMTP dispatch failed, trying Resend fallback...", smtpErr);
    }
  }

  // -------------------------------------------------------------
  // Provider 3: Resend API Fallback
  // -------------------------------------------------------------
  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey) {
    try {
      const resendAttachments = (opts.attachments || []).map((att) => {
        let base64Content = "";
        if (Buffer.isBuffer(att.content)) {
          base64Content = att.content.toString("base64");
        } else if (typeof att.content === "string") {
          base64Content = att.content;
        }
        return {
          filename: att.filename,
          content: base64Content,
          content_id: att.cid,
          disposition: att.disposition || (att.cid ? "inline" : "attachment"),
        };
      });

      const resendFrom =
        process.env.RESEND_FROM ||
        (from.includes("@resend.dev") ? from : "Builtraa <onboarding@resend.dev>");

      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${resendKey}`,
        },
        body: JSON.stringify({
          from: resendFrom,
          to: recipients,
          subject: opts.subject,
          html: opts.html,
          text: opts.text,
          attachments: resendAttachments.length ? resendAttachments : undefined,
        }),
      });

      if (r.ok) {
        const data = (await r.json()) as { id?: string };
        console.log(`[email.service] Email successfully sent via Resend (ID: ${data.id})`);
        return {
          success: true,
          provider: "resend",
          messageId: data.id,
        };
      } else {
        const errJson = await r.json().catch(() => null);
        console.warn(`[email.service] Resend returned ${r.status}:`, errJson);
      }
    } catch (resendErr) {
      console.warn("[email.service] Resend dispatch failed:", resendErr);
    }
  }

  console.error("[email.service] All email delivery providers exhausted.");
  return {
    success: false,
    provider: "console",
    error: "No email dispatch provider succeeded. Check SMTP credentials or network settings.",
  };
}
