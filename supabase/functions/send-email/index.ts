// send-email — Supabase Edge Function to deliver emails via Nodemailer SMTP (Gmail)
import { Buffer } from "node:buffer";
import nodemailer from "npm:nodemailer@6.9.16";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface SendEmailPayload {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  from?: string;
  attachments?: Array<{
    filename: string;
    content: string; // base64 string
    contentType?: string;
    cid?: string;
    disposition?: "inline" | "attachment";
  }>;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const payload = (await req.json()) as SendEmailPayload;

    if (!payload.to || !payload.subject || !payload.html) {
      return new Response(
        JSON.stringify({ error: "Missing required fields: to, subject, html" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const gmailUser = Deno.env.get("GMAIL_USER") || "guptaronak243@gmail.com";
    const gmailPass = Deno.env.get("GMAIL_PASS") || "kmqslavutznjeerq";
    const from = payload.from || `Builtraa <${gmailUser}>`;

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: gmailUser,
        pass: gmailPass,
      },
    });

    const mailAttachments = (payload.attachments || []).map((att) => ({
      filename: att.filename,
      content: att.content,
      encoding: "base64" as const,
      contentType: att.contentType,
      cid: att.cid,
      contentDisposition: (att.disposition || (att.cid ? "inline" : "attachment")) as "inline" | "attachment",
    }));

    const info = await transporter.sendMail({
      from,
      to: Array.isArray(payload.to) ? payload.to.join(", ") : payload.to,
      subject: payload.subject,
      text: payload.text,
      html: payload.html,
      attachments: mailAttachments,
    });

    console.log(`[send-email] Dispatched email (ID: ${info.messageId}) to ${payload.to}`);

    return new Response(
      JSON.stringify({
        success: true,
        provider: "smtp",
        messageId: info.messageId,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("[send-email] Dispatch failed:", err);
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || String(err),
      }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
