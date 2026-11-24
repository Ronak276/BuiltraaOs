/**
 * Full development-budget model used by the deal card's Underwriting calculator
 * and its exported PDF report. Every driver is overridable by the user; every
 * default here is an explicit, disclosed assumption.
 */

export const UW_DEFAULTS = {
  softPct: 0.12, // of hard cost, when no estimate soft costs exist
  contingencyPct: 5, // % of hard + soft
  acqFeePct: 1.5, // closing costs at acquisition, % of land price
  months: 9,
  propertyTaxPct: 1.2, // annual, % of land price
  insuranceMonthly: 220,
  utilitiesMonthly: 180,
  ltcPct: 70, // loan-to-cost
  ratePct: 10.5, // annual interest
  avgOutstandingPct: 60, // average drawn balance over the build
  pointsPct: 2, // origination points on the loan
  landLtvPct: 65, // % of the land price a lender will fund when the loan buys the land
  defaultRateSpreadPct: 5, // added to the note rate once the loan passes its term

  salesPct: 6.5, // commission + seller closing costs, % of ARV
};

export type UwOverrides = {
  /** Zoning-envelope buildable SF override. */
  buildable_sf?: number | null;
  /** SF actually being built (defaults to the linked estimate). */
  built_sf?: number | null;
  hard_per_sf?: number | null;
  hard_cost?: number | null;
  soft_cost?: number | null;
  contingency?: number | null;
  contingency_pct?: number | null;
  land_cost?: number | null;
  acq_fee?: number | null;
  months?: number | null;
  holding_cost?: number | null;
  property_tax_pct?: number | null;
  /** Annual property tax in dollars — wins over the percentage when set. */
  property_tax_annual?: number | null;
  insurance_monthly?: number | null;
  utilities_monthly?: number | null;
  /** Builder's risk premium for the build, when carried outside the estimate. */
  builders_risk?: number | null;
  financing_type?: string | null;
  loan_amount?: number | null;
  ltc_pct?: number | null;
  rate_pct?: number | null;
  points_pct?: number | null;
  avg_outstanding_pct?: number | null;
  /** Does the loan also fund the land purchase? "1" / "0" (stored as a string so it rides the same override map). */
  land_financed?: string | null;
  /** % of the land price funded by the loan when it is land-financed. */
  land_ltv_pct?: number | null;
  /** Lender's stated term in months. Interest past this runs at the default rate. */
  loan_term_months?: number | null;
  /** Rate charged once the loan passes its term. */
  default_rate_pct?: number | null;
  /** Extension fee charged per extension, as % of the loan balance. */
  extension_fee_pct?: number | null;
  /** How many extensions are expected / have been taken. */
  extension_count?: number | null;
  /** Flat extension fees in dollars — wins over the percentage when set. */
  extension_fees?: number | null;
  /** Other lender charges (inspection, draw, servicing, exit fees). */
  other_lender_fees?: number | null;
  financing_cost?: number | null;

  sales_pct?: number | null;
  sales_cost?: number | null;
};

/**
 * Real, document-backed carry costs. Populated by Foreman when the user uploads
 * a utility invoice, a property-tax / appraiser bill, or an insurance policy.
 */
export type HoldingActuals = {
  /** Annual property tax in dollars, off a tax bill or appraiser notice. */
  taxes_annual?: number | null;
  /** Average monthly utility spend, off uploaded invoices. */
  utilities_monthly?: number | null;
  /** Monthly property / hazard insurance premium. */
  insurance_monthly?: number | null;
  /** Total builder's risk premium for the policy term. */
  builders_risk?: number | null;
} | null;

/**
 * Real loan terms read off an uploaded mortgage / loan agreement, extension
 * agreement, default notice, or lender statement. Anything set here replaces
 * the modelled assumption and the calculator labels that line verified.
 */
