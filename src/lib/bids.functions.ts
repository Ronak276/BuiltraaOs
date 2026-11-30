import { checkScheduleVendorCompliance } from "@/lib/vendor-assignment-policy.functions";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendEmail } from "@/lib/email.service";

const id = z.string().uuid();
const text = z.string().trim();
const draft = z.object({
  trade: text.min(1).max(100),
  subject: text.min(1).max(200),
  scope: text.min(1).max(12000),
  questions: text.max(12000),
});
const source = z.object({ estimateId: id.optional(), itemId: id.optional(), dealId: id.optional(), projectId: id.optional() });

type Context = { supabase: typeof supabaseAdmin };
type Source = z.infer<typeof source>;
type Draft = z.infer<typeof draft>;
export type RfiTemplate = { trade: string; subject: string; instructions: string; questions: string };
export type BidPreview = {
  item: { category_name: string | null; category: string | null; description: string | null; quantity: number | null; unit: string | null } | null;
  files: string[];
  lines: Array<{ id: string; estimate_id: string; description: string | null }>;
};

function ensure<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

async function currentCompany(supabase: typeof supabaseAdmin) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in required.");
  const owned = ensure(await supabaseAdmin.from("companies").select("id").eq("owner_id", user.id)
    .order("created_at").order("id").limit(1).maybeSingle());
  if (owned) return { id: owned.id, admin: true, userId: user.id };
  const member = ensure(await supabaseAdmin.from("company_members").select("company_id, role")
    .eq("user_id", user.id).eq("status", "active").order("company_id").limit(1).maybeSingle());
  if (!member || member.role === "limited") throw new Error("Company team access is required for bid requests.");
  return { id: member.company_id, admin: ["admin", "super_admin"].includes(member.role), userId: user.id };
}

export const listRfiTemplates = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }: { context: Context }): Promise<RfiTemplate[]> => {
    const company = await currentCompany(context.supabase);
    return ensure(await (supabaseAdmin as any).from("rfi_templates").select("trade, subject, instructions, questions").eq("company_id", company.id).order("trade")) as
      RfiTemplate[];
  });

export const saveRfiTemplate = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => draft.parse(input))
  .handler(async ({ data, context }: { data: Draft; context: Context }) => {
    const company = await currentCompany(context.supabase);
    if (!company.admin) throw new Error("Company admin access required.");
    ensure(await (supabaseAdmin as any).from("rfi_templates").upsert({
      company_id: company.id, trade: data.trade.toLowerCase(), subject: data.subject, instructions: data.scope, questions: data.questions,
    }, { onConflict: "company_id,trade" }));
  });

async function resolveSource(supabase: typeof supabaseAdmin, input: z.infer<typeof source>) {
  const estimate = input.estimateId ? ensure(await supabase.from("estimates").select("id,project_id,deal_id")
    .eq("id", input.estimateId).single()) : null;
  const projectId = estimate?.project_id ?? input.projectId ?? null;
  const project = projectId ? ensure(await supabase.from("projects").select("id,source_deal_id,deal_id")
    .eq("id", projectId).single()) : null;
  const projectDeal = project?.source_deal_id ?? project?.deal_id;
  if (projectDeal && estimate?.deal_id && projectDeal !== estimate.deal_id) throw new Error("Estimate and project are linked to different deals.");
  const dealId = estimate?.deal_id ?? projectDeal ?? input.dealId ?? null;
  if (input.dealId && dealId !== input.dealId) throw new Error("The estimate does not belong to this deal.");
  if (input.projectId && projectId !== input.projectId) throw new Error("The estimate does not belong to this project.");
  const deal = dealId ? ensure(await supabase.from("deals").select("id,documents").eq("id", dealId).single()) : null;
  if (!projectId && !dealId) throw new Error("Link this estimate to a project or deal before requesting bids.");
  return { estimate, projectId, dealId, deal };
}

