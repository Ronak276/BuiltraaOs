import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  buildCalendar, DEFAULT_WORK_DAYS, type WorkCalendar, type WorkdayException,
} from "@/lib/workdays";

export const WORK_CALENDAR_KEY = ["work-calendar"] as const;

export type WorkCalendarData = {
  companyId: string | null;
  workDays: number[];
  exceptions: WorkdayException[];
  calendar: WorkCalendar;
};

async function loadWorkCalendar(): Promise<WorkCalendarData> {
  const { data: company } = await supabase
    .from("companies")
    .select("id, work_days")
    .limit(1)
    .maybeSingle();

  const workDays = (company?.work_days as number[] | null)?.length
    ? (company!.work_days as number[]).map(Number)
    : DEFAULT_WORK_DAYS;

  let exceptions: WorkdayException[] = [];
  if (company?.id) {
    const { data } = await supabase
      .from("company_workday_exceptions")
      .select("*")
      .eq("company_id", company.id)
      .order("exception_date");
    exceptions = (data ?? []) as unknown as WorkdayException[];
  }

  return {
    companyId: company?.id ?? null,
    workDays,
    exceptions,
    calendar: buildCalendar(workDays, exceptions),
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
