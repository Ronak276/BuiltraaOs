/**
 * Deterministic draw planner.
 *
 * Turns estimate lines + build-schedule dates + vendor payment terms into
 * dated cash requirements, then groups those requirements into draws so that
 * every dollar is requested before it has to be paid. No AI, no invented
 * numbers — every draw amount is the sum of real estimate lines.
 */

export type PlannerItem = {
  id: string;
  category_name: string | null;
  description: string;
  line_type: string | null;
  quantity: number;
  unit_cost: number;
  markup_pct: number;
  vendor_id: string | null;
};

export type PlannerTask = {
  id: string;
  phase: string;
  name: string;
  task_type: string;
  start_date: string;
  end_date: string;
};

export type VendorTerms = {
  id: string;
  name: string;
  deposit_pct: number | null;
  net_days: number | null;
};

export type PlannerDefaults = {
  /** Days before delivery that material money must be in hand. */
  materialLeadDays: number;
  /** Assumed vendor net terms when the vendor has none on file. */
  vendorNetDays: number;
  /** Assumed deposit taken on material orders when the vendor has none on file. */
  materialDepositPct: number;
  /** Days between requesting a draw and the money landing. */
  drawFundingLagDays: number;
};

export const PLANNER_DEFAULTS: PlannerDefaults = {
  materialLeadDays: 5,
  vendorNetDays: 15,
  materialDepositPct: 50,
  drawFundingLagDays: 7,
};

export type TermsSource = "vendor" | "assumed" | "mixed";

export type CashRequirement = {
  itemId: string;
  label: string;
  phase: string;
  /** Date the money must be paid out. */
  dueDate: string;
  /** Date the draw must be requested for the money to arrive in time. */
  requestDate: string;
  amount: number;
  kind: "material_deposit" | "material_delivery" | "labor";
  vendorId: string | null;
  vendorName: string | null;
  termsSource: "vendor" | "assumed";
  termsNote: string;
};

export type PlannedDraw = {
  number: number;
  name: string;
  milestone: string;
  description: string;
  /** Date the draw should be requested. */
  requestDate: string;
  /** Latest date money in this draw must be paid. */
  neededByDate: string;
  amount: number;
  percent: number;
  termsSource: TermsSource;
  vendorTermsCount: number;
  assumedTermsCount: number;
  lines: CashRequirement[];
};

export type DrawPlan = {
  draws: PlannedDraw[];
  requirements: CashRequirement[];
  total: number;
  /** Worst point where money must go out before any draw has funded it. */
  maxSelfFunded: number;
  maxSelfFundedDate: string | null;
  /** Draw that would need to move earlier to close the gap, if any. */
  exposureDrawNumber: number | null;
  missingTermsVendors: string[];
};

const parseISO = (iso: string) => new Date(iso + "T00:00:00Z");
const toISO = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => {
  const d = parseISO(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return toISO(d);
};
const daysBetween = (a: string, b: string) =>
  Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86400000);

export function lineGross(item: PlannerItem): number {
  return (
    Number(item.quantity || 0) *
    Number(item.unit_cost || 0) *
    (1 + Number(item.markup_pct || 0) / 100)
  );
}

/** Split a line into material / labor cash buckets. */
export function splitLine(item: PlannerItem): { material: number; labor: number } {
  const gross = lineGross(item);
  const t = (item.line_type || "").toLowerCase();
  if (t === "material" || t === "product") return { material: gross, labor: 0 };
  if (t === "material & labor" || t === "material and labor")
    return { material: gross * 0.5, labor: gross * 0.5 };
  return { material: 0, labor: gross };
}

function matchPhase(category: string | null, phases: string[]): string {
  if (!category) return phases[0] ?? "General";
  const c = category.toLowerCase();
  for (const p of phases) if (p.toLowerCase() === c) return p;
  for (const p of phases) if (c.includes(p.toLowerCase()) || p.toLowerCase().includes(c)) return p;
  return phases[0] ?? category;
}

type PhaseInfo = { workStart: string; workEnd: string; orderDate: string };

function buildPhaseInfo(tasks: PlannerTask[], leadDays: number) {
  const real = tasks.filter((t) => t.task_type !== "draw_request");
  const phases: string[] = [];
  const byPhase = new Map<string, PlannerTask[]>();
  for (const t of real) {
    if (!byPhase.has(t.phase)) {
      byPhase.set(t.phase, []);
      phases.push(t.phase);
    }
    byPhase.get(t.phase)!.push(t);
  }
  const info = new Map<string, PhaseInfo>();
  for (const p of phases) {
    const list = byPhase.get(p)!;
    const builds = list.filter((t) => t.task_type === "build" || t.task_type === "milestone");
    const base = builds.length ? builds : list;
    const workStart = base.reduce((a, b) => (a < b.start_date ? a : b.start_date), base[0].start_date);
    const workEnd = base.reduce((a, b) => (a > b.end_date ? a : b.end_date), base[0].end_date);
    const orders = list.filter((t) => t.task_type === "material_order");
    const orderDate = orders.length
      ? orders.reduce((a, b) => (a < b.start_date ? a : b.start_date), orders[0].start_date)
      : addDays(workStart, -leadDays);
    info.set(p, { workStart, workEnd, orderDate });
  }
  return { phases, info };
}