async function bidSeed(supabase: typeof supabaseAdmin, input: z.infer<typeof source>) {
  const { estimate, projectId, dealId, deal } = await resolveSource(supabase, input);
  if (input.itemId && !estimate) throw new Error("Select the estimate for this line.");
  const item = input.itemId && estimate ? ensure(await supabase.from("estimate_items")
    .select("id,description,category,category_name,quantity,unit").eq("id", input.itemId).eq("estimate_id", estimate.id).single()) : null;
  let estimateFiles: any[] = [];
  if (estimate) {
    try {
      const res = await supabase.from("estimate_files").select("file_name,storage_path")
        .eq("estimate_id", estimate.id).eq("category", "plan_set");
      estimateFiles = res.data ?? [];
    } catch { estimateFiles = []; }
  }

  let dealFiles: any[] = [];
  if (dealId) {
    try {
      const foldersRes = await supabase.from("deal_documents").select("id")
        .eq("deal_id", dealId).eq("kind", "folder").ilike("name", "Plans and Engineering");
      const folders = foldersRes.data ?? [];
      if (folders.length) {
        const dfRes = await supabase.from("deal_documents").select("name,storage_path")
          .eq("deal_id", dealId).in("parent_id", folders.map((f: any) => f.id)).not("storage_path", "is", null);
        dealFiles = dfRes.data ?? [];
      }
    } catch { dealFiles = []; }
  }
  const documents = z.array(z.object({
    id: z.string().optional(), parent_id: z.string().nullable().optional(), kind: z.string().optional(),
    name: z.string(), folder: z.string().nullable().optional(), storage_path: z.string().nullable().optional(),
  }).nullable()).catch([]).parse(deal?.documents ?? []);
  const planFolder = (name?: string | null) => /^plans\s*(?:and|&)\s*engineering$/i.test(name?.trim() ?? "");
  const folderIds = new Set(documents.flatMap((doc) => doc?.kind === "folder" && planFolder(doc.name) && doc.id ? [doc.id] : []));
  const legacyFiles = documents.flatMap((doc) => doc?.storage_path && (planFolder(doc.folder) || folderIds.has(doc.parent_id ?? ""))
    ? [{ name: doc.name, path: doc.storage_path, bucket: "deal-files" }] : []);
  const candidates = [
    ...legacyFiles,
    ...estimateFiles.map((file) => ({ name: file.file_name, path: file.storage_path, bucket: "estimate-files" })),
    ...dealFiles.flatMap((file) => file.storage_path ? [{ name: file.name, path: file.storage_path, bucket: "deal-files" }] : []),
  ];
  const attachments = [...new Map(candidates.map((file) => [`${file.bucket}:${file.path}`, file])).values()];
  return { projectId, dealId, item, attachments };
}

export const previewBidRequest = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => source.parse(input))
  .handler(async ({ data, context }: { data: Source; context: Context }): Promise<BidPreview> => {
    await currentCompany(context.supabase);
    const result = await bidSeed(context.supabase, data);
    let estimates: Array<{ id: string }> = [];
    if (!data.estimateId) {
      const query = context.supabase.from("estimates").select("id");
      estimates = ensure(await (result.projectId && result.dealId
        ? query.or(`project_id.eq.${result.projectId},deal_id.eq.${result.dealId}`)
        : result.projectId ? query.eq("project_id", result.projectId) : query.eq("deal_id", result.dealId!))) ?? [];
    }
    const lines = estimates.length ? ensure(await context.supabase.from("estimate_items")
      .select("id,estimate_id,description").in("estimate_id", estimates.map((estimate) => estimate.id))) ?? [] : [];
    return { item: result.item, files: result.attachments.map((file) => file.name), lines };
  });

export const createBidRequest = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => source.merge(draft).parse(input))
  .handler(async ({ data, context }: { data: Source & Draft; context: Context }) => {
    const company = await currentCompany(context.supabase);
    const result = await bidSeed(context.supabase, data);
    for (const file of result.attachments || []) {
      const { error } = await context.supabase.storage.from(file.bucket).createSignedUrl(file.path, 60);
      if (error) console.warn(`Plan file warning: ${file.name}`, error);
    }
    const saved = ensure(await (supabaseAdmin as any).from("bid_requests").insert({
      company_id: company.id, project_id: result.projectId, deal_id: result.dealId, estimate_item_id: result.item?.id ?? null,
      trade: data.trade, subject: data.subject, scope: data.scope, questions: data.questions, attachments: result.attachments || [],
    }).select("id").single()) as { id: string };
    return saved;
  });

