/**
 * US public holiday list, computed locally for any year.
 * Pure date maths — no seeding job and no external API.
 */

export type BuiltinHoliday = {
  /** Stable key so a company's choice survives across years. */
  key: string;
  label: string;
  /** YYYY-MM-DD */
  date: string;
  /** Federal holidays are observed by default; the rest start unchecked. */
  federal: boolean;
};

const iso = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** The nth (1-based) `weekday` of a month; pass -1 for the last one. */
function nthWeekday(year: number, month: number, weekday: number, nth: number): string {
  if (nth < 0) {
    const last = new Date(Date.UTC(year, month, 0));
    const back = (last.getUTCDay() - weekday + 7) % 7;
    last.setUTCDate(last.getUTCDate() - back);
    return last.toISOString().slice(0, 10);
  }
  const first = new Date(Date.UTC(year, month - 1, 1));
  const forward = (weekday - first.getUTCDay() + 7) % 7;
  first.setUTCDate(1 + forward + (nth - 1) * 7);
  return first.toISOString().slice(0, 10);
}

/** Anonymous Gregorian computus. */
function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(year, month, day);
}

/** Federal holidays falling on a weekend are observed on the nearest weekday. */
function observed(dateISO: string): string {
  const d = new Date(`${dateISO}T00:00:00Z`);
  const day = d.getUTCDay();
  if (day === 6) d.setUTCDate(d.getUTCDate() - 1);
  if (day === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function shift(dateISO: string, days: number): string {
  const d = new Date(`${dateISO}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function usHolidays(year: number): BuiltinHoliday[] {
  const easter = easterSunday(year);
  const thanksgiving = nthWeekday(year, 11, 4, 4);

  const list: BuiltinHoliday[] = [
    { key: "new_years", label: "New Year's Day", date: observed(iso(year, 1, 1)), federal: true },
    { key: "mlk", label: "Martin Luther King Jr. Day", date: nthWeekday(year, 1, 1, 3), federal: true },
    { key: "valentines", label: "Valentine's Day", date: iso(year, 2, 14), federal: false },
    { key: "presidents", label: "Washington's Birthday", date: nthWeekday(year, 2, 1, 3), federal: true },
    { key: "good_friday", label: "Good Friday", date: shift(easter, -2), federal: false },
    { key: "easter", label: "Easter Sunday", date: easter, federal: false },
    { key: "tax_day", label: "Tax Day", date: iso(year, 4, 15), federal: false },
    { key: "admin_pro", label: "Administrative Professionals Day", date: shift(nthWeekday(year, 4, 0, -1), -4), federal: false },
    { key: "mothers", label: "Mother's Day", date: nthWeekday(year, 5, 0, 2), federal: false },
    { key: "memorial", label: "Memorial Day", date: nthWeekday(year, 5, 1, -1), federal: true },
    { key: "juneteenth", label: "Juneteenth", date: observed(iso(year, 6, 19)), federal: true },
    { key: "fathers", label: "Father's Day", date: nthWeekday(year, 6, 0, 3), federal: false },
    { key: "independence", label: "Independence Day", date: observed(iso(year, 7, 4)), federal: true },
    { key: "labor", label: "Labor Day", date: nthWeekday(year, 9, 1, 1), federal: true },
    { key: "columbus", label: "Columbus Day", date: nthWeekday(year, 10, 1, 2), federal: true },
    { key: "halloween", label: "Halloween", date: iso(year, 10, 31), federal: false },
    { key: "veterans", label: "Veterans Day", date: observed(iso(year, 11, 11)), federal: true },
    { key: "thanksgiving", label: "Thanksgiving Day", date: thanksgiving, federal: true },
    { key: "day_after_thanksgiving", label: "Day After Thanksgiving", date: shift(thanksgiving, 1), federal: false },
    { key: "christmas_eve", label: "Christmas Eve", date: iso(year, 12, 24), federal: false },
    { key: "christmas", label: "Christmas Day", date: observed(iso(year, 12, 25)), federal: true },
    { key: "new_years_eve", label: "New Year's Eve", date: iso(year, 12, 31), federal: false },
  ];

  return list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
