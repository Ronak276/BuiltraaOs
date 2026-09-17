import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  buildCalendar, DEFAULT_WORK_DAYS, normalizeWorkDays, type WorkCalendar, type WorkdayException,
} from "@/lib/workdays";

export const WORK_CALENDAR_KEY = ["work-calendar"] as const;

export type WorkCalendarData = {
  companyId: string | null;
  workDays: number[];
  exceptions: WorkdayException[];
  calendar: WorkCalendar;
  holidayPreferences?: Record<string, boolean>;
};

async function loadWorkCalendar(): Promise<WorkCalendarData> {
  // 1. Resolve user's active company
  const { data: { user } } = await supabase.auth.getUser();
  let company: any = null;

  if (user?.id) {
    const { data: owned } = await supabase
      .from("companies")
      .select("id, work_days")
      .eq("owner_id", user.id)
      .limit(1)
      .maybeSingle();
    company = owned;

    if (!company) {
      const { data: member } = await supabase
        .from("company_members")
        .select("company_id")
        .eq("user_id", user.id)
        .eq("status", "active")
        .limit(1)
        .maybeSingle();

      if (member?.company_id) {
        const { data: memberComp } = await supabase
          .from("companies")
          .select("id, work_days")
          .eq("id", member.company_id)
          .maybeSingle();
        company = memberComp;
      }
    }
  }

  if (!company) {
    const { data: fallbackComp } = await supabase
      .from("companies")
      .select("id, work_days")
      .limit(1)
      .maybeSingle();
    company = fallbackComp;
  }

  const workDays = normalizeWorkDays(company?.work_days);

  let exceptions: WorkdayException[] = [];
  let holidayPreferences: Record<string, boolean> = {};

  if (company?.id) {
    const { data } = await supabase
      .from("company_workday_exceptions")
      .select("*")
      .eq("company_id", company.id)
      .order("exception_date");
    exceptions = (data ?? []) as unknown as WorkdayException[];

    try {
      const { data: appSetting } = await (supabase as any)
        .from("app_settings")
        .select("value")
        .eq("key", `company_holidays_${company.id}`)
        .maybeSingle();
      if (appSetting?.value) {
        holidayPreferences = JSON.parse(appSetting.value);
      }
    } catch {
      // ignore
    }
  }

  return {
    companyId: company?.id ?? null,
    workDays,
    exceptions,
    calendar: buildCalendar(workDays, exceptions),
    holidayPreferences,
  };
}

/** The company's working calendar — weekdays worked plus observed days off. */
export function useWorkCalendar() {
  return useQuery({
    queryKey: WORK_CALENDAR_KEY,
    queryFn: loadWorkCalendar,
    staleTime: 5 * 60_000,
  });
}

export { loadWorkCalendar };
