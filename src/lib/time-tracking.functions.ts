import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

// Helper to resolve user's company ID (or auto-create one)
async function resolveUserCompanyId(userId: string, requestedCompanyId?: string): Promise<string> {
  if (requestedCompanyId) {
    const { data: owned } = await (supabaseAdmin as any)
      .from("companies")
      .select("id")
      .eq("id", requestedCompanyId)
      .eq("owner_id", userId)
      .maybeSingle();
    if (owned?.id) return owned.id;

    const { data: member } = await (supabaseAdmin as any)
      .from("company_members")
      .select("company_id")
      .eq("company_id", requestedCompanyId)
      .eq("user_id", userId)
      .eq("status", "active")
      .maybeSingle();
    if (member?.company_id) return member.company_id;
  }

  const { data: ownedCompanies } = await (supabaseAdmin as any)
    .from("companies")
    .select("id")
    .eq("owner_id", userId)
    .order("created_at", { ascending: false })
    .limit(1);

  if (ownedCompanies?.[0]?.id) return ownedCompanies[0].id;

  const { data: memberRows } = await (supabaseAdmin as any)
    .from("company_members")
    .select("company_id")
    .eq("user_id", userId)
    .eq("status", "active")
    .limit(1);

  if (memberRows?.[0]?.company_id) return memberRows[0].company_id;

  // Auto-create company if user has none
  const { data: userProfile } = await (supabaseAdmin as any)
    .from("profiles")
    .select("company, full_name, display_name")
    .eq("id", userId)
    .maybeSingle();

  const defaultName = userProfile?.company?.trim() || "My Company";

  const { data: created, error: createErr } = await (supabaseAdmin as any)
    .from("companies")
    .insert({ owner_id: userId, name: defaultName, work_days: [1, 2, 3, 4, 5] })
    .select()
    .single();

  if (createErr || !created?.id) {
    throw new Error("Unable to initialize company profile for this user.");
  }

  return created.id;
}

export type TimePerson = {
  memberId: string | null;
  userId: string | null;
  name: string;
};

// 1. Get Time Company context (company + team people)
export const getTimeCompanyContext = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{
    user: { id: string; email?: string };
    company: { id: string; name: string; owner_id: string } | null;
    people: TimePerson[];
  }> => {
    const userId = context.userId;
    const companyId = await resolveUserCompanyId(userId);

    const { data: company, error: cErr } = await (supabaseAdmin as any)
      .from("companies")
      .select("id, name, owner_id")
      .eq("id", companyId)
      .single();

    if (cErr) throw new Error(cErr.message);

    // Get user info
    const { data: userRecord } = await (supabaseAdmin as any).auth.admin.getUserById(userId);
    const userEmail = userRecord?.user?.email || "";

    const people: TimePerson[] = [];

    // Get company members
    const { data: members } = await (supabaseAdmin as any)
      .from("company_members")
      .select("id, user_id, email, status")
      .eq("company_id", companyId);

    for (const m of members ?? []) {
      if (m.status === "disabled") continue;
      people.push({ memberId: m.id, userId: m.user_id, name: m.email });
    }

    if (userEmail && !people.some((p) => p.name === userEmail)) {
      people.unshift({ memberId: null, userId, name: userEmail });
    }

    return {
      user: { id: userId, email: userEmail },
      company,
      people,
    };
  });

// 2. Get activities and their member rate overrides
const GetActivitiesInput = z.object({
  companyId: z.string().uuid().optional(),
});

export const getTimeActivities = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => GetActivitiesInput.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const companyId = await resolveUserCompanyId(userId, data.companyId);

    const { data: activities, error: aErr } = await (supabaseAdmin as any)
      .from("time_activities")
      .select("*")
      .eq("company_id", companyId)
      .order("name", { ascending: true });

    if (aErr) throw new Error(aErr.message);

    const activityIds = (activities ?? []).map((a: any) => a.id);
    let members: any[] = [];

    if (activityIds.length > 0) {
      const { data: mRows } = await (supabaseAdmin as any)
        .from("time_activity_members")
        .select("*")
        .in("activity_id", activityIds);
      members = mRows ?? [];
    }

    return { activities: activities ?? [], members, companyId };
  });