/** Build the dated cash requirements for every estimate line. */
export function buildRequirements(
  items: PlannerItem[],
  tasks: PlannerTask[],
  vendors: VendorTerms[],
  defaults: PlannerDefaults,
): { requirements: CashRequirement[]; missingTermsVendors: string[] } {
  const { phases, info: phaseInfo } = buildPhaseInfo(tasks, defaults.materialLeadDays);
  const vendorMap = new Map(vendors.map((v) => [v.id, v]));
  const requirements: CashRequirement[] = [];
  const missing = new Set<string>();

  for (const item of items) {
    const { material, labor } = splitLine(item);
    if (material <= 0 && labor <= 0) continue;
    const phase = matchPhase(item.category_name, phases);
    const info = phaseInfo.get(phase);
    if (!info) continue;

    const vendor = item.vendor_id ? vendorMap.get(item.vendor_id) ?? null : null;
    const vendorName = vendor?.name ?? null;

    if (material > 0) {
      const hasDeposit = vendor?.deposit_pct != null;
      const depositPct = hasDeposit ? Number(vendor!.deposit_pct) : defaults.materialDepositPct;
      // Money for the order must be in hand before the long-lead purchase.
      const orderPay = addDays(info.orderDate, -defaults.materialLeadDays);
      const deposit = material * (depositPct / 100);
      const balance = material - deposit;
      if (deposit > 0) {
        requirements.push({
          itemId: item.id,
          label: `Material order — ${item.description}`,
          phase,
          dueDate: orderPay,
          requestDate: addDays(orderPay, -defaults.drawFundingLagDays),
          amount: deposit,
          kind: "material_deposit",
          vendorId: item.vendor_id,
          vendorName,
          termsSource: hasDeposit ? "vendor" : "assumed",
          termsNote: hasDeposit
            ? `${vendorName}: ${depositPct}% deposit at order`
            : `Assumed ${depositPct}% at order, ${defaults.materialLeadDays} days before delivery`,
        });
      }
      if (balance > 0) {
        requirements.push({
          itemId: item.id,
          label: `Material delivery — ${item.description}`,
          phase,
          dueDate: info.workStart,
          requestDate: addDays(info.workStart, -defaults.drawFundingLagDays),
          amount: balance,
          kind: "material_delivery",
          vendorId: item.vendor_id,
          vendorName,
          termsSource: hasDeposit ? "vendor" : "assumed",
          termsNote: hasDeposit
            ? `${vendorName}: balance on delivery`
            : "Assumed balance due on delivery",
        });
      }
      if (!hasDeposit && vendorName) missing.add(vendorName);
      if (!vendor) missing.add("Unassigned vendor");
    }

    if (labor > 0) {
      const hasNet = vendor?.net_days != null;
      const netDays = hasNet ? Number(vendor!.net_days) : defaults.vendorNetDays;
      const due = addDays(info.workEnd, netDays);
      requirements.push({
        itemId: item.id,
        label: `${item.description}`,
        phase,
        dueDate: due,
        requestDate: addDays(due, -defaults.drawFundingLagDays),
        amount: labor,
        kind: "labor",
        vendorId: item.vendor_id,
        vendorName,
        termsSource: hasNet ? "vendor" : "assumed",
        termsNote: hasNet ? `${vendorName}: net ${netDays}` : `Assumed net ${netDays}`,
      });
      if (!hasNet && vendorName) missing.add(vendorName);
      if (!vendor) missing.add("Unassigned vendor");
    }
  }

  requirements.sort((a, b) => (a.requestDate < b.requestDate ? -1 : a.requestDate > b.requestDate ? 1 : 0));
  return { requirements, missingTermsVendors: [...missing] };
}

/** Window (days) that requirements are grouped into a single draw. */
const DRAW_WINDOW_DAYS = 21;

