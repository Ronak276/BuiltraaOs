import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { evaluateVendorCompliance } from "@/lib/vendor-onboarding";

const modeSchema = z.enum(["warning_only", "hard_stop"]);
const companyInput = z.object({ companyId: z.string().uuid() });

async function readPolicy(companyId: string | null) {
  if (!companyId) return "warning_only" as const;
  const { data, error } = await supabaseAdmin.from("companies")
    .select("vendor_assignment_policy").eq("id", companyId).single();
  if (error?.code === "42703" || error?.code === "PGRST204") {
    throw new Error("Apply the VM-16 database migration to load this policy.");
  }
  if (error) throw new Error("Could not load the vendor assignment policy.");
  return modeSchema.catch("warning_only").parse(data?.vendor_assignment_policy);
}

async function companyAccess(companyId: string, userId: string) {
  const [owner, member] = await Promise.all([
    supabaseAdmin.from("companies").select("id").eq("id", companyId).eq("owner_id", userId).maybeSingle(),
    supabaseAdmin.from("company_members").select("role").eq("company_id", companyId)
      .eq("user_id", userId).eq("status", "active").maybeSingle(),
  ]);
  if (owner.error || member.error) throw new Error("Could not verify company access.");
  return {
    canRead: !!owner.data || !!member.data,
    canEdit: !!owner.data || ["admin", "super_admin"].includes(member.data?.role ?? ""),
  };
}

export const getVendorAssignmentPolicy = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => companyInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: auth } = await context.supabase.auth.getUser();
    if (!auth.user) throw new Error("Sign in required.");
    const access = await companyAccess(data.companyId, auth.user.id);
    if (!access.canRead) throw new Error("Company access required.");
    return { mode: await readPolicy(data.companyId), canEdit: access.canEdit };
  });

export const saveVendorAssignmentPolicy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => companyInput.extend({ mode: modeSchema }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: auth } = await context.supabase.auth.getUser();
    if (!auth.user || !(await companyAccess(data.companyId, auth.user.id)).canEdit) {
      throw new Error("Company admin access required.");
    }
    const { error } = await supabaseAdmin.from("companies")
      .update({ vendor_assignment_policy: data.mode }).eq("id", data.companyId);
    if (error) throw error;
    return { mode: data.mode, canEdit: true };
  });

async function scheduleCompany(ownerId: string) {
  const owned = await supabaseAdmin.from("companies").select("id").eq("owner_id", ownerId)
    .order("created_at").order("id").limit(1).maybeSingle();
  if (owned.error) throw owned.error;
  if (owned.data) return owned.data.id;
  const member = await supabaseAdmin.from("company_members").select("company_id")
    .eq("user_id", ownerId).eq("status", "active").order("company_id").limit(1).maybeSingle();
  if (member.error) throw member.error;
  return member.data?.company_id ?? null;
}

export const assignScheduleVendor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    scheduleId: z.string().uuid(),
    taskId: z.string().uuid(),
    vendorId: z.string().uuid(),
    acknowledgeWarning: z.boolean().optional(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const [schedule, task] = await Promise.all([
      supabase.from("schedules").select("owner_id, project_id").eq("id", data.scheduleId).single(),
      supabase.from("schedule_tasks").select("id").eq("id", data.taskId).eq("schedule_id", data.scheduleId).single(),
    ]);
    if (schedule.error || task.error) throw new Error("Schedule task is unavailable.");
    const companyId = await scheduleCompany(schedule.data.owner_id);
    const companyVendor = await supabase.from("company_vendors").select("*").eq("id", data.vendorId).maybeSingle();
    if (companyVendor.error) throw companyVendor.error;
    if (companyVendor.data?.company_id && companyVendor.data.company_id !== companyId) {
      throw new Error("Vendor is not in this schedule’s company.");
    }
    const legacyVendor = companyVendor.data ? null : await supabase.from("vendors").select("*").eq("id", data.vendorId).maybeSingle();
    if (legacyVendor?.error) throw legacyVendor.error;
    const vendor = companyVendor.data ?? legacyVendor?.data;
    if (!vendor) throw new Error("Vendor is unavailable.");

    const { mode, approved, issues } = await checkScheduleVendorCompliance(companyId, vendor, schedule.data.project_id);
    if (!approved && mode === "hard_stop") return { outcome: "blocked" as const, issues };
    if (!approved && !data.acknowledgeWarning) return { outcome: "warning" as const, issues };

    const { error } = await supabase.from("schedule_tasks")
      .update({ assignee_kind: "vendor", assignee_member_id: data.vendorId })
      .eq("id", data.taskId).eq("schedule_id", data.scheduleId).select("id").single();
    if (error) throw error;
    return { outcome: "assigned" as const, issues };
  });

export async function checkScheduleVendorCompliance(
  companyId: string | null,
  vendor: { id: string; [key: string]: unknown },
  projectId: string | null,
) {
  const [mode, compliance] = await Promise.all([
    readPolicy(companyId),
    (supabaseAdmin as any).from("app_settings").select("value")
      .eq("key", `vendor_compliance:${vendor.id}`).maybeSingle(),
  ]);
  if (compliance.error) throw compliance.error;
  const stored = typeof compliance.data?.value === "string"
    ? JSON.parse(compliance.data.value)
    : compliance.data?.value;
  const result = evaluateVendorCompliance({ ...vendor, ...stored, project_id: projectId });
  const issues = [...result.expired, ...result.missing.map((document) => `Missing ${document}`)];
  return { mode, approved: result.isApproved, issues };
}
