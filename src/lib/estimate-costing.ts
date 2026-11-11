/**
 * Cost tracking maths for estimates — the estimated-vs-actual columns that turn
 * an estimate into a live job budget.
 *
 * Definitions (kept deliberately close to how builders read a budget):
 *  - Estimated        qty × unit cost (the cost basis, before markup/tax/margin)
 *  - Actual cost      what has actually been spent. Bills are the source of
 *                     truth; when a line has no bills, the typed actual is used.
 *  - Actual remaining Estimated − Actual cost
 *  - Cost to complete what is still expected to be spent. Zero once the line is
 *                     marked complete; otherwise the typed figure, falling back
 *                     to whatever is left of the estimate.
 *  - Projected cost   Actual cost + Cost to complete
 *  - Projected rem.   Estimated − Projected cost (negative = heading over budget)
 */

export type CostingItem = {
  id: string;
  quantity: number | string | null;
  unit_cost: number | string | null;
  actual_cost?: number | string | null;
  cost_to_complete?: number | string | null;
  is_complete?: boolean | null;
};

export type LineCosting = {
  estimated: number;
  billsTotal: number;
  billsCount: number;
  paidTotal: number;
  unpaidTotal: number;
  committed: number;
  committedCount: number;
  actual: number;
  actualRemaining: number;
  variance: number;
  variancePct: number;
  costToComplete: number;
  projectedCost: number;
  projectedRemaining: number;
  projectedVariance: number;
  isComplete: boolean;
  /** True when actual cost is rolled up from bills rather than typed in. */
  actualFromBills: boolean;
  /** True when actual cost was assumed from the estimate because the line is complete. */
  actualFromCompletion: boolean;
};

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export type BillsIndex = Record<
  string,
  {
    total: number;
    paidTotal?: number;
    unpaidTotal?: number;
    committedTotal?: number;
    committedCount?: number;
    count: number;
    voidCount?: number;
  }
>;

export function deriveLineCosting(item: CostingItem, bills?: BillsIndex): LineCosting {
  const estimated = num(item.quantity) * num(item.unit_cost);
  const bill = bills?.[item.id];
  const billsTotal = bill?.total ?? 0;
  const billsCount = bill?.count ?? 0;
  const committed = bill?.committedTotal ?? 0;
  const committedCount = bill?.committedCount ?? 0;
  const actualFromBills = billsCount > 0;
  const typedActual = num(item.actual_cost);
  const isComplete = !!item.is_complete;

  // A completed line has been paid for: with no bills and no typed actual, the
  // estimated cost becomes the actual cost to date.
  const actualFromCompletion = !actualFromBills && typedActual === 0 && isComplete;
  const actual = actualFromBills ? billsTotal : actualFromCompletion ? estimated : typedActual;

  const typedCtc = item.cost_to_complete === null || item.cost_to_complete === undefined
    ? null
    : num(item.cost_to_complete);
  const unbilledCommitted = Math.max(0, committed - billsTotal);
  const costToComplete = isComplete ? 0 : (typedCtc ?? Math.max(estimated - actual, unbilledCommitted, 0));

  const projectedCost = actual + costToComplete;
  const variance = estimated - actual;
  const variancePct = estimated > 0 ? ((actual - estimated) / estimated) * 100 : 0;
  const projectedRemaining = estimated - projectedCost;
  const projectedVariance = projectedRemaining;

  const paidTotal = bill?.paidTotal ?? (isComplete ? estimated : typedActual);
  const unpaidTotal = bill?.unpaidTotal ?? Math.max(0, actual - paidTotal);

  return {
    estimated,
    billsTotal,
    billsCount,
    paidTotal,
    unpaidTotal,
    committed,
    committedCount,
    actual,
    actualRemaining: estimated - actual,
    variance,
    variancePct,
    costToComplete,
    projectedCost,
    projectedRemaining,
    projectedVariance,
    isComplete,
    actualFromBills,
    actualFromCompletion,
  };
}


export type CostingRollup = {
  estimated: number;
  actual: number;
  committed: number;
  variance: number;
  variancePct: number;
  costToComplete: number;
  projectedCost: number;
  actualRemaining: number;
  projectedRemaining: number;
  projectedVariance: number;
  billsCount: number;
  completeCount: number;
  itemCount: number;
  /** Any real cost activity recorded — used to decide whether to surface the tracking UI. */
  hasActivity: boolean;
};

export function rollupCosting(items: CostingItem[], bills?: BillsIndex): CostingRollup {
  const base: CostingRollup = {
    estimated: 0,
    actual: 0,
    committed: 0,
    variance: 0,
    variancePct: 0,
    costToComplete: 0,
    projectedCost: 0,
    actualRemaining: 0,
    projectedRemaining: 0,
    projectedVariance: 0,
    billsCount: 0,
    completeCount: 0,
    itemCount: items.length,
    hasActivity: false,
  };

  for (const item of items) {
    const c = deriveLineCosting(item, bills);
    base.estimated += c.estimated;
    base.actual += c.actual;
    base.committed += c.committed;
    base.costToComplete += c.costToComplete;
    base.projectedCost += c.projectedCost;
    base.billsCount += c.billsCount;
    if (c.isComplete) base.completeCount += 1;
    if (c.actual !== 0 || c.committed !== 0 || c.billsCount > 0 || c.isComplete || item.cost_to_complete != null) {
      base.hasActivity = true;
    }
  }

  base.actualRemaining = base.estimated - base.actual;
  base.variance = base.estimated - base.actual;
  base.variancePct = base.estimated > 0 ? ((base.actual - base.estimated) / base.estimated) * 100 : 0;
  base.projectedRemaining = base.estimated - base.projectedCost;
  base.projectedVariance = base.projectedRemaining;
  return base;
}

import { formatUSD } from "./formatters";

export function money(value: number, opts: { sign?: boolean } = {}) {
  return formatUSD(value, { decimals: 2, sign: opts.sign });
}

export function moneyShort(value: number) {
  return formatUSD(value, { compact: true, decimals: 0 });
}
