/**
 * Cost Category Spine & Taxonomy Framework
 *
 * Defines the canonical 6-category spine (ACQ, PRE, CON, FIN, HOLD, DIS) plus Revenue (REV),
 * configurable subcategories, typical source document mappings, and non-cost exclusions.
 */

export type SpineCategory = "ACQ" | "PRE" | "CON" | "FIN" | "HOLD" | "DIS" | "REV";

export interface SubcategoryDef {
  id: string;
  name: string;
  category: SpineCategory;
  defaultCostCode: string;
  typicalDocuments: string[];
  isOffset?: boolean;
  isExcluded?: boolean;
  description?: string;
}

export interface SpineCategoryDef {
  code: SpineCategory;
  name: string;
  shortName: string;
  description: string;
  colorClass: string;
  badgeClass: string;
  borderClass: string;
  bgLightClass: string;
  subcategories: SubcategoryDef[];
}

export const SPINE_CATEGORIES: Record<SpineCategory, SpineCategoryDef> = {
  ACQ: {
    code: "ACQ",
    name: "Acquisition",
    shortName: "Acquisition",
    description: "Land purchase price, escrow, title, closing fees, due diligence, and acquisition broker commissions.",
    colorClass: "text-amber-500",
    badgeClass: "bg-amber-500/15 text-amber-400 border-amber-500/30",
    borderClass: "border-amber-500/40",
    bgLightClass: "bg-amber-500/5",
    subcategories: [
      {
        id: "acq_land_purchase",
        name: "Land / purchase price",
        category: "ACQ",
        defaultCostCode: "ACQ-100",
        typicalDocuments: ["ALTA settlement statement", "Purchase agreement"],
        description: "Contract purchase price of the property or parcel.",
      },
      {
        id: "acq_earnest_money",
        name: "Earnest money (offset)",
        category: "ACQ",
        defaultCostCode: "ACQ-110",
        typicalDocuments: ["ALTA", "Escrow receipt"],
        isOffset: true,
        description: "Earnest money deposit credited against purchase price at closing.",
      },
      {
        id: "acq_title_escrow",
        name: "Title and escrow",
        category: "ACQ",
        defaultCostCode: "ACQ-120",
        typicalDocuments: ["ALTA", "Title invoice"],
        description: "Owner title insurance, settlement/closing fees, and escrow agent charges.",
      },
      {
        id: "acq_recording_tax",
        name: "Recording and transfer tax",
        category: "ACQ",
        defaultCostCode: "ACQ-130",
        typicalDocuments: ["ALTA"],
        description: "County deed recording fees, doc stamps, and municipal transfer taxes.",
      },
      {
        id: "acq_buyer_commission",
        name: "Buy-side commission",
        category: "ACQ",
        defaultCostCode: "ACQ-140",
        typicalDocuments: ["ALTA", "Commission statement"],
        description: "Acquisition agent or buyer broker representation commission.",
      },
      {
        id: "acq_due_diligence",
        name: "Due diligence (survey, geotech, environmental, inspection)",
        category: "ACQ",
        defaultCostCode: "ACQ-150",
        typicalDocuments: ["Vendor invoices"],
        description: "Pre-acquisition feasibility studies, boundary survey, Phase I ESA, and property inspection.",
      },
      {
        id: "acq_legal_fees",
        name: "Closing legal / acquisition fee",
        category: "ACQ",
        defaultCostCode: "ACQ-160",
        typicalDocuments: ["Legal invoice", "ALTA"],
        description: "Legal representation for PSA review, title curing, and closing.",
      },
    ],
  },
  PRE: {
    code: "PRE",
    name: "Pre-Development",
    shortName: "Pre-Dev",
    description: "Architecture, engineering, municipal permit fees, impact fees, and entitlement consultants.",
    colorClass: "text-blue-400",
    badgeClass: "bg-blue-500/15 text-blue-400 border-blue-500/30",
    borderClass: "border-blue-500/40",
    bgLightClass: "bg-blue-500/5",
    subcategories: [
      {
        id: "pre_arch_eng",
        name: "Architecture and engineering",
        category: "PRE",
        defaultCostCode: "PRE-200",
        typicalDocuments: ["Contracts", "Vendor invoices"],
        description: "Architectural drawings, structural engineering, civil/grading plans, and MEP calculations.",
      },
      {
        id: "pre_interior_design",
        name: "Interior design",
        category: "PRE",
        defaultCostCode: "PRE-210",
        typicalDocuments: ["Contract", "Vendor invoice"],
        description: "Finish selections, interior layouts, fixture schedules, and 3D renderings.",
      },
      {
        id: "pre_permits_plan_review",
        name: "Permits and plan review",
        category: "PRE",
        defaultCostCode: "PRE-220",
        typicalDocuments: ["Permit receipts", "City portal"],
        description: "Building permit fees, plan check fees, zoning review, and permit runner fees.",
      },
      {
        id: "pre_impact_utility_fees",
        name: "Impact and utility fees",
        category: "PRE",
        defaultCostCode: "PRE-230",
        typicalDocuments: ["Agency invoices"],
        description: "School impact fees, parks/traffic mitigation, water/sewer capacity fees, and meter drops.",
      },
      {
        id: "pre_entitlement_consultants",
        name: "Entitlement / land use consultants",
        category: "PRE",
        defaultCostCode: "PRE-240",
        typicalDocuments: ["Vendor invoices"],
        description: "Land-use attorney, zoning expediter, environmental planning, and public hearing representation.",
      },
      {
        id: "pre_testing_inspection",
        name: "Testing and special inspection",
        category: "PRE",
        defaultCostCode: "PRE-250",
        typicalDocuments: ["Vendor invoices"],
        description: "Soils compaction testing, concrete break tests, welding/epoxy inspection, and energy calcs.",
      },
    ],
  },
  CON: {
    code: "CON",
    name: "Construction",
    shortName: "Construction",
    description: "CSI MasterFormat Div 01–33 hard costs, general conditions, GC supervision, and trade labor/materials.",
    colorClass: "text-emerald-400",
    badgeClass: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
    borderClass: "border-emerald-500/40",
    bgLightClass: "bg-emerald-500/5",
    subcategories: [
      {
        id: "con_hard_costs_structure",
        name: "Standard Hard Costs & Finishes",
        category: "CON",
        defaultCostCode: "CON-300",
        typicalDocuments: ["Subcontracts", "POs", "Vendor invoices"],
        description: "Site prep, foundation, framing, roofing, exterior, MEP rough, drywall, finishes, specialties.",
      },
      {
        id: "con_general_conditions",
        name: "General conditions",
        category: "CON",
        defaultCostCode: "CON-310",
        typicalDocuments: ["Vendor invoices", "Payroll allocation"],
        description: "Dumpsters, site toilet, temp fencing, site superintendent, small tools, and scaffolding.",
      },
      {
        id: "con_gc_fee",
        name: "GC fee",
        category: "CON",
        defaultCostCode: "CON-320",
        typicalDocuments: ["Contract"],
        description: "General contractor overhead and profit / builder fee.",
      },
      {
        id: "con_contingency",
        name: "Contingency",
        category: "CON",
        defaultCostCode: "CON-330",
        typicalDocuments: ["Budget line"],
        description: "Construction unforeseen change order buffer and cost reserve.",
      },
    ],
  },
  FIN: {
    code: "FIN",
    name: "Financing",
    shortName: "Financing",
    description: "Loan origination points, lender legal, appraisal, interest reserves, and draw administration fees.",
    colorClass: "text-purple-400",
    badgeClass: "bg-purple-500/15 text-purple-400 border-purple-500/30",
    borderClass: "border-purple-500/40",
    bgLightClass: "bg-purple-500/5",
    subcategories: [
      {
        id: "fin_origination_points",
        name: "Origination and points",
        category: "FIN",
        defaultCostCode: "FIN-400",
        typicalDocuments: ["ALTA", "Lender statement"],
        description: "Lender loan origination points and underwriting/processing charges.",
      },
      {
        id: "fin_broker_fee",
        name: "Broker fee",
        category: "FIN",
        defaultCostCode: "FIN-410",
        typicalDocuments: ["ALTA", "Broker invoice"],
        description: "Mortgage broker placement fee or debt capital advisor fee.",
      },
      {
        id: "fin_interest_construction",
        name: "Interest — construction",
        category: "FIN",
        defaultCostCode: "FIN-420",
        typicalDocuments: ["Lender monthly statement"],
        description: "Accrued interest on construction loan draws and construction debt service.",
      },
      {
        id: "fin_interest_acquisition",
        name: "Interest — land / acquisition",
        category: "FIN",
        defaultCostCode: "FIN-430",
        typicalDocuments: ["Lender monthly statement"],
        description: "Interest on land loan or acquisition bridge financing.",
      },
      {
        id: "fin_lender_legal_appraisal",
        name: "Lender legal, appraisal, inspection fees",
        category: "FIN",
        defaultCostCode: "FIN-440",
        typicalDocuments: ["Lender statement", "Invoices"],
        description: "Lender legal counsel, commercial/residential appraisal, and monthly draw inspection fees.",
      },
      {
        id: "fin_extension_fees",
        name: "Extension fees",
        category: "FIN",
        defaultCostCode: "FIN-450",
        typicalDocuments: ["Lender statement"],
        description: "Loan term extension fees or maturity renewal charges.",
      },
      {
        id: "fin_working_capital_interest",
        name: "Working capital interest",
        category: "FIN",
        defaultCostCode: "FIN-460",
        typicalDocuments: ["Loan agreement", "Internal ledger"],
        description: "Interest on secondary mezzanine debt, investor preferred return, or credit lines.",
      },
      {
        id: "fin_exit_payoff_fees",
        name: "Exit / payoff fees",
        category: "FIN",
        defaultCostCode: "FIN-470",
        typicalDocuments: ["Payoff statement"],
        description: "Lender payoff processing fee, reconveyance recording, and exit fees.",
      },
    ],
  },
  HOLD: {
    code: "HOLD",
    name: "Holding",
    shortName: "Holding",
    description: "Property taxes, builder's risk insurance, temp utilities, site security, and HOA assessments.",
    colorClass: "text-rose-400",
    badgeClass: "bg-rose-500/15 text-rose-400 border-rose-500/30",
    borderClass: "border-rose-500/40",
    bgLightClass: "bg-rose-500/5",
    subcategories: [
      {
        id: "hold_property_tax",
        name: "Property tax",
        category: "HOLD",
        defaultCostCode: "HOLD-500",
        typicalDocuments: ["Tax bill", "ALTA proration"],
        description: "County ad valorem property taxes and municipal assessments during holding period.",
      },
      {
        id: "hold_insurance",
        name: "Insurance",
        category: "HOLD",
        defaultCostCode: "HOLD-510",
        typicalDocuments: ["Binder", "Invoice"],
        description: "Builder's risk insurance, commercial general liability, and wind/flood coverage.",
      },
      {
        id: "hold_utilities",
        name: "Utilities",
        category: "HOLD",
        defaultCostCode: "HOLD-520",
        typicalDocuments: ["Utility bills"],
        description: "Temporary electric, construction water, gas service, and trash/sanitation.",
      },
      {
        id: "hold_hoa_dues",
        name: "HOA / dues",
        category: "HOLD",
        defaultCostCode: "HOLD-530",
        typicalDocuments: ["HOA statement"],
        description: "Subdivision HOA monthly dues, master association fees, and road maintenance assessments.",
      },
      {
        id: "hold_security_maintenance",
        name: "Security and maintenance",
        category: "HOLD",
        defaultCostCode: "HOLD-540",
        typicalDocuments: ["Vendor invoices"],
        description: "Site security cameras/monitoring, weed abatement, erosion control maintenance, snow removal.",
      },
      {
        id: "hold_storage_warehousing",
        name: "Storage / warehousing",
        category: "HOLD",
        defaultCostCode: "HOLD-550",
        typicalDocuments: ["Vendor invoices"],
        description: "Off-site material staging, storage container rental, and logistics holding.",
      },
    ],
  },
  DIS: {
    code: "DIS",
    name: "Disposition",
    shortName: "Disposition",
    description: "Broker listing commission, staging, seller closing costs, excise tax, and builder home warranty.",
    colorClass: "text-cyan-400",
    badgeClass: "bg-cyan-500/15 text-cyan-400 border-cyan-500/30",
    borderClass: "border-cyan-500/40",
    bgLightClass: "bg-cyan-500/5",
    subcategories: [
      {
        id: "dis_listing_commission",
        name: "Listing commission",
        category: "DIS",
        defaultCostCode: "DIS-600",
        typicalDocuments: ["Closing statement"],
        description: "Listing real estate broker marketing and sales commission.",
      },
      {
        id: "dis_buyer_agent_commission",
        name: "Buyer agent commission",
        category: "DIS",
        defaultCostCode: "DIS-610",
        typicalDocuments: ["Closing statement"],
        description: "Selling broker / buyer representation commission.",
      },
      {
        id: "dis_staging_marketing",
        name: "Staging and marketing",
        category: "DIS",
        defaultCostCode: "DIS-620",
        typicalDocuments: ["Vendor invoices"],
        description: "Professional interior staging, architectural photography, Matterport tour, and digital ads.",
      },
      {
        id: "dis_seller_closing_costs",
        name: "Seller-paid closing costs and concessions",
        category: "DIS",
        defaultCostCode: "DIS-630",
        typicalDocuments: ["Closing statement"],
        description: "Seller title policy, escrow fee, buyer rate buydown, or agreed seller closing concessions.",
      },
      {
        id: "dis_excise_transfer_tax",
        name: "Excise / transfer tax",
        category: "DIS",
        defaultCostCode: "DIS-640",
        typicalDocuments: ["Closing statement"],
        description: "State real estate excise tax (REET) or municipal documentary stamp transfer taxes on final sale.",
      },
      {
        id: "dis_warranty",
        name: "Warranty",
        category: "DIS",
        defaultCostCode: "DIS-650",
        typicalDocuments: ["Invoice", "Contract"],
        description: "1-2-10 year structural warranty policy or 1-year builder punch warranty reserve.",
      },
    ],
  },
  REV: {
    code: "REV",
    name: "Revenue",
    shortName: "Revenue",
    description: "Final sale / contract price, buyer upgrade payments, rebates, and retained earnest deposits.",
    colorClass: "text-emerald-300",
    badgeClass: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
    borderClass: "border-emerald-500/50",
    bgLightClass: "bg-emerald-500/10",
    subcategories: [
      {
        id: "rev_sale_price",
        name: "Sale / contract price",
        category: "REV",
        defaultCostCode: "REV-700",
        typicalDocuments: ["Closing statement", "Purchase agreement"],
        description: "Final gross sale price or owner contract value.",
      },
      {
        id: "rev_other_income",
        name: "Other income (rebates, reimbursements, retained deposits)",
        category: "REV",
        defaultCostCode: "REV-710",
        typicalDocuments: ["Various"],
        description: "Utility rebates, supplier volume refunds, forfeited earnest deposits, or scrap income.",
      },
    ],
  },
};