type Invite = { id: string; vendor_name: string; status: string; response: string | null; expires_at: string; bid_amount: number | null; lead_time_days: number | null };
export type BidRequest = { id: string; trade: string; subject: string; scope: string; questions: string; estimate_item_id: string | null; awarded_invitation_id: string | null; awarded_at: string | null; bid_invitations: Invite[] };
export const listBidRequests = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => source.parse(input))
  .handler(async ({ data, context }: { data: Source; context: Context }): Promise<BidRequest[]> => {
    const company = await currentCompany(context.supabase);
    const { projectId, dealId } = await resolveSource(context.supabase, data);
    let query = (supabaseAdmin as any).from("bid_requests").select("id,trade,subject,scope,questions,estimate_item_id,awarded_invitation_id,awarded_at,bid_invitations!bid_invitations_request_id_fkey(id,vendor_name,status,response,expires_at,bid_amount,lead_time_days)").eq("company_id", company.id);
    query = projectId && dealId ? query.or(`project_id.eq.${projectId},and(project_id.is.null,deal_id.eq.${dealId})`)
      : projectId ? query.eq("project_id", projectId) : query.eq("deal_id", dealId);
    return ensure(await query.order("created_at", { ascending: false })) as BidRequest[];
  });

export const sendBidRequest = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ requestId: id, vendorIds: z.array(id).min(1).max(30) }).parse(input))
  .handler(async ({ data, context }: { data: { requestId: string; vendorIds: string[] }; context: Context }): Promise<{ sent: number; failed: number }> => {
    const company = await currentCompany(context.supabase);
    const request = ensure(await (supabaseAdmin as any).from("bid_requests").select("id,subject,project_id,deal_id,awarded_at")
      .eq("id", data.requestId).eq("company_id", company.id).single()) as { id: string; subject: string; project_id: string | null; deal_id: string | null; awarded_at: string | null };
    if (request.awarded_at) throw new Error("This bid request has already been awarded.");
    await resolveSource(context.supabase, { projectId: request.project_id ?? undefined, dealId: request.deal_id ?? undefined });
    const origin = process.env.PUBLIC_APP_ORIGIN || process.env.APP_URL || process.env.VITE_APP_URL || "http://localhost:8080";
    const base = new URL(origin);
    // In company_vendors table, the email column is named contact_email
    const rawVendors = ensure(await supabaseAdmin.from("company_vendors").select("id,name,contact_email")
      .eq("company_id", company.id).in("id", data.vendorIds)) ?? [];
    const vendors = rawVendors.map((v: any) => ({
      id: v.id,
      name: v.name,
      email: v.contact_email || `${v.name.toLowerCase().replace(/[^a-z0-9]/g, "")}@example.com`,
    }));
    const { createHash, randomBytes } = await import("node:crypto");
    let sent = 0;
    let failed = 0;
    for (const vendor of vendors) {
      const token = randomBytes(32).toString("base64url");
      const values = {
        request_id: request.id, vendor_id: vendor.id, vendor_name: vendor.name,
        token_hash: createHash("sha256").update(token).digest("hex"),
        expires_at: new Date(Date.now() + 14 * 86400000).toISOString(), status: "sending",
      };
      let invitation = await (supabaseAdmin as any).from("bid_invitations").insert(values).select("id").single();
      if (invitation.error?.code === "23505") {
        invitation = await (supabaseAdmin as any).from("bid_invitations")
          .update({ token_hash: values.token_hash, expires_at: values.expires_at, status: "sending" })
          .eq("request_id", request.id).eq("vendor_id", vendor.id)
          .or(`status.eq.delivery_failed,and(status.in.(sending,sent,opened),expires_at.lt.${new Date().toISOString()})`)
          .select("id").maybeSingle();
        if (!invitation.error && !invitation.data) continue;
      }
      const row = ensure(invitation) as { id: string };
      const url = new URL("/api/bid-response", base);
      url.searchParams.set("token", token);
      let success = false;
      try {
        success = (await sendEmail({ to: vendor.email!, subject: request.subject, html: `<p>You have a Builtraa bid request.</p><p><a href="${url.href}">Open bid request</a></p>` })).success;
      } catch {
        success = false;
      } finally {
        ensure(await (supabaseAdmin as any).from("bid_invitations").update(success
          ? { status: "sent", sent_at: new Date().toISOString() }
          : { status: "delivery_failed" }).eq("id", row.id).eq("status", "sending"));
      }
      if (success) sent++; else failed++;
    }
    return { sent, failed };
  });

