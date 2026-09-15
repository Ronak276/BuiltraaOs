/**
 * Pure rate maths for the Time Management module.
 * Every surface (activity dialog, rate table, time entries) uses these helpers
 * so cost / markup / billable never diverge between screens.
 */

export type ActivityRates = {
  cost_rate: number | null;
  markup_pct: number | null;
};

export const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/** Billable rate = cost rate plus markup percentage. */
export function billableRate(costRate: unknown, markupPct: unknown): number {
  const cost = num(costRate);
  const markup = num(markupPct);
  return round2(cost * (1 + markup / 100));
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Effective rates for one person on one activity — the person's override wins,
 * otherwise the activity default applies.
 */
export function effectiveRates(
  activity: ActivityRates,
  override?: ActivityRates | null,
): { costRate: number; markupPct: number; billableRate: number } {
  const costRate = num(override?.cost_rate ?? activity.cost_rate);
  const markupPct = num(override?.markup_pct ?? activity.markup_pct);
  return { costRate, markupPct, billableRate: billableRate(costRate, markupPct) };
}

/** Cost and billable value of a logged block of hours. */
export function entryTotals(hours: unknown, costRate: unknown, markupPct: unknown) {
  const h = Math.max(0, num(hours));
  const cost = round2(h * num(costRate));
  const billable = round2(h * billableRate(costRate, markupPct));
  return { hours: h, cost_amount: cost, billable_amount: billable };
}

export const usd = (n: unknown) =>
  num(n).toLocaleString("en-US", { style: "currency", currency: "USD" });

export const hoursLabel = (n: unknown) => `${round2(num(n))} h`;

/* ---------------- session helpers (Team Activity report) ---------------- */

/** A session with no heartbeat for this long is treated as finished. */
export const SESSION_IDLE_MS = 15 * 60 * 1000;

export type SessionRow = {
  user_id: string;
  display_name: string | null;
  started_at: string;
  last_seen_at: string;
  ended_at: string | null;
  page_views: number;
};

export type MemberActivity = {
  userId: string;
  name: string;
  sessions: number;
  totalMinutes: number;
  avgMinutes: number;
  pageViews: number;
  lastSeen: string | null;
  activeDays: number;
};

export function sessionMinutes(s: SessionRow): number {
  const start = new Date(s.started_at).getTime();
  const end = new Date(s.ended_at ?? s.last_seen_at).getTime();
  return Math.max(0, Math.round((end - start) / 60000));
}

export function isLive(s: SessionRow): boolean {
  if (s.ended_at) return false;
  return Date.now() - new Date(s.last_seen_at).getTime() < SESSION_IDLE_MS;
}

/** Rolls raw sessions up into one row per team member. */
export function summarizeSessions(rows: SessionRow[]): MemberActivity[] {
  const byUser = new Map<string, MemberActivity & { days: Set<string> }>();
  for (const s of rows) {
    const key = s.user_id;
    const existing =
      byUser.get(key) ??
      {
        userId: key,
        name: s.display_name || "Team member",
        sessions: 0,
        totalMinutes: 0,
        avgMinutes: 0,
        pageViews: 0,
        lastSeen: null as string | null,
        activeDays: 0,
        days: new Set<string>(),
      };
    existing.sessions += 1;
    existing.totalMinutes += sessionMinutes(s);
    existing.pageViews += s.page_views ?? 0;
    existing.days.add(s.started_at.slice(0, 10));
    if (s.display_name) existing.name = s.display_name;
    const seen = s.ended_at ?? s.last_seen_at;
    if (!existing.lastSeen || seen > existing.lastSeen) existing.lastSeen = seen;
    byUser.set(key, existing);
  }
  return [...byUser.values()]
    .map(({ days, ...m }) => ({
      ...m,
      activeDays: days.size,
      avgMinutes: m.sessions ? Math.round(m.totalMinutes / m.sessions) : 0,
    }))
    .sort((a, b) => b.totalMinutes - a.totalMinutes);
}

export function minutesLabel(mins: number): string {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function relativeTime(iso: string | null): string {
  if (!iso) return "Never";
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  return days === 1 ? "Yesterday" : `${days}d ago`;
}