/**
 * Explicit non-cost exclusions (Balance sheet items and financing principal movements).
 */
export const EXCLUDED_CATEGORIES: SubcategoryDef[] = [
  {
    id: "ex_escrow_impounds",
    name: "Escrow impounds and reserves",
    category: "FIN",
    defaultCostCode: "EX-900",
    typicalDocuments: ["ALTA"],
    isExcluded: true,
    description: "ALTA lender tax/insurance impound buffer — balance sheet asset, not project cost.",
  },
  {
    id: "ex_loan_payoffs",
    name: "Loan payoffs and principal movement",
    category: "FIN",
    defaultCostCode: "EX-910",
    typicalDocuments: ["ALTA", "Payoff statement"],
    isExcluded: true,
    description: "Existing mortgage payoff or principal balance transfers — financing movement, not project cost.",
  },
];

/**
 * Master CSI Cost Codes list for hard construction mapping (CON).
 */
export const CSI_COST_CODES: Array<{ code: string; category: string; division: string }> = [
  { code: "01-1000", category: "General Requirements & Supervision", division: "01" },
  { code: "02-4000", category: "Existing Conditions & Demolition", division: "02" },
  { code: "03-3000", category: "Concrete & Foundation", division: "03" },
  { code: "04-2000", category: "Masonry & Structural Block", division: "04" },
  { code: "05-1000", category: "Metals & Structural Steel", division: "05" },
  { code: "06-1000", category: "Wood, Plastics & Framing", division: "06" },
  { code: "07-2000", category: "Thermal, Insulation & Roofing", division: "07" },
  { code: "08-1000", category: "Doors, Windows & Glazing", division: "08" },
  { code: "09-2000", category: "Finishes (Drywall, Paint, Tile, Flooring)", division: "09" },
  { code: "10-0000", category: "Specialties & Cabinetry", division: "10" },
  { code: "22-1000", category: "Plumbing & Piping", division: "22" },
  { code: "23-0000", category: "HVAC & Mechanical", division: "23" },
  { code: "26-0000", category: "Electrical & Lighting", division: "26" },
  { code: "31-2000", category: "Earthwork, Grading & Site Prep", division: "31" },
  { code: "32-1000", category: "Exterior Improvements, Hardscape & Paving", division: "32" },
  { code: "33-0000", category: "Utilities, Water & Sewer Connections", division: "33" },
];

