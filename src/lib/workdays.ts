/**
 * Company working calendar.
 *
 * A schedule task may only start or finish on a working day. Working days are
 * the company's chosen weekdays, minus observed holidays and closures, plus
 * any date explicitly marked as a working day.
 */

export const WEEKDAYS = [
  { value: 1, short: "Mon", label: "Monday", name: "monday" },
  { value: 2, short: "Tue", label: "Tuesday", name: "tuesday" },
  { value: 3, short: "Wed", label: "Wednesday", name: "wednesday" },
  { value: 4, short: "Thu", label: "Thursday", name: "thursday" },
  { value: 5, short: "Fri", label: "Friday", name: "friday" },
  { value: 6, short: "Sat", label: "Saturday", name: "saturday" },
  { value: 0, short: "Sun", label: "Sunday", name: "sunday" },
] as const;

export const DEFAULT_WORK_DAYS = [1, 2, 3, 4, 5];

export function normalizeWorkDays(raw: unknown): number[] {
  if (!raw || !Array.isArray(raw)) return DEFAULT_WORK_DAYS;
  const nameToNum: Record<string, number> = {
    monday: 1, mon: 1, "1": 1,
    tuesday: 2, tue: 2, "2": 2,
    wednesday: 3, wed: 3, "3": 3,
    thursday: 4, thu: 4, "4": 4,
    friday: 5, fri: 5, "5": 5,
    saturday: 6, sat: 6, "6": 6,
    sunday: 0, sun: 0, "0": 0,
  };
  const set = new Set<number>();
  for (const item of raw) {
    if (typeof item === "number" && Number.isInteger(item) && item >= 0 && item <= 6) {
      set.add(item);
    } else if (typeof item === "string") {
      const lower = item.toLowerCase().trim();
      if (nameToNum[lower] !== undefined) {
        set.add(nameToNum[lower]);
      } else {
        const parsed = parseInt(lower, 10);
        if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 6) {
          set.add(parsed);
        }
      }
    }
  }
  return set.size > 0 ? Array.from(set).sort() : DEFAULT_WORK_DAYS;
}

export type WorkdayExceptionKind = "holiday" | "closure" | "working_day" | "custom_off" | "working_override";

export type WorkdayException = {
  id: string;
  company_id: string;
  owner_id?: string | null;
  exception_date: string;
  end_date?: string | null;
  label: string;
  kind: WorkdayExceptionKind;
  is_observed?: boolean;
  source: "builtin" | "custom" | "us_federal";
  notes?: string | null;
  created_at: string;
  updated_at: string;
};

export type WorkCalendar = {
  workDays: Set<number>;
  /** Dates that are off even though the weekday is a working one. */
  blocked: Set<string>;
  /** Dates that are on even though the weekday is not a working one. */
  forced: Set<string>;
};

const MS_DAY = 86_400_000;

function parse(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00Z`);
}
function fmt(d: Date): string {
  return d.toISOString().slice(0, 10);
}
function step(isoDate: string, n: number): string {
  const d = parse(isoDate);
  d.setUTCDate(d.getUTCDate() + n);
  return fmt(d);
}

/** Every date covered by an exception, inclusive of an optional end date. */
function spanDates(ex: WorkdayException): string[] {
  const out: string[] = [];
  const start = ex.exception_date;
  const end = ex.end_date && ex.end_date > start ? ex.end_date : start;
  let cur = start;
  let guard = 0;
  while (cur <= end && guard++ < 400) {
    out.push(cur);
    cur = step(cur, 1);
  }
  return out;
}

export function buildCalendar(
  workDays: number[] | null | undefined,
  exceptions: WorkdayException[] | null | undefined,
): WorkCalendar {
  const days = workDays?.length ? workDays : DEFAULT_WORK_DAYS;
  const cal: WorkCalendar = {
    workDays: new Set(days.map(Number)),
    blocked: new Set(),
    forced: new Set(),
  };
  for (const ex of exceptions ?? []) {
    if (ex.kind === "working_day" || ex.kind === "working_override") {
      for (const d of spanDates(ex)) cal.forced.add(d);
    } else if (ex.is_observed ?? (ex.kind === "holiday" || ex.kind === "custom_off" || ex.kind === "closure")) {
      for (const d of spanDates(ex)) cal.blocked.add(d);
    }
  }
  return cal;
}

/** A calendar with no restrictions — every day works. */
export const ALWAYS_ON: WorkCalendar = {
  workDays: new Set([0, 1, 2, 3, 4, 5, 6]),
  blocked: new Set(),
  forced: new Set(),
};

export function isWorkday(cal: WorkCalendar | null | undefined, isoDate: string): boolean {
  if (!cal) return true;
  if (cal.forced.has(isoDate)) return true;
  if (cal.blocked.has(isoDate)) return false;
  return cal.workDays.has(parse(isoDate).getUTCDay());
}

/** The first working day on or after `isoDate` (or on or before, going back). */
export function snapToWorkday(
  cal: WorkCalendar | null | undefined,
  isoDate: string,
  direction: 1 | -1 = 1,
): string {
  if (!cal) return isoDate;
  let cur = isoDate;
  for (let i = 0; i < 400; i++) {
    if (isWorkday(cal, cur)) return cur;
    cur = step(cur, direction);
  }
  return isoDate;
}

/**
 * Moves `n` working days from `isoDate` (which is snapped first).
 * `addWorkdays(cal, start, 0)` is the snapped start itself, so a task of
 * duration D runs from start to `addWorkdays(cal, start, D - 1)`.
 */
export function addWorkdays(
  cal: WorkCalendar | null | undefined,
  isoDate: string,
  n: number,
): string {
  if (!cal) return step(isoDate, n);
  const dir: 1 | -1 = n < 0 ? -1 : 1;
  let cur = snapToWorkday(cal, isoDate, dir);
  let remaining = Math.abs(n);
  let guard = 0;
  while (remaining > 0 && guard++ < 4000) {
    cur = step(cur, dir);
    if (isWorkday(cal, cur)) remaining--;
  }
  return cur;
}

/** Working days from `a` to `b` inclusive; 0 when b is before a. */
export function workdaysBetween(
  cal: WorkCalendar | null | undefined,
  a: string,
  b: string,
): number {
  if (b < a) return 0;
  if (!cal) return Math.round((parse(b).getTime() - parse(a).getTime()) / MS_DAY) + 1;
  let count = 0;
  let cur = a;
  let guard = 0;
  while (cur <= b && guard++ < 4000) {
    if (isWorkday(cal, cur)) count++;
    cur = step(cur, 1);
  }
  return count;
}

/** e.g. "Mon–Fri · 11 days off in 2026". */
export function describeCalendar(cal: WorkCalendar, year: number): string {
  const on = WEEKDAYS.filter((d) => cal.workDays.has(d.value));
  const week =
    on.length === 7
      ? "Every day"
      : on.length === 0
        ? "No working days set"
        : on.map((d) => d.short).join(", ");
  const off = [...cal.blocked].filter((d) => d.startsWith(String(year))).length;
  return `${week} · ${off} ${off === 1 ? "day" : "days"} off in ${year}`;
}