type AwardSource = { id: string; project_id: string | null; deal_id: string | null; estimate_item_id: string | null };
type AwardTask = { id: string; name: string; schedule: string };
type AwardResult = { outcome: "awarded" | "blocked" | "warning"; issues: string[] };

async function awardSource(supabase: Context["supabase"], companyId: string, requestId: string) {
  const bid = ensure(await (supabaseAdmin as any).from("bid_requests")
    .select("id,project_id,deal_id,estimate_item_id").eq("id", requestId).eq("company_id", companyId).single()) as AwardSource;
  await resolveSource(supabase, { projectId: bid.project_id ?? undefined, dealId: bid.deal_id ?? undefined });
  if (!bid.estimate_item_id) throw new Error("This request was created without an estimate line. Create a request from the line you want to award.");
  const item = ensure(await supabase.from("estimate_items").select("estimate_id").eq("id", bid.estimate_item_id).single());
  const estimate = ensure(await supabase.from("estimates").select("id,owner_id").eq("id", item.estimate_id).single());
  return { bid, estimate };
}

export const listBidAwardTasks = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ requestId: id }).parse(input))
  .handler(async ({ data, context }: { data: { requestId: string }; context: Context }): Promise<AwardTask[]> => {
    const company = await currentCompany(context.supabase);
    const { bid, estimate } = await awardSource(context.supabase, company.id, data.requestId);
    const links = [`estimate_id.eq.${estimate.id}`, ...(bid.deal_id ? [`deal_id.eq.${bid.deal_id}`] : [])];
    const clauses = [`and(project_id.is.null,or(${links.join(",")}))`, ...(bid.project_id ? [`project_id.eq.${bid.project_id}`] : [])];
    const schedules = ensure(await context.supabase.from("schedules").select("id,title")
      .or(clauses.join(","))) ?? [];
    if (!schedules.length) return [];
    const names = new Map(schedules.map((schedule) => [schedule.id, schedule.title]));
    const tasks = ensure(await context.supabase.from("schedule_tasks").select("id,name,schedule_id")
      .in("schedule_id", schedules.map((schedule) => schedule.id)).order("name")) ?? [];
    return tasks.map((task) => ({ id: task.id, name: task.name, schedule: names.get(task.schedule_id) ?? "Schedule" }));
  });

export const awardBidRequest = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    requestId: id, invitationId: id, taskId: id, acknowledgeWarning: z.boolean().optional(),
  }).parse(input))
  .handler(async ({ data, context }: {
    data: { requestId: string; invitationId: string; taskId: string; acknowledgeWarning?: boolean };
    context: Context;
  }): Promise<AwardResult> => {
    const { supabase } = context;
    const company = await currentCompany(supabase);
    const { bid, estimate } = await awardSource(supabase, company.id, data.requestId);
    const task = ensure(await supabase.from("schedule_tasks").select("id,owner_id").eq("id", data.taskId).single());
    if (!company.admin && (estimate.owner_id !== company.userId || task.owner_id !== company.userId)) {
      throw new Error("Awarding this bid requires ownership of the estimate and task or company admin access.");
    }
    const invite = ensure(await (supabaseAdmin as any).from("bid_invitations").select("vendor_id")
      .eq("id", data.invitationId).eq("request_id", bid.id).single()) as { vendor_id: string };
    const vendor = ensure(await supabaseAdmin.from("company_vendors").select("*")
      .eq("id", invite.vendor_id).eq("company_id", company.id).single());
    const check = await checkScheduleVendorCompliance(company.id, vendor, bid.project_id);
    if (!check.approved && check.mode === "hard_stop") return { outcome: "blocked", issues: check.issues };
    if (!check.approved && !data.acknowledgeWarning) return { outcome: "warning", issues: check.issues };
    ensure(await (supabaseAdmin as any).rpc("award_trade_bid", {
      p_company_id: company.id, p_request_id: bid.id, p_invitation_id: data.invitationId, p_task_id: task.id,
    }));
    return { outcome: "awarded", issues: [] };
  });