/**
 * Returns the SpineCategoryDef for a given category code.
 */
export function getSpineCategory(code: string | null | undefined): SpineCategoryDef {
  const normalized = (code || "CON").toUpperCase() as SpineCategory;
  return SPINE_CATEGORIES[normalized] || SPINE_CATEGORIES.CON;
}

/**
 * Finds all subcategories across all spine categories, merged with any user-configured custom cost codes.
 */
export function getAllSubcategories(): SubcategoryDef[] {
  const custom = getCustomCostCodes();
  const canonical: SubcategoryDef[] = [];
  for (const cat of Object.values(SPINE_CATEGORIES)) {
    canonical.push(...cat.subcategories);
  }
  return [...canonical, ...custom];
}

const STORAGE_KEY_CUSTOM_COST_CODES = "buildos_custom_cost_codes_v1";

/**
 * Retrieves company custom cost codes from local persistent store.
 */
export function getCustomCostCodes(): SubcategoryDef[] {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const stored = localStorage.getItem(STORAGE_KEY_CUSTOM_COST_CODES);
      if (stored) return JSON.parse(stored);
    }
  } catch (e) {
    console.warn("[cost-categories] Custom cost codes read error:", e);
  }
  return [];
}

/**
 * Saves or updates a custom cost code definition.
 */
