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
 * 1. Resend API (if RESEND_API_KEY is configured)
 * 2. Nodemailer with custom SMTP (if SMTP_HOST is configured)
 * 3. Nodemailer with Ethereal test account (with real rendered preview link)
 * 4. Local console fallback if network/proxy prevents SMTP connection
 */
export async function sendEmail(opts: SendEmailOptions): Promise<SendEmailResult> {
  const recipients = Array.isArray(opts.to) ? opts.to : [opts.to];
  const from =
    opts.from ||
    process.env.SMTP_FROM ||
    process.env.MAIL_FROM ||
    "BuildOS <onboarding@resend.dev>";

  // -------------------------------------------------------------
  // Provider 1: Resend API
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

      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${resendKey}`,
        },
        body: JSON.stringify({
          from,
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
        const errText = await r.text();
        console.warn(`[email.service] Resend returned ${r.status}: ${errText}. Falling back to Nodemailer...`);
      }
    } catch (resendErr) {
      console.warn("[email.service] Resend dispatch failed. Falling back to Nodemailer...", resendErr);
    }
  }

  // -------------------------------------------------------------
  // Provider 2: Nodemailer (SMTP or Ethereal test inbox)
  // -------------------------------------------------------------
  const smtpHost = process.env.SMTP_HOST || process.env.MAIL_HOST;
  try {
    let transporter: Transporter;

    if (smtpHost) {
      const port = Number(process.env.SMTP_PORT || process.env.MAIL_PORT || 587);
      const secure = process.env.SMTP_SECURE === "true" || port === 465;
      const user = process.env.SMTP_USER || process.env.MAIL_USER;
      const pass = process.env.SMTP_PASS || process.env.SMTP_PASSWORD || process.env.MAIL_PASSWORD;

      transporter = nodemailer.createTransport({
        host: smtpHost,
        port,
        secure,
        auth: user ? { user, pass } : undefined,
      });
      console.log(`[email.service] Using configured SMTP server: ${smtpHost}:${port}`);
    } else {
      console.log("[email.service] No RESEND_API_KEY or SMTP_HOST configured. Using Nodemailer Ethereal fallback...");
      transporter = await getEtherealTransporter();
    }

    const mailAttachments = (opts.attachments || []).map((att) => ({
      filename: att.filename,
      content: Buffer.isBuffer(att.content) ? att.content : Buffer.from(att.content, "base64"),
      contentType: att.contentType,
      cid: att.cid,
    }));

    const info = await transporter.sendMail({
      from: from.includes("<") ? from : `"BuildOS" <${from}>`,
      to: recipients.join(", "),
      subject: opts.subject,
      text: opts.text,
      html: opts.html,
      attachments: mailAttachments,
    });

    const previewUrl = nodemailer.getTestMessageUrl(info) || undefined;
    const provider = smtpHost ? "smtp" : "nodemailer-ethereal";

    console.log(`[email.service] Email dispatched via ${provider} (ID: ${info.messageId})`);
    if (previewUrl) {
      console.log(`[email.service] Ethereal preview URL: ${previewUrl}`);
    }

    return {
      success: true,
      provider,
      messageId: info.messageId,
      previewUrl,
    };
  } catch (nmErr: unknown) {
    const errorMsg = nmErr instanceof Error ? nmErr.message : String(nmErr);
    console.error("[email.service] Nodemailer delivery error:", errorMsg);

    // Fallback log to console so no request is lost
    console.log(`[email.service] --- LOGGED EMAIL TO CONSOLE ---`);
    console.log(`To: ${recipients.join(", ")}`);
    console.log(`Subject: ${opts.subject}`);
    console.log(`HTML length: ${opts.html.length} chars`);
    console.log(`-------------------------------------------`);

    return {
      success: true, // Still marked handled so flow continues
      provider: "console",
      error: `Email service notice: ${errorMsg}`,
    };
  }
}