export type FinancingActuals = {
  lender_name?: string | null;
  loan_amount?: number | null;
  ltc_pct?: number | null;
  rate_pct?: number | null;
  points_pct?: number | null;
  term_months?: number | null;
  default_rate_pct?: number | null;
  extension_fee_pct?: number | null;
  extension_count?: number | null;
  extension_fees?: number | null;
  other_lender_fees?: number | null;
  /** True when the loan proceeds also funded the land purchase. */
  funds_land?: boolean | null;
  land_ltv_pct?: number | null;
} | null;




export const FINANCING_TYPES = [
  { id: "construction_loan", label: "Construction loan", ltc: 70, rate: 10.5, points: 2 },
  { id: "hard_money", label: "Hard money / bridge", ltc: 80, rate: 12.5, points: 3 },
  { id: "bank_line", label: "Bank line of credit", ltc: 65, rate: 8.75, points: 1 },
  { id: "private", label: "Private capital", ltc: 75, rate: 11, points: 1.5 },
  { id: "cash", label: "All cash (no debt)", ltc: 0, rate: 0, points: 0 },
] as const;

export type UwInput = {
  /** Buildable SF from the zoning envelope. */
  envelopeSf: number;
  /** SF being built per the linked estimate (0 when no estimate exists). */
  estimateSf: number;
  /** Hard cost from the linked estimate (0 when no estimate exists). */
  estimateHardCost: number;
  /** Soft cost from the linked estimate (0 when no estimate soft costs exist). */
  estimateSoftCost?: number;
  constructionFromEstimate?: boolean;
  /** Fallback $/SF from the selected strategy preset. */
  presetHardPerSf: number;
  /** Fallback soft-cost ratio from the selected strategy preset. */
  presetSoftPct: number;
  landCost: number;
  arv: number;
  /** Months from the project schedule, when one exists. */
  scheduleMonths: number | null;
  overrides: UwOverrides;
  /**
   * Verified actuals from the recorded final closing statement (ALTA / HUD-1).
   * When present these replace the modeled assumptions, and the calculator
   * labels those lines as verified.
   */
  actuals?: {
    land?: number | null;
    acqFee?: number | null;
    taxes?: number | null;
    lenderFees?: number | null;
    source?: string | null;
    closingDate?: string | null;
  } | null;
  /** Document-backed carry costs extracted by Foreman from uploaded invoices. */
  holdingActuals?: HoldingActuals;
  /** Loan terms extracted by Foreman from the mortgage / loan paperwork. */
  financingActuals?: FinancingActuals;
  /** Builder's risk premium already carried inside the construction estimate. */
  estimateBuildersRisk?: number | null;
  /** Sensible fallback SF when no estimate or override is present (e.g. from envelope, existing structure, or 2,400) */
  defaultLivingSf?: number | null;
};


export type UwSource = "override" | "verified" | "assumed";

const isSet = (v: unknown) => v != null && v !== "" && Number.isFinite(Number(v));

const numOr = (v: unknown, fallback: number) => {
  const n = Number(v);
  return v == null || v === "" || !Number.isFinite(n) ? fallback : n;
};