export function saveCustomCostCode(item: SubcategoryDef): SubcategoryDef[] {
  const current = getCustomCostCodes().filter((c) => c.id !== item.id);
  const updated = [...current, item];
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      localStorage.setItem(STORAGE_KEY_CUSTOM_COST_CODES, JSON.stringify(updated));
    }
  } catch (e) {
    console.warn("[cost-categories] Custom cost codes write error:", e);
  }
  return updated;
}

/**
 * Deletes a custom cost code by ID.
 */
export function deleteCustomCostCode(id: string): SubcategoryDef[] {
  const updated = getCustomCostCodes().filter((c) => c.id !== id);
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      localStorage.setItem(STORAGE_KEY_CUSTOM_COST_CODES, JSON.stringify(updated));
    }
  } catch (e) {
    console.warn("[cost-categories] Custom cost codes write error:", e);
  }
  return updated;
}

export function cleanSubcategoryLabel(name?: string | null): string {
  if (!name) return "Standard Hard Costs & Finishes";
  if (name.includes("16-category hard cost structure")) return "Standard Hard Costs & Finishes";
  return name;
}

/**
 * Finds the default cost code mapped to a category and subcategory name.
 */
export function findCostCodeForSubcategory(category: SpineCategory, subcategoryName: string): string {
  const cleanName = cleanSubcategoryLabel(subcategoryName);
  const all = getAllSubcategories();
  const found = all.find(
    (s) => s.category === category && (
      s.name.trim().toLowerCase() === cleanName.trim().toLowerCase() ||
      s.name.trim().toLowerCase() === subcategoryName.trim().toLowerCase()
    )
  );
  if (found) return found.defaultCostCode;

  // Fallback to category subcategories
  const catDef = SPINE_CATEGORIES[category] || SPINE_CATEGORIES.CON;
  const first = catDef.subcategories[0];
  return first?.defaultCostCode || `${category}-100`;
}