// 3. Save activity (insert or update)
const MemberOverrideSchema = z.object({
  memberId: z.string().nullable().optional(),
  userId: z.string().nullable().optional(),
  display_name: z.string().min(1),
  cost_rate: z.number().nullable().optional(),
  markup_pct: z.number().nullable().optional(),
});

const SaveActivityInput = z.object({
  id: z.string().uuid().optional(),
  companyId: z.string().uuid().optional(),
  name: z.string().min(1, "Activity name is required"),
  description: z.string().nullable().optional(),
  cost_code: z.string().nullable().optional(),
  cost_rate: z.number().min(0, "Cost rate must be positive"),
  markup_pct: z.number().min(0, "Markup percentage must be positive"),
  taxable: z.boolean().default(false),
  billable: z.boolean().default(true),
  members: z.array(MemberOverrideSchema).optional(),
});

export const saveTimeActivity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => SaveActivityInput.parse(input))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const companyId = await resolveUserCompanyId(userId, data.companyId);

    const payload = {
      company_id: companyId,
      owner_id: userId,
      name: data.name.trim(),
      description: data.description?.trim() || null,
      cost_code: data.cost_code?.trim() || null,
      cost_rate: data.cost_rate,
      markup_pct: data.markup_pct,
      taxable: data.taxable,
      billable: data.billable,
      is_active: true,
    };

    let activityId = data.id;

    if (activityId) {
      const { error } = await (supabaseAdmin as any)
        .from("time_activities")
        .update(payload)
        .eq("id", activityId)
        .eq("company_id", companyId);
      if (error) throw new Error(error.message);
    } else {
      const { data: created, error } = await (supabaseAdmin as any)
        .from("time_activities")
        .insert(payload)
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      activityId = created.id;
    }

    // Update member rate overrides if provided
    if (activityId && data.members !== undefined) {
      await (supabaseAdmin as any)
        .from("time_activity_members")
        .delete()
        .eq("activity_id", activityId);

      const memberRows = data.members
        .filter((m) => m.cost_rate != null || m.markup_pct != null)
        .map((m) => ({
          activity_id: activityId,
          company_id: companyId,
          member_id: m.memberId || null,
          user_id: m.userId || null,
          display_name: m.display_name,
          cost_rate: m.cost_rate ?? null,
          markup_pct: m.markup_pct ?? null,
        }));

      if (memberRows.length > 0) {
        await (supabaseAdmin as any).from("time_activity_members").insert(memberRows);
      }
    }

    return { success: true, activityId };
  });

// 4. Delete activity
const DeleteActivityInput = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid().optional(),
});

export const deleteTimeActivity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => DeleteActivityInput.parse(input))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const companyId = await resolveUserCompanyId(userId, data.companyId);

    const { error } = await (supabaseAdmin as any)
      .from("time_activities")
      .delete()
      .eq("id", data.id)
      .eq("company_id", companyId);

    if (error) throw new Error(error.message);

    return { success: true };
  });

