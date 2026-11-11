/**
 * Shared development-budget math used by both the deal card's financial report
 * and the estimate's developer metrics, so the two always agree.
 */

/** Assumptions used when no explicit input exists on the deal. Surfaced in the UI. */
export const ASSUMPTIONS = {
  propertyTaxPct: 0.012, // annual, of purchase price
  insuranceMonthly: 220,
  utilitiesMonthly: 180,
  loanToCost: 0.7,
  interestRate: 0.105,
  avgOutstanding: 0.6, // average draw balance over the build
  loanPointsPct: 0.02,
  salesCommissionPct: 0.05,
  closingCostPct: 0.015,
  defaultMonths: 9,
};

/** Contingency applied when an estimate carries no explicit contingency line. */
export const DEFAULT_CONTINGENCY_PCT = 5;

export type DealBudgetInput = {
  purchase: number;
  acqExtras: number;
  construction: number;
  months: number;
  arv: number;
  /** Does the loan also fund the land purchase? Defaults to false (construction debt only), matching underwriting-model.ts */
  landFinanced?: boolean;
};

export type DealBudget = {
  purchase: number;
  acqExtras: number;
  acquisitionCost: number;
  construction: number;
  holding: number;
  financing: number;
  sales: number;
  loan: number;
  months: number;
  totalCost: number;
  profit: number;
  roi: number;
  margin: number;
};

export function computeDealBudget({
  purchase,
  acqExtras,
  construction,
  months,
  arv,
  landFinanced = false,
}: DealBudgetInput): DealBudget {
  const acquisitionCost = purchase + acqExtras;

  const holding =
    ((purchase * ASSUMPTIONS.propertyTaxPct) / 12) * months +
    (ASSUMPTIONS.insuranceMonthly + ASSUMPTIONS.utilitiesMonthly) * months;

  // In alignment with underwriting-model.ts:
  // If land is financed, loan covers (acquisition + construction) * LTC.
  // Otherwise, loan covers construction base only (construction + acqFee) * LTC.
  const constructionBase = construction + (landFinanced ? 0 : acqExtras);
  const constructionLoan = Math.round(constructionBase * ASSUMPTIONS.loanToCost);
  const landLoan = landFinanced ? Math.round(acquisitionCost * 0.65) : 0;
  const loan = constructionLoan + landLoan;

  const avgBalance = landLoan + constructionLoan * ASSUMPTIONS.avgOutstanding;
  const financing = Math.round(
    avgBalance * ASSUMPTIONS.interestRate * (months / 12) +
    loan * ASSUMPTIONS.loanPointsPct
  );

  const sales = arv * (ASSUMPTIONS.salesCommissionPct + ASSUMPTIONS.closingCostPct);

  const totalCost = acquisitionCost + construction + holding + financing + sales;
  const profit = arv - totalCost;

  return {
    purchase,
    acqExtras,
    acquisitionCost,
    construction,
    holding,
    financing,
    sales,
    loan,
    months,
    totalCost,
    profit,
    roi: totalCost > 0 ? (profit / totalCost) * 100 : 0,
    margin: arv > 0 ? (profit / arv) * 100 : 0,
  };
}

export function monthsBetween(start: string | null, end: string | null): number | null {
  if (!start || !end) return null;
  const a = new Date(start).getTime();
  const b = new Date(end).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return null;
  return (b - a) / (1000 * 60 * 60 * 24 * 30.44);
}