export function computeUnderwriting(input: UwInput) {
  const ov = input.overrides ?? {};

  const envelopeSf = numOr(ov.buildable_sf, input.envelopeSf);
  const defaultLivingSf = input.defaultLivingSf != null ? input.defaultLivingSf : (envelopeSf > 0 ? envelopeSf : 0);
  const builtSf = numOr(ov.built_sf, input.estimateSf > 0 ? input.estimateSf : defaultLivingSf);
  const sfSource = ov.built_sf != null && ov.built_sf !== ("" as unknown as number)
    ? "manual"
    : input.estimateSf > 0
    ? "estimate"
    : defaultLivingSf > 0
    ? "modeled"
    : "none";

  const costingSf = builtSf || envelopeSf || defaultLivingSf;
  const hardPerSf = numOr(ov.hard_per_sf, input.presetHardPerSf);

  const hardFromEstimate = input.constructionFromEstimate || input.estimateHardCost > 0;
  const hard = input.constructionFromEstimate ? input.estimateHardCost : Math.round(
    numOr(
      ov.hard_cost,
      hardFromEstimate
        ? input.estimateHardCost
        : costingSf > 0
        ? costingSf * hardPerSf
        : (input.arv > 0 ? input.arv * 0.55 : 0),
    ),
  );

  const softFromEstimate = input.constructionFromEstimate || (input.estimateSoftCost ?? 0) > 0;
  const soft = input.constructionFromEstimate ? (input.estimateSoftCost ?? 0) : Math.round(
    numOr(
      ov.soft_cost,
      softFromEstimate ? (input.estimateSoftCost ?? 0) : hard * input.presetSoftPct,
    ),
  );
  const contingencyPct = numOr(ov.contingency_pct, input.constructionFromEstimate ? 0 : UW_DEFAULTS.contingencyPct);
  const contingency = Math.round(numOr(ov.contingency, ((hard + soft) * contingencyPct) / 100));

  const act = input.actuals ?? null;
  const verifiedLand = act && isSet(act.land) ? Number(act.land) : null;
  const verifiedAcqFee = act && isSet(act.acqFee) ? Number(act.acqFee) : null;
  const verifiedTaxes = act && isSet(act.taxes) ? Number(act.taxes) : null;
  const verifiedLenderFees = act && isSet(act.lenderFees) ? Number(act.lenderFees) : null;

  const land = Math.round(numOr(ov.land_cost, verifiedLand ?? input.landCost));
  const acqFee = Math.round(
    numOr(ov.acq_fee, verifiedAcqFee ?? (land * UW_DEFAULTS.acqFeePct) / 100),
  );

  const months = numOr(ov.months, input.scheduleMonths ?? UW_DEFAULTS.months);

  // ---- Carry drivers. Each one is an assumption until a document backs it. ----
  const hact = input.holdingActuals ?? null;
  const docTaxesAnnual = hact && isSet(hact.taxes_annual) ? Number(hact.taxes_annual) : null;
  const docUtilities = hact && isSet(hact.utilities_monthly) ? Number(hact.utilities_monthly) : null;
  const docInsurance = hact && isSet(hact.insurance_monthly) ? Number(hact.insurance_monthly) : null;
  const docBuildersRisk = hact && isSet(hact.builders_risk) ? Number(hact.builders_risk) : null;

  const propertyTaxPct = numOr(ov.property_tax_pct, UW_DEFAULTS.propertyTaxPct);
  const taxesAnnual = numOr(
    ov.property_tax_annual,
    docTaxesAnnual ?? (land * propertyTaxPct) / 100,
  );
  const insuranceMonthly = numOr(ov.insurance_monthly, docInsurance ?? UW_DEFAULTS.insuranceMonthly);
  const utilitiesMonthly = numOr(ov.utilities_monthly, docUtilities ?? UW_DEFAULTS.utilitiesMonthly);

  // Builder's risk usually sits inside the construction estimate. When it does we
  // show it for reference but never add it again here.
  const buildersRiskInEstimate = Math.round(Number(input.estimateBuildersRisk) || 0);
  const buildersRisk = Math.round(numOr(ov.builders_risk, docBuildersRisk ?? 0));

  const taxCarry = (taxesAnnual / 12) * months;
  const insuranceCarry = insuranceMonthly * months;
  const utilitiesCarry = utilitiesMonthly * months;
  // Taxes prorated at closing come off the settlement statement — a real, one-time cost.
  const closingTaxProration = verifiedTaxes ?? 0;
  const modeledHolding =
    taxCarry + insuranceCarry + utilitiesCarry + buildersRisk + closingTaxProration;
  const holding = Math.round(numOr(ov.holding_cost, modeledHolding));


  // ---- Debt. Land money is drawn on day one; construction money ramps. ----
  const fact = input.financingActuals ?? null;
  const financingType = (ov.financing_type as string | null) ?? "construction_loan";
  const preset = FINANCING_TYPES.find((f) => f.id === financingType) ?? FINANCING_TYPES[0];
  const docNum = (v: unknown) => (fact && isSet(v) ? Number(v) : null);

  const docLtc = docNum(fact?.ltc_pct);
  const docRate = docNum(fact?.rate_pct);
  const docPoints = docNum(fact?.points_pct);
  const docTerm = docNum(fact?.term_months);
  const docDefaultRate = docNum(fact?.default_rate_pct);
  const docExtPct = docNum(fact?.extension_fee_pct);
  const docExtCount = docNum(fact?.extension_count);
  const docExtFees = docNum(fact?.extension_fees);
  const docOtherFees = docNum(fact?.other_lender_fees);
  const docLandLtv = docNum(fact?.land_ltv_pct);

  const ltcPct = numOr(ov.ltc_pct, docLtc ?? preset.ltc);
  const ratePct = numOr(ov.rate_pct, docRate ?? preset.rate);
  const pointsPct = numOr(ov.points_pct, docPoints ?? preset.points);
  const avgOutstandingPct = numOr(ov.avg_outstanding_pct, UW_DEFAULTS.avgOutstandingPct);

  // Was the land bought with loan proceeds? If so its balance carries interest
  // for the whole hold, not just the build window.
  const landFinanced =
    ov.land_financed != null && ov.land_financed !== ""
      ? ov.land_financed === "1" || ov.land_financed === "true"
      : fact?.funds_land === true;
  const landLtvPct = landFinanced ? numOr(ov.land_ltv_pct, docLandLtv ?? UW_DEFAULTS.landLtvPct) : 0;

  const constructionBase = hard + soft + contingency + (landFinanced ? 0 : acqFee);
  let constructionLoan = Math.round((constructionBase * ltcPct) / 100);
  let landLoan = Math.round(((land + acqFee) * landLtvPct) / 100);
  let loan = constructionLoan + landLoan;

  const directLoanAmt = numOr(ov.loan_amount, docNum(fact?.loan_amount) ?? 0);
  if (directLoanAmt != null && directLoanAmt > 0) {
    loan = Math.round(directLoanAmt);
    if (landFinanced && (land + acqFee) > 0) {
      landLoan = Math.min(loan, Math.round(((land + acqFee) * landLtvPct) / 100));
      constructionLoan = Math.max(0, loan - landLoan);
    } else {
      constructionLoan = loan;
      landLoan = 0;
    }
  }

  // Term / overage. Anything past the lender's stated term accrues at the default rate.
  const termMonths = numOr(ov.loan_term_months, docTerm ?? months);
  const overageMonths = Math.max(0, months - termMonths);
  const withinMonths = Math.max(0, months - overageMonths);
  const defaultRatePct = numOr(
    ov.default_rate_pct,
    docDefaultRate ?? (ratePct > 0 ? ratePct + UW_DEFAULTS.defaultRateSpreadPct : 0),
  );

  const avgBalance = landLoan + (constructionLoan * avgOutstandingPct) / 100;
  const landInterest = (landLoan * (ratePct / 100) * withinMonths) / 12;
  const constructionInterest =
    (constructionLoan * (ratePct / 100) * (avgOutstandingPct / 100) * withinMonths) / 12;
  const baseInterest = landInterest + constructionInterest;
  const defaultInterest = (avgBalance * (defaultRatePct / 100) * overageMonths) / 12;
  const originationFees = (loan * pointsPct) / 100;

  const extensionFeePct = numOr(ov.extension_fee_pct, docExtPct ?? 0);
  const extensionCount = numOr(ov.extension_count, docExtCount ?? (overageMonths > 0 ? 1 : 0));
  const extensionFees = Math.round(
    numOr(ov.extension_fees, docExtFees ?? (loan * extensionFeePct * extensionCount) / 100),
  );
  const otherLenderFees = Math.round(numOr(ov.other_lender_fees, docOtherFees ?? 0));

  const modeledFinancing =
    baseInterest + defaultInterest + originationFees + extensionFees + otherLenderFees;
  const financing = Math.round(
    numOr(
      ov.financing_cost,
      verifiedLenderFees != null ? verifiedLenderFees + modeledFinancing : modeledFinancing,
    ),
  );


  const salesPct = numOr(ov.sales_pct, UW_DEFAULTS.salesPct);
  const sales = Math.round(numOr(ov.sales_cost, (input.arv * salesPct) / 100));

  const totalCost = land + acqFee + hard + soft + contingency + holding + financing + sales;
  const profit = input.arv - totalCost;

  const src = (override: unknown, verified: number | null): UwSource =>
    isSet(override) ? "override" : verified != null ? "verified" : "assumed";

  const sources = {
    land: src(ov.land_cost, verifiedLand),
    acqFee: src(ov.acq_fee, verifiedAcqFee),
    holding: src(ov.holding_cost, verifiedTaxes ?? docTaxesAnnual ?? docUtilities ?? docInsurance),
    financing: src(ov.financing_cost, verifiedLenderFees ?? (fact ? loan : null)),
    loanTerms: src(ov.rate_pct, docRate ?? docTerm ?? docPoints),

    taxes: src(ov.property_tax_annual, docTaxesAnnual),
    utilities: src(ov.utilities_monthly, docUtilities),
    insurance: src(ov.insurance_monthly, docInsurance),
    buildersRisk: src(ov.builders_risk, docBuildersRisk),

    // Construction and disposition carry no document trail yet — they stay
    // modeled until real contracts and closing numbers land against them.
    hard: src(input.constructionFromEstimate ? null : ov.hard_cost, null),
    soft: src(input.constructionFromEstimate ? null : ov.soft_cost, null),
    contingency: src(ov.contingency, null),
    sales: src(ov.sales_cost, null),
  } as const;



  const verifiedCount = Object.values(sources).filter((s) => s === "verified").length;

  return {
    sources,
    verifiedCount,
    settlementVerified: act != null,
    settlementSource: act?.source ?? null,
    settlementClosingDate: act?.closingDate ?? null,
    envelopeSf,
    builtSf,
    sfSource,
    costingSf,
    hardPerSf,
    hardFromEstimate,
    hard,
    soft,
    contingency,
    contingencyPct,
    land,
    acqFee,
    months,
    propertyTaxPct,
    taxesAnnual,
    insuranceMonthly,
    utilitiesMonthly,
    buildersRisk,
    buildersRiskInEstimate,
    holdingBreakdown: {
      taxes: Math.round(taxCarry),
      insurance: Math.round(insuranceCarry),
      utilities: Math.round(utilitiesCarry),
      buildersRisk,
      closingTaxProration: Math.round(closingTaxProration),
      modeled: Math.round(modeledHolding),
    },
    holding,

    financingType,
    financingLabel: preset.label,
    ltcPct,
    ratePct,
    pointsPct,
    avgOutstandingPct,
    landFinanced,
    landLtvPct,
    landLoan,
    constructionLoan,
    termMonths,
    overageMonths,
    defaultRatePct,
    extensionFeePct,
    extensionCount,
    extensionFees,
    otherLenderFees,
    financingBreakdown: {
      landInterest: Math.round(landInterest),
      constructionInterest: Math.round(constructionInterest),
      baseInterest: Math.round(baseInterest),
      defaultInterest: Math.round(defaultInterest),
      originationFees: Math.round(originationFees),
      extensionFees,
      otherLenderFees,
      verifiedLenderFees: verifiedLenderFees ?? 0,
      modeled: Math.round(modeledFinancing),
    },
    loan,
    financing,

    salesPct,
    sales,
    constructionTotal: hard + soft + contingency,
    acquisitionTotal: land + acqFee,
    totalCost,
    arv: input.arv,
    profit,
    roi: totalCost > 0 ? (profit / totalCost) * 100 : 0,
    margin: input.arv > 0 ? (profit / input.arv) * 100 : 0,
    allInPerSf: builtSf > 0 ? totalCost / builtSf : 0,
    hardPerSfActual: builtSf > 0 ? hard / builtSf : 0,
  };
}

export type Underwriting = ReturnType<typeof computeUnderwriting>;