// 5. Seed standard construction activities
export const seedStandardActivities = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const userId = context.userId;
    const companyId = await resolveUserCompanyId(userId);

    const standard = [
      { name: "Project Management", cost_code: "01-100", cost_rate: 75, markup_pct: 30, billable: true },
      { name: "Site Supervision", cost_code: "01-200", cost_rate: 60, markup_pct: 25, billable: true },
      { name: "Framing & Carpentry", cost_code: "06-100", cost_rate: 55, markup_pct: 25, billable: true },
      { name: "Drywall & Finish", cost_code: "09-200", cost_rate: 48, markup_pct: 25, billable: true },
      { name: "Electrical & Wiring", cost_code: "16-100", cost_rate: 70, markup_pct: 30, billable: true },
      { name: "Plumbing & Piping", cost_code: "15-100", cost_rate: 70, markup_pct: 30, billable: true },
      { name: "Demolition & Site Prep", cost_code: "02-100", cost_rate: 45, markup_pct: 20, billable: true },
      { name: "Clean Up & Hauling", cost_code: "01-700", cost_rate: 35, markup_pct: 20, billable: true },
    ];

    const rows = standard.map((s) => ({
      company_id: companyId,
      owner_id: userId,
      name: s.name,
      cost_code: s.cost_code,
      cost_rate: s.cost_rate,
      markup_pct: s.markup_pct,
      taxable: false,
      billable: s.billable,
      is_active: true,
    }));

    const { error } = await (supabaseAdmin as any).from("time_activities").insert(rows);
    if (error) throw new Error(error.message);

    return { success: true, count: rows.length };
  });

// 6. Get Time Entries
const GetEntriesInput = z.object({
  companyId: z.string().uuid().optional(),
});

export const getTimeEntries = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => GetEntriesInput.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const companyId = await resolveUserCompanyId(userId, data.companyId);

    const { data: entries, error } = await (supabaseAdmin as any)
      .from("time_entries")
      .select("*")
      .eq("company_id", companyId)
      .order("entry_date", { ascending: false })
      .limit(300);

    if (error) throw new Error(error.message);

    return { entries: entries ?? [], companyId };
  });

// 7. Save Time Entry
const SaveEntryInput = z.object({
  id: z.string().uuid().optional(),
  companyId: z.string().uuid().optional(),
  activity_id: z.string().uuid().nullable().optional(),
  project_id: z.string().uuid().nullable().optional(),
  deal_id: z.string().uuid().nullable().optional(),
  member_id: z.string().uuid().nullable().optional(),
  person_name: z.string().min(1, "Person name is required"),
  entry_date: z.string().min(1, "Date is required"),
  hours: z.number().min(0.01, "Hours must be greater than zero"),
  notes: z.string().nullable().optional(),
  cost_rate: z.number().default(0),
  markup_pct: z.number().default(0),
  billable: z.boolean().default(true),
});

export const saveTimeEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => SaveEntryInput.parse(input))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const companyId = await resolveUserCompanyId(userId, data.companyId);

    const costAmount = data.hours * data.cost_rate;
    const billableAmount = data.billable
      ? data.hours * (data.cost_rate * (1 + data.markup_pct / 100))
      : 0;

    const payload = {
      company_id: companyId,
      owner_id: userId,
      activity_id: data.activity_id || null,
      project_id: data.project_id || null,
      deal_id: data.deal_id || null,
      member_id: data.member_id || null,
      person_name: data.person_name,
      entry_date: data.entry_date,
      hours: data.hours,
      notes: data.notes?.trim() || null,
      cost_rate: data.cost_rate,
      markup_pct: data.markup_pct,
      cost_amount: Math.round(costAmount * 100) / 100,
      billable_amount: Math.round(billableAmount * 100) / 100,
      billable: data.billable,
    };

    if (data.id) {
      const { data: updated, error } = await (supabaseAdmin as any)
        .from("time_entries")
        .update(payload)
        .eq("id", data.id)
        .eq("company_id", companyId)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return { entry: updated };
    } else {
      const { data: created, error } = await (supabaseAdmin as any)
        .from("time_entries")
        .insert(payload)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return { entry: created };
    }
  });

// 8. Delete Time Entry
const DeleteEntryInput = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid().optional(),
});

export const deleteTimeEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => DeleteEntryInput.parse(input))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const companyId = await resolveUserCompanyId(userId, data.companyId);

    const { error } = await (supabaseAdmin as any)
      .from("time_entries")
      .delete()
      .eq("id", data.id)
      .eq("company_id", companyId);

    if (error) throw new Error(error.message);

    return { success: true };
  });