/**
 * Formats a currency amount nicely without fractional cents when large.
 */
export function fmtMoney(val: number | null | undefined): string {
  if (val == null || isNaN(val)) return "—";
  return `$${Number(val).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}

/**
 * Formats a currency amount with exact 2 decimal places for invoices.
 */
export function fmtMoneyExact(val: number | null | undefined): string {
  if (val == null || isNaN(val)) return "$0.00";
  return `$${Number(val).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const SPINE_ORDER: SpineCategory[] = ["ACQ", "PRE", "CON", "FIN", "HOLD", "DIS", "REV"];

export function resolveItemSpineCategory(it: any): SpineCategory {
  const catName = String(it?.category_name || it?.category || "").trim();
  const lineType = String(it?.line_type || it?.subcategory || "").trim();
  const desc = String(it?.description || "").trim();

  // 1. Explicit Category Name always takes absolute top priority
  if (catName) {
    for (const code of SPINE_ORDER) {
      const def = SPINE_CATEGORIES[code];
      if (
        catName.toUpperCase() === code ||
        catName.toUpperCase().startsWith(`${code} `) ||
        catName.toUpperCase().startsWith(`${code}·`) ||
        catName.toUpperCase().startsWith(`${code} ·`) ||
        catName.toUpperCase().startsWith(`${code} -`) ||
        catName.toUpperCase().startsWith(`${code}:`) ||
        catName.toUpperCase().startsWith(`[${code}`) ||
        catName.toLowerCase() === def.name.toLowerCase() ||
        catName.toLowerCase().startsWith(def.name.toLowerCase())
      ) {
        return code;
      }
    }
  }

  // 2. Line Type / Subcategory matching against known taxonomy
  if (lineType) {
    const allSubs = getAllSubcategories();
    const foundSub = allSubs.find((s) => s.name.toLowerCase() === lineType.toLowerCase());
    if (foundSub) return foundSub.category;
  }

  // 3. Description cost-code tag (e.g. "[ACQ-100]" or "[FIN-400]")
  for (const code of SPINE_ORDER) {
    if (desc.toUpperCase().startsWith(`[${code}`)) {
      return code;
    }
  }

  // 4. Keyword heuristics fallback
  const combined = `${catName} ${lineType} ${desc}`.toUpperCase();
  if (/ACQUISITION|LAND PURCHASE|TITLE|ESCROW|DEED|COMMISSION.*BUY/i.test(combined)) return "ACQ";
  if (/PRE-DEV|PRE-DEVELOPMENT|ARCHITECT|ENGINEER|PERMIT|IMPACT FEE|ENTITLE|SURVEY|GEOTECH/i.test(combined)) return "PRE";
  if (/FINANCING|LOAN|ORIGINATION|LENDER|INTEREST|APPRAISAL|DRAW/i.test(combined)) return "FIN";
  if (/HOLDING|PROPERTY TAX|TAX.*BILL|INSURANCE|BUILDER.*RISK|UTILITIES|HOA|SECURITY/i.test(combined)) return "HOLD";
  if (/DISPOSITION|SELLER.*CLOSING|LISTING|STAGING|WARRANTY/i.test(combined)) return "DIS";
  if (/REVENUE|CONTRACT PRICE|SALE PRICE|GROSS SALE/i.test(combined)) return "REV";
  if (/CONSTRUCTION|HARD COST|FRAMING|CONCRETE|PLUMBING|ELECTRICAL|HVAC|ROOF|DRYWALL|PAINT|FINISH|MASONRY|SITE WORK|EARTHWORK/i.test(combined)) return "CON";

  return "CON";
}

/**
 * Formats a percentage nicely with 1 decimal.
 */
export function fmtPct(val: number | null | undefined): string {
  if (val == null || isNaN(val)) return "—";
  return `${Number(val).toFixed(1)}%`;
}
