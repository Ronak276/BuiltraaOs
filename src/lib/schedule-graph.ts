/**
 * Schedule dependency graph.
 *
 * Tasks are linked predecessor -> successor with an optional lag. When a task's
 * dates move, every downstream successor shifts so the chain stays intact.
 * Material orders are the one inversion: they are pulled *back* so the material
 * lands before the work that consumes it starts.
 */

export type GraphTask = {
  id: string;
  task_type: string;
  start_date: string;
  end_date: string;
  duration_days: number;
};

export type GraphLink = {
  predecessor_id: string;
  successor_id: string;
  lag_days: number;
};

export function parseISO(iso: string): Date {
  return new Date(iso + "T00:00:00Z");
}
export function toISO(d: Date): string {
  return d.toISOString().slice(0, 10);
}
export function addDays(iso: string, n: number): string {
  const d = parseISO(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return toISO(d);
}
export function daysBetween(a: string, b: string): number {
  return Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86400000);
}
export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Human-friendly short date, e.g. "Mar 4". */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return parseISO(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/**
 * Detects whether adding `predecessor -> successor` would create a cycle.
 */
export function wouldCycle(links: GraphLink[], predecessorId: string, successorId: string): boolean {
  if (predecessorId === successorId) return true;
  const next = new Map<string, string[]>();
  for (const l of links) {
    if (!next.has(l.predecessor_id)) next.set(l.predecessor_id, []);
    next.get(l.predecessor_id)!.push(l.successor_id);
  }
  // Can we already reach predecessor from successor? Then the new edge closes a loop.
  const seen = new Set<string>();
  const stack = [successorId];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === predecessorId) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const n of next.get(cur) ?? []) stack.push(n);
  }
  return false;
}

export type ShiftResult = { id: string; start_date: string; end_date: string }[];

/**
 * Recomputes every downstream task after `rootId` moved. Returns only the rows
 * whose dates actually changed, so the caller can write a minimal update set.
 */
export function cascadeFrom(rootId: string, tasks: GraphTask[], links: GraphLink[]): ShiftResult {
  const byId = new Map(tasks.map((t) => [t.id, { ...t }]));
  const outgoing = new Map<string, GraphLink[]>();
  for (const l of links) {
    if (!outgoing.has(l.predecessor_id)) outgoing.set(l.predecessor_id, []);
    outgoing.get(l.predecessor_id)!.push(l);
  }

  const changed = new Map<string, { id: string; start_date: string; end_date: string }>();
  const queue: string[] = [rootId];
  let guard = 0;

  while (queue.length) {
    if (guard++ > 5000) break; // cycle safety net
    const pid = queue.shift()!;
    const parent = byId.get(pid);
    if (!parent) continue;

    for (const link of outgoing.get(pid) ?? []) {
      const child = byId.get(link.successor_id);
      if (!child) continue;
      const dur = Math.max(1, child.duration_days || 1);
      let start: string;
      let end: string;

      if (child.task_type === "material_order") {
        // Order must land the day before the successor work begins.
        end = addDays(parent.start_date, -1 - link.lag_days);
        start = addDays(end, -(dur - 1));
      } else {
        start = addDays(parent.end_date, 1 + link.lag_days);
        end = addDays(start, dur - 1);
      }

      if (start !== child.start_date || end !== child.end_date) {
        child.start_date = start;
        child.end_date = end;
        changed.set(child.id, { id: child.id, start_date: start, end_date: end });
        queue.push(child.id);
      }
    }
  }

  return [...changed.values()];
}

/** Days behind (positive) or ahead (negative) of baseline finish. */
export function baselineVariance(task: {
  end_date: string;
  baseline_end?: string | null;
  actual_end?: string | null;
}): number | null {
  if (!task.baseline_end) return null;
  return daysBetween(task.baseline_end, task.actual_end || task.end_date);
}
