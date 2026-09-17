import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  normalizeWorkDays, DEFAULT_WORK_DAYS, type WorkdayException,
} from "@/lib/workdays";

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

  // If no company exists for this user, automatically create a default company profile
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
    console.error("[resolveUserCompanyId] Error creating company for user:", createErr);
    throw new Error("Unable to initialize company profile for this user.");
  }

  return created.id;
}

const GetCalendarInput = z.object({
  companyId: z.string().uuid().optional(),
});

export const getWorkCalendarData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => GetCalendarInput.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const companyId = await resolveUserCompanyId(userId, data.companyId);

    // 1. Fetch company work_days
    const { data: company, error: cErr } = await (supabaseAdmin as any)
      .from("companies")
      .select("id, work_days")
      .eq("id", companyId)
      .single();

    if (cErr) throw new Error(cErr.message);

    const workDays = normalizeWorkDays(company?.work_days);

    // 2. Fetch exceptions
    const { data: exceptionsRows, error: exErr } = await (supabaseAdmin as any)
      .from("company_workday_exceptions")
      .select("*")
      .eq("company_id", companyId)
      .order("exception_date", { ascending: true });

    if (exErr) throw new Error(exErr.message);

    // 3. Fetch holiday preferences from app_settings
    let holidayPreferences: Record<string, boolean> = {};
    try {
      const { data: setting } = await (supabaseAdmin as any)
        .from("app_settings")
        .select("value")
        .eq("key", `company_holidays_${companyId}`)
        .maybeSingle();

      if (setting?.value) {
        holidayPreferences = JSON.parse(setting.value);
      }
    } catch {
      // ignore
    }

    const exceptions: WorkdayException[] = (exceptionsRows ?? []).map((row: any) => ({
      id: row.id,
      company_id: row.company_id,
      exception_date: row.exception_date,
      end_date: row.end_date ?? null,
      label: row.label,
      kind: row.kind,
      source: row.source,
      is_observed: row.is_observed ?? (row.kind === "holiday" || row.kind === "custom_off"),
      notes: row.notes ?? null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));

    return {
      companyId,
      workDays,
      exceptions,
      holidayPreferences,
    };
  });

const SaveWorkWeekInput = z.object({
  companyId: z.string().uuid().optional(),
  workDays: z.array(z.number().int().min(0).max(6)).min(1, "Select at least one work day"),
});

export const saveWorkWeek = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => SaveWorkWeekInput.parse(input))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const companyId = await resolveUserCompanyId(userId, data.companyId);

    const sortedDays = [...new Set(data.workDays)].sort();

    const { error } = await (supabaseAdmin as any)
      .from("companies")
      .update({ work_days: sortedDays })
      .eq("id", companyId);

    if (error) throw new Error(error.message);

    return { success: true, workDays: sortedDays };
  });

const AddExceptionInput = z.object({
  companyId: z.string().uuid().optional(),
  exception_date: z.string().min(1, "Start date is required"),
  end_date: z.string().nullable().optional(),
  label: z.string().min(1, "Name is required"),
  kind: z.enum(["closure", "working_day", "custom_off", "working_override"]).default("closure"),
  notes: z.string().nullable().optional(),
});

export const addWorkdayException = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => AddExceptionInput.parse(input))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const companyId = await resolveUserCompanyId(userId, data.companyId);

    // Map kind to DB check constraint ('holiday', 'custom_off', 'working_override')
    const dbKind =
      data.kind === "working_day" || data.kind === "working_override"
        ? "working_override"
        : "custom_off";

    const label = data.label.trim();
    const startDate = data.exception_date;
    const endDate = data.end_date && data.end_date > startDate ? data.end_date : null;

    // Generate date array for ranges to guarantee full calendar coverage
    const rowsToInsert: any[] = [];
    if (endDate) {
      let cur = new Date(`${startDate}T00:00:00Z`);
      const end = new Date(`${endDate}T00:00:00Z`);
      let guard = 0;
      while (cur <= end && guard++ < 366) {
        const iso = cur.toISOString().slice(0, 10);
        rowsToInsert.push({
          company_id: companyId,
          exception_date: iso,
          kind: dbKind,
          label: `${label} (${startDate} to ${endDate})`,
          source: "custom",
        });
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
    } else {
      rowsToInsert.push({
        company_id: companyId,
        exception_date: startDate,
        kind: dbKind,
        label,
        source: "custom",
      });
    }

    const { data: inserted, error } = await (supabaseAdmin as any)
      .from("company_workday_exceptions")
      .insert(rowsToInsert)
      .select();

    if (error) throw new Error(error.message);

    return { success: true, count: inserted.length };
  });

const DeleteExceptionInput = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid().optional(),
});

export const deleteWorkdayException = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => DeleteExceptionInput.parse(input))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const companyId = await resolveUserCompanyId(userId, data.companyId);

    const { error } = await (supabaseAdmin as any)
      .from("company_workday_exceptions")
      .delete()
      .eq("id", data.id)
      .eq("company_id", companyId);

    if (error) throw new Error(error.message);

    return { success: true };
  });

const ToggleHolidayInput = z.object({
  companyId: z.string().uuid().optional(),
  label: z.string().min(1),
  date: z.string().min(1),
  observed: z.boolean(),
});

export const toggleWorkdayHoliday = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => ToggleHolidayInput.parse(input))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const companyId = await resolveUserCompanyId(userId, data.companyId);

    // 1. If observed, ensure an exception row exists
    if (data.observed) {
      // Check if already exists
      const { data: existing } = await (supabaseAdmin as any)
        .from("company_workday_exceptions")
        .select("id")
        .eq("company_id", companyId)
        .eq("exception_date", data.date)
        .limit(1);

      if (!existing?.length) {
        const { error } = await (supabaseAdmin as any)
          .from("company_workday_exceptions")
          .insert({
            company_id: companyId,
            exception_date: data.date,
            kind: "holiday",
            label: data.label,
            source: "us_federal",
          });
        if (error) throw new Error(error.message);
      }
    } else {
      // If unchecked, delete holiday exception for that date
      const { error } = await (supabaseAdmin as any)
        .from("company_workday_exceptions")
        .delete()
        .eq("company_id", companyId)
        .eq("exception_date", data.date);
      if (error) throw new Error(error.message);
    }

    // 2. Persist holiday preferences in app_settings
    try {
      const key = `company_holidays_${companyId}`;
      const { data: currentSetting } = await (supabaseAdmin as any)
        .from("app_settings")
        .select("value")
        .eq("key", key)
        .maybeSingle();

      let prefs: Record<string, boolean> = {};
      if (currentSetting?.value) {
        prefs = JSON.parse(currentSetting.value);
      }
      prefs[data.label] = data.observed;

      await (supabaseAdmin as any).from("app_settings").upsert({
        key,
        value: JSON.stringify(prefs),
        updated_at: new Date().toISOString(),
      });
    } catch (err) {
      console.warn("[toggleWorkdayHoliday] Could not update app_settings:", err);
    }

    return { success: true, observed: data.observed };
  });