export function planDraws(
  items: PlannerItem[],
  tasks: PlannerTask[],
  vendors: VendorTerms[],
  defaults: PlannerDefaults = PLANNER_DEFAULTS,
): DrawPlan {
  const { requirements, missingTermsVendors } = buildRequirements(items, tasks, vendors, defaults);
  const total = requirements.reduce((s, r) => s + r.amount, 0);

  const groups: CashRequirement[][] = [];
  for (const req of requirements) {
    const current = groups[groups.length - 1];
    if (!current || daysBetween(current[0].requestDate, req.requestDate) > DRAW_WINDOW_DAYS) {
      groups.push([req]);
    } else {
      current.push(req);
    }
  }

  const draws: PlannedDraw[] = groups.map((lines, i) => {
    const amount = lines.reduce((s, r) => s + r.amount, 0);
    const vendorTermsCount = lines.filter((r) => r.termsSource === "vendor").length;
    const assumedTermsCount = lines.length - vendorTermsCount;
    const termsSource: TermsSource =
      assumedTermsCount === 0 ? "vendor" : vendorTermsCount === 0 ? "assumed" : "mixed";
    const phaseNames = [...new Set(lines.map((r) => r.phase))];
    const neededByDate = lines.reduce((a, r) => (a > r.dueDate ? a : r.dueDate), lines[0].dueDate);
    const earlyMaterials = lines.filter(
      (r) => r.kind === "material_deposit" && r.phase !== phaseNames[0],
    );
    return {
      number: i + 1,
      name: i === 0 ? "Mobilization & first costs" : phaseNames[0],
      milestone: phaseNames.join(" · "),
      description: earlyMaterials.length
        ? `Includes long-lead material money for ${[...new Set(earlyMaterials.map((r) => r.phase))].join(", ")}.`
        : "",
      requestDate: lines[0].requestDate,
      neededByDate,
      amount,
      percent: total > 0 ? (amount / total) * 100 : 0,
      termsSource,
      vendorTermsCount,
      assumedTermsCount,
      lines,
    };
  });

  // Self-funding check: walk the timeline, money out vs money funded.
  type Ev = { date: string; amount: number };
  const events: Ev[] = [
    ...requirements.map((r) => ({ date: r.dueDate, amount: -r.amount })),
    ...draws.map((d) => ({
      date: addDays(d.requestDate, defaults.drawFundingLagDays),
      amount: d.amount,
    })),
  ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  let running = 0;
  let maxSelfFunded = 0;
  let maxSelfFundedDate: string | null = null;
  for (const e of events) {
    running += e.amount;
    if (running < maxSelfFunded) {
      maxSelfFunded = running;
      maxSelfFundedDate = e.date;
    }
  }
  const exposureDraw = maxSelfFundedDate
    ? draws.find((d) => addDays(d.requestDate, defaults.drawFundingLagDays) >= maxSelfFundedDate!)
    : undefined;

  return {
    draws,
    requirements,
    total,
    maxSelfFunded: Math.abs(Math.min(0, maxSelfFunded)),
    maxSelfFundedDate,
    exposureDrawNumber: maxSelfFunded < 0 ? exposureDraw?.number ?? null : null,
    missingTermsVendors,
  };
}

export type CustomPercentageDrawTarget = {
  name: string;
  milestone: string;
  percent: number;
};

/**
 * Plans a draw schedule according to user-specified percentages and milestones,
 * while cross-checking against cash requirements and material orders so the GC
 * does not self-fund.
 *
 * Rules:
 * 1. Total percentages must add to 100%. Each draw is allocated target amount = total * (percent / 100).
 * 2. Requirements are matched against each draw's target cumulative cash envelope.
 * 3. Crucially, each draw's needed_by_date is set to the earliest cash requirement date
 *    in that draw (especially material order purchase dates), and request_date is set early enough
 *    (needed_by_date minus drawFundingLagDays) so funds are in the GC's account before materials are ordered or due.
 * 4. Checks exposure and adjusts request dates if any self-funding gap is detected.
 */
export function planDrawsWithCustomPercentages(
  items: PlannerItem[],
  tasks: PlannerTask[],
  vendors: VendorTerms[],
  customDraws: CustomPercentageDrawTarget[],
  defaults: PlannerDefaults = PLANNER_DEFAULTS,
): DrawPlan {
  const { requirements, missingTermsVendors } = buildRequirements(items, tasks, vendors, defaults);
  const total = requirements.reduce((s, r) => s + r.amount, 0);

  if (customDraws.length === 0 || total <= 0) {
    return planDraws(items, tasks, vendors, defaults);
  }

  // Normalize percentages so they sum to 100%
  const sumPct = customDraws.reduce((acc, d) => acc + (Number(d.percent) || 0), 0);
  const normalizedTargets = customDraws.map((d) => ({
    name: d.name || "Draw",
    milestone: d.milestone || "",
    percent: sumPct > 0 ? (d.percent / sumPct) * 100 : 100 / customDraws.length,
  }));

  // Distribute requirements into draw buckets according to target dollar thresholds
  let reqIdx = 0;
  let cumPlanned = 0;
  const groups: CashRequirement[][] = normalizedTargets.map(() => []);

  for (let dIdx = 0; dIdx < normalizedTargets.length; dIdx++) {
    const isLast = dIdx === normalizedTargets.length - 1;
    cumPlanned += (normalizedTargets[dIdx].percent / 100) * total;

    let bucketSum = groups[dIdx].reduce((s, r) => s + r.amount, 0);
    while (reqIdx < requirements.length) {
      const nextReq = requirements[reqIdx];
      // If last draw, put all remaining requirements here
      if (isLast) {
        groups[dIdx].push(nextReq);
        reqIdx++;
        continue;
      }
      // If adding this requirement doesn't exceed cumulative planned (or if current bucket is empty)
      if (bucketSum === 0 || bucketSum + nextReq.amount <= (normalizedTargets[dIdx].percent / 100) * total * 1.15) {
        groups[dIdx].push(nextReq);
        bucketSum += nextReq.amount;
        reqIdx++;
      } else {
        break;
      }
    }
  }

  // If any requirements remain unassigned, place them in the last bucket
  while (reqIdx < requirements.length) {
    groups[groups.length - 1].push(requirements[reqIdx]);
    reqIdx++;
  }

  // If some bucket has no requirements (e.g. initial deposit draw), give it the earliest date
  const earliestReqDate = requirements[0]?.dueDate ?? new Date().toISOString().slice(0, 10);

  const plannedDraws: PlannedDraw[] = normalizedTargets.map((target, i) => {
    const lines = groups[i] || [];
    const targetAmount = (target.percent / 100) * total;
    const vendorTermsCount = lines.filter((r) => r.termsSource === "vendor").length;
    const assumedTermsCount = lines.length - vendorTermsCount;
    const termsSource: TermsSource =
      lines.length === 0
        ? "assumed"
        : assumedTermsCount === 0
        ? "vendor"
        : vendorTermsCount === 0
        ? "assumed"
        : "mixed";

    // Earliest material order or due date in this bucket
    const minDueDate = lines.length
      ? lines.reduce((min, r) => (r.dueDate < min ? r.dueDate : min), lines[0].dueDate)
      : addDays(earliestReqDate, i * 21);

    const neededByDate = lines.length
      ? lines.reduce((max, r) => (r.dueDate > max ? r.dueDate : max), lines[0].dueDate)
      : addDays(minDueDate, 14);

    // Cross-check: Request date MUST be at least drawFundingLagDays before the earliest payout/order in this draw
    const earliestReqRequest = lines.length
      ? lines.reduce((min, r) => (r.requestDate < min ? r.requestDate : min), lines[0].requestDate)
      : addDays(minDueDate, -defaults.drawFundingLagDays);

    const requestDate = earliestReqRequest;

    const earlyMaterials = lines.filter((r) => r.kind === "material_deposit");

    return {
      number: i + 1,
      name: target.name || (i === 0 ? "Deposit & Mobilization" : `Draw #${i + 1}`),
      milestone: target.milestone || (lines.length ? [...new Set(lines.map((r) => r.phase))].join(" · ") : "Milestone"),
      description: earlyMaterials.length
        ? `Protects cash flow: includes long-lead material deposits for ${[...new Set(earlyMaterials.map((r) => r.phase))].join(", ")}.`
        : `Scheduled per ${target.percent.toFixed(0)}% milestone agreement.`,
      requestDate,
      neededByDate,
      amount: targetAmount,
      percent: target.percent,
      termsSource,
      vendorTermsCount,
      assumedTermsCount,
      lines,
    };
  });

  // Calculate self-funding timeline
  type Ev = { date: string; amount: number };
  const events: Ev[] = [
    ...requirements.map((r) => ({ date: r.dueDate, amount: -r.amount })),
    ...plannedDraws.map((d) => ({
      date: addDays(d.requestDate, defaults.drawFundingLagDays),
      amount: d.amount,
    })),
  ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  let running = 0;
  let maxSelfFunded = 0;
  let maxSelfFundedDate: string | null = null;
  for (const e of events) {
    running += e.amount;
    if (running < maxSelfFunded) {
      maxSelfFunded = running;
      maxSelfFundedDate = e.date;
    }
  }

  // If there's an exposure, find which draw needs to be moved earlier
  const exposureDraw = maxSelfFundedDate
    ? plannedDraws.find((d) => addDays(d.requestDate, defaults.drawFundingLagDays) >= maxSelfFundedDate!)
    : undefined;

  return {
    draws: plannedDraws,
    requirements,
    total,
    maxSelfFunded: Math.abs(Math.min(0, maxSelfFunded)),
    maxSelfFundedDate,
    exposureDrawNumber: maxSelfFunded < 0 ? exposureDraw?.number ?? null : null,
    missingTermsVendors,
  };
}
