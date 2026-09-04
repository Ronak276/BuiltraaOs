/**
 * Document-to-Category Rules Engine
 *
 * Implements line-level classification rules for the 5 key document types:
 * 1. ALTA / Settlement Statement (Multi-category split across ACQ, FIN, HOLD + Exclusions)
 * 2. Vendor Invoice (CSI trade hard costs -> CON or pre-dev consultants -> PRE)
 * 3. Lender Statement (Interest, fees, origination -> FIN)
 * 4. Property Tax Bill (Holding taxes -> HOLD, acquisition proration -> ACQ)
 * 5. Insurance Binder (Builder's risk, liability -> HOLD)
 */

import { SpineCategory, SPINE_CATEGORIES, CSI_COST_CODES } from "./cost-categories";

export type DetectedDocType =
  | "ALTA_SETTLEMENT"
  | "VENDOR_INVOICE"
  | "LENDER_STATEMENT"
  | "PROPERTY_TAX_BILL"
  | "INSURANCE_BINDER"
  | "CONTRACT"
  | "OTHER";

export interface LineClassificationResult {
  spineCategory: SpineCategory;
  subcategory: string;
  costCode: string;
  confidence: number;
  isExcluded: boolean;
  isOffset: boolean;
  needsReview: boolean;
  ruleMatched: string;
  auditNote?: string;
}

export type Canonical5DocType =
  | "ALTA_SETTLEMENT"
  | "VENDOR_INVOICE"
  | "LENDER_STATEMENT"
  | "PROPERTY_TAX_BILL"
  | "INSURANCE_BINDER";

export interface DocTypeDefinition {
  type: Canonical5DocType;
  label: string;
  shortLabel: string;
  description: string;
  badgeClass: string;
  colorClass: string;
  borderClass: string;
  bgLightClass: string;
  targetSpines: SpineCategory[];
  keywords: string[];
}

export const CANONICAL_5_DOC_TYPES: Record<Canonical5DocType, DocTypeDefinition> = {
  ALTA_SETTLEMENT: {
    type: "ALTA_SETTLEMENT",
    label: "ALTA / Settlement Statement",
    shortLabel: "ALTA / Settlement",
    description: "ALTA settlement statement, HUD-1, title & escrow settlement, closing disclosures.",
    badgeClass: "bg-amber-500/15 text-amber-500 border-amber-500/30",
    colorClass: "text-amber-500",
    borderClass: "border-amber-500/40",
    bgLightClass: "bg-amber-500/5",
    targetSpines: ["ACQ", "FIN", "HOLD"],
    keywords: ["alta", "settlement", "closing disclosure", "hud-1", "hud 1", "title settlement", "closing statement"],
  },
  VENDOR_INVOICE: {
    type: "VENDOR_INVOICE",
    label: "Vendor Invoice",
    shortLabel: "Vendor Invoice",
    description: "Subcontractor invoices, material supplier bills, trade work, equipment rentals, PO receipts.",
    badgeClass: "bg-blue-500/15 text-blue-400 border-blue-500/30",
    colorClass: "text-blue-400",
    borderClass: "border-blue-500/40",
    bgLightClass: "bg-blue-500/5",
    targetSpines: ["CON", "PRE"],
    keywords: ["invoice", "bill", "lumber", "framing", "concrete", "plumbing", "electrical", "hvac", "roofing", "drywall", "supplier", "subcontractor", "po", "purchase order"],
  },
  LENDER_STATEMENT: {
    type: "LENDER_STATEMENT",
    label: "Lender Statement",
    shortLabel: "Lender Statement",
    description: "Construction loan statements, interest reserve notices, draw inspection reports, loan origination.",
    badgeClass: "bg-purple-500/15 text-purple-400 border-purple-500/30",
    colorClass: "text-purple-400",
    borderClass: "border-purple-500/40",
    bgLightClass: "bg-purple-500/5",
    targetSpines: ["FIN"],
    keywords: ["lender statement", "loan statement", "interest reserve", "draw statement", "payoff statement", "mortgage", "appraisal", "origination"],
  },
  PROPERTY_TAX_BILL: {
    type: "PROPERTY_TAX_BILL",
    label: "Property Tax Bill",
    shortLabel: "Property Tax",
    description: "County property tax collector bills, secured parcel taxes, supplemental tax assessments.",
    badgeClass: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
    colorClass: "text-emerald-400",
    borderClass: "border-emerald-500/40",
    bgLightClass: "bg-emerald-500/5",
    targetSpines: ["HOLD", "ACQ"],
    keywords: ["property tax", "tax bill", "ad valorem", "tax collector", "tax assessor", "parcel tax"],
  },
  INSURANCE_BINDER: {
    type: "INSURANCE_BINDER",
    label: "Insurance Binder",
    shortLabel: "Insurance Binder",
    description: "Builder's risk insurance binder, Certificate of Insurance (COI), policy declaration, GL policy.",
    badgeClass: "bg-rose-500/15 text-rose-400 border-rose-500/30",
    colorClass: "text-rose-400",
    borderClass: "border-rose-500/40",
    bgLightClass: "bg-rose-500/5",
    targetSpines: ["HOLD"],
    keywords: ["insurance binder", "certificate of insurance", "coi", "builder's risk", "builders risk", "policy declaration", "general liability"],
  },
};

export function getDocTypeDefinition(type: string | null | undefined): DocTypeDefinition {
  const norm = (type || "VENDOR_INVOICE").toUpperCase() as Canonical5DocType;
  return CANONICAL_5_DOC_TYPES[norm] || CANONICAL_5_DOC_TYPES.VENDOR_INVOICE;
}

const STORAGE_KEY_DOC_TAGS = "buildos_doc_type_tags_v1";

export function getStoredDocTag(docId: string): Canonical5DocType | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const raw = localStorage.getItem(STORAGE_KEY_DOC_TAGS);
      if (raw) {
        const map = JSON.parse(raw);
        return map[docId] || null;
      }
    }
  } catch {}
  return null;
}

export function saveStoredDocTag(docId: string, tag: Canonical5DocType): void {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const raw = localStorage.getItem(STORAGE_KEY_DOC_TAGS);
      const map = raw ? JSON.parse(raw) : {};
      map[docId] = tag;
      localStorage.setItem(STORAGE_KEY_DOC_TAGS, JSON.stringify(map));
    }
  } catch {}
}

/**
 * Detects the document type from document name, headers, and text contents.
 */
export function detectDocumentType(docName: string, textSample?: string): DetectedDocType {
  const s = `${docName} ${textSample || ""}`.toLowerCase().replace(/[_.-]/g, " ");

  if (
    s.includes("alta") ||
    s.includes("settlement statement") ||
    s.includes("closing disclosure") ||
    s.includes("hud-1") ||
    s.includes("hud 1") ||
    s.includes("title settlement") ||
    s.includes("closing statement")
  ) {
    return "ALTA_SETTLEMENT";
  }

  if (
    s.includes("property tax") ||
    s.includes("tax bill") ||
    s.includes("ad valorem") ||
    s.includes("county tax collector") ||
    s.includes("tax assessor") ||
    s.includes("parcel tax")
  ) {
    return "PROPERTY_TAX_BILL";
  }

  if (
    s.includes("insurance binder") ||
    s.includes("certificate of insurance") ||
    s.includes("coi") ||
    s.includes("builder's risk") ||
    s.includes("builders risk") ||
    s.includes("policy declaration") ||
    s.includes("general liability policy")
  ) {
    return "INSURANCE_BINDER";
  }

  if (
    s.includes("lender statement") ||
    s.includes("loan statement") ||
    s.includes("draw statement") ||
    s.includes("payoff statement") ||
    s.includes("interest statement") ||
    s.includes("mortgage statement") ||
    s.includes("promissory note")
  ) {
    return "LENDER_STATEMENT";
  }

  if (
    s.includes("contract") ||
    s.includes("agreement") ||
    s.includes("subcontract") ||
    s.includes("scope of work")
  ) {
    return "CONTRACT";
  }

  return "OTHER";
}

export function detectDocumentTypeWithConfidence(docName: string, textSample?: string): {
  type: Canonical5DocType | null;
  confidence: number;
  reason: string;
} {
  const raw = detectDocumentType(docName, textSample);

  // If no specific type detected, return null — don't force a tag
  if (raw === "OTHER" || raw === "CONTRACT") {
    // Check if any vendor-invoice keywords match before defaulting
    const s = `${docName} ${textSample || ""}`.toLowerCase();
    const vendorDef = CANONICAL_5_DOC_TYPES.VENDOR_INVOICE;
    const matchCount = vendorDef.keywords.filter((kw) => s.includes(kw)).length;
    if (matchCount > 0) {
      const confidence = Math.min(0.99, Math.max(0.85, 0.85 + matchCount * 0.05));
      return {
        type: "VENDOR_INVOICE",
        confidence,
        reason: `Matched ${vendorDef.shortLabel} keyword patterns (${Math.round(confidence * 100)}% AI confidence)`,
      };
    }
    return {
      type: null,
      confidence: 0,
      reason: "No financial document keywords detected",
    };
  }

  const type: Canonical5DocType = raw as Canonical5DocType;
  const def = CANONICAL_5_DOC_TYPES[type];

  const s = `${docName} ${textSample || ""}`.toLowerCase();
  const matchCount = def.keywords.filter((kw) => s.includes(kw)).length;
  const confidence = Math.min(0.99, Math.max(0.85, 0.85 + matchCount * 0.05));

  return {
    type,
    confidence,
    reason: `Matched ${def.shortLabel} keyword patterns (${Math.round(confidence * 100)}% AI confidence)`,
  };
}

/**
 * Classifies a single line item extracted from a document.
 */
export function classifyDocumentLine(
  description: string,
  docType: DetectedDocType,
  amount?: number | null,
  vendor?: string | null
): LineClassificationResult {
  const res = classifyDocumentLineRaw(description, docType, amount, vendor);
  if (!res.auditNote) {
    const confPct = Math.round(res.confidence * 100);
    const vendorTag = vendor ? ` [Vendor: ${vendor}]` : "";
    if (res.isExcluded) {
      res.auditNote = `AI Auto-Excluded (${confPct}% confidence): ${res.subcategory} balance sheet transfer${vendorTag}`;
    } else if (res.needsReview) {
      res.auditNote = `AI Review Required (${confPct}% confidence): Ambiguous line description mapped to [${res.costCode}] ${res.subcategory}${vendorTag}`;
    } else {
      res.auditNote = `AI Auto-Classified (${confPct}% confidence): Mapped to [${res.costCode}] ${res.spineCategory} · ${res.subcategory} via ${res.ruleMatched}${vendorTag}`;
    }
  }
  return res;
}

function classifyDocumentLineRaw(
  description: string,
  docType: DetectedDocType,
  amount?: number | null,
  vendor?: string | null
): LineClassificationResult {
  const d = (description || "").toLowerCase().trim();
  const v = (vendor || "").toLowerCase().trim();

  // =========================================================================
  // 1. EXCLUSIONS (Balance sheet items & financing movements on ALTA / Payoffs)
  // =========================================================================
  if (
    d.includes("escrow impound") ||
    d.includes("tax impound") ||
    d.includes("insurance impound") ||
    d.includes("initial escrow deposit") ||
    d.includes("aggregate adjustment") ||
    d.includes("cushion") ||
    d.includes("reserve deposit")
  ) {
    return {
      spineCategory: "FIN",
      subcategory: "Escrow impounds and reserves",
      costCode: "EX-900",
      confidence: 0.95,
      isExcluded: true,
      isOffset: false,
      needsReview: false,
      ruleMatched: "EXCL_ESCROW_IMPOUND",
      auditNote: "Excluded: Balance sheet reserve deposit, not project development cost",
    };
  }

  if (
    d.includes("payoff of first") ||
    d.includes("payoff of second") ||
    d.includes("loan payoff") ||
    d.includes("principal payoff") ||
    d.includes("principal reduction") ||
    d.includes("payoff to")
  ) {
    return {
      spineCategory: "FIN",
      subcategory: "Loan payoffs and principal movement",
      costCode: "EX-910",
      confidence: 0.95,
      isExcluded: true,
      isOffset: false,
      needsReview: false,
      ruleMatched: "EXCL_LOAN_PAYOFF",
      auditNote: "Excluded: Loan principal payoff, financing balance transfer",
    };
  }

  // =========================================================================
  // 2. ALTA / SETTLEMENT STATEMENT MULTI-CATEGORY SPLITS
  // =========================================================================
  if (docType === "ALTA_SETTLEMENT") {
    // A. ACQ - Earnest money deposit offset
    if (
      d.includes("earnest money") ||
      d.includes("deposit held by") ||
      d.includes("buyer deposit") ||
      d.includes("initial deposit")
    ) {
      return {
        spineCategory: "ACQ",
        subcategory: "Earnest money (offset)",
        costCode: "ACQ-110",
        confidence: 0.95,
        isExcluded: false,
        isOffset: true,
        needsReview: false,
        ruleMatched: "ALTA_EARNEST_MONEY_OFFSET",
        auditNote: "Earnest money deposit credited against purchase price",
      };
    }

    // B. ACQ - Purchase price
    if (
      d.includes("contract sales price") ||
      d.includes("purchase price") ||
      d.includes("sale price of property")
    ) {
      return {
        spineCategory: "ACQ",
        subcategory: "Land / purchase price",
        costCode: "ACQ-100",
        confidence: 0.98,
        isExcluded: false,
        isOffset: false,
        needsReview: false,
        ruleMatched: "ALTA_PURCHASE_PRICE",
      };
    }

    // C. ACQ - Title & Escrow
    if (
      d.includes("title") ||
      d.includes("escrow") ||
      d.includes("closing fee") ||
      d.includes("settlement fee") ||
      d.includes("owner's title") ||
      d.includes("owners title") ||
      d.includes("closing agent")
    ) {
      return {
        spineCategory: "ACQ",
        subcategory: "Title and escrow",
        costCode: "ACQ-120",
        confidence: 0.95,
        isExcluded: false,
        isOffset: false,
        needsReview: false,
        ruleMatched: "ALTA_TITLE_ESCROW",
      };
    }

    // D. ACQ - Recording & Transfer Tax
    if (
      d.includes("recording fee") ||
      d.includes("deed recording") ||
      d.includes("transfer tax") ||
      d.includes("doc stamps") ||
      d.includes("county deed tax") ||
      d.includes("city transfer tax")
    ) {
      return {
        spineCategory: "ACQ",
        subcategory: "Recording and transfer tax",
        costCode: "ACQ-130",
        confidence: 0.95,
        isExcluded: false,
        isOffset: false,
        needsReview: false,
        ruleMatched: "ALTA_RECORDING_TAX",
      };
    }

    // E. ACQ - Buy-side commission
    if (
      d.includes("broker commission") ||
      d.includes("buyer's agent") ||
      d.includes("selling broker") ||
      d.includes("commission to")
    ) {
      return {
        spineCategory: "ACQ",
        subcategory: "Buy-side commission",
        costCode: "ACQ-140",
        confidence: 0.92,
        isExcluded: false,
        isOffset: false,
        needsReview: false,
        ruleMatched: "ALTA_BUYER_COMMISSION",
      };
    }

    // F. FIN - Loan origination, points, lender title, appraisal
    if (
      d.includes("origination fee") ||
      d.includes("origination charges") ||
      d.includes("points") ||
      d.includes("discount points") ||
      d.includes("underwriting fee") ||
      d.includes("processing fee") ||
      d.includes("application fee")
    ) {
      return {
        spineCategory: "FIN",
        subcategory: "Origination and points",
        costCode: "FIN-400",
        confidence: 0.94,
        isExcluded: false,
        isOffset: false,
        needsReview: false,
        ruleMatched: "ALTA_LENDER_ORIGINATION",
      };
    }

    if (
      d.includes("lender's title") ||
      d.includes("lenders title") ||
      d.includes("loan policy") ||
      d.includes("appraisal fee") ||
      d.includes("credit report") ||
      d.includes("flood cert") ||
      d.includes("tax service")
    ) {
      return {
        spineCategory: "FIN",
        subcategory: "Lender legal, appraisal, inspection fees",
        costCode: "FIN-440",
        confidence: 0.93,
        isExcluded: false,
        isOffset: false,
        needsReview: false,
        ruleMatched: "ALTA_LENDER_FEES",
      };
    }

    // G. HOLD - Property tax proration & prepaid insurance
    if (d.includes("tax proration") || d.includes("county taxes") || d.includes("city taxes")) {
      return {
        spineCategory: "HOLD",
        subcategory: "Property tax",
        costCode: "HOLD-500",
        confidence: 0.90,
        isExcluded: false,
        isOffset: false,
        needsReview: false,
        ruleMatched: "ALTA_PROPERTY_TAX_PRORATION",
      };
    }

    if (d.includes("hazard insurance") || d.includes("prepaid insurance") || d.includes("homeowners insurance")) {
      return {
        spineCategory: "HOLD",
        subcategory: "Insurance",
        costCode: "HOLD-510",
        confidence: 0.90,
        isExcluded: false,
        isOffset: false,
        needsReview: false,
        ruleMatched: "ALTA_PREPAID_INSURANCE",
      };
    }
  }

  // =========================================================================
  // 3. PROPERTY TAX BILLS
  // =========================================================================
  if (docType === "PROPERTY_TAX_BILL" || d.includes("property tax") || d.includes("ad valorem")) {
    if (d.includes("prior year") || d.includes("delinquent") || d.includes("back tax")) {
      return {
        spineCategory: "ACQ",
        subcategory: "Land / purchase price",
        costCode: "ACQ-100",
        confidence: 0.88,
        isExcluded: false,
        isOffset: false,
        needsReview: true,
        ruleMatched: "TAX_DELINQUENT_SETTLEMENT",
        auditNote: "Delinquent prior-year tax settlement mapped to acquisition cost",
      };
    }
    return {
      spineCategory: "HOLD",
      subcategory: "Property tax",
      costCode: "HOLD-500",
      confidence: 0.96,
      isExcluded: false,
      isOffset: false,
      needsReview: false,
      ruleMatched: "TAX_HOLDING_PERIOD",
    };
  }

  // =========================================================================
  // 4. INSURANCE BINDERS & POLICIES
  // =========================================================================
  if (
    docType === "INSURANCE_BINDER" ||
    d.includes("builder's risk") ||
    d.includes("builders risk") ||
    d.includes("commercial liability") ||
    d.includes("insurance premium") ||
    d.includes("policy premium")
  ) {
    return {
      spineCategory: "HOLD",
      subcategory: "Insurance",
      costCode: "HOLD-510",
      confidence: 0.96,
      isExcluded: false,
      isOffset: false,
      needsReview: false,
      ruleMatched: "INSURANCE_BINDER_PREMIUM",
    };
  }

  // =========================================================================
  // 5. LENDER STATEMENTS & DRAW NOTICES
  // =========================================================================
  if (
    docType === "LENDER_STATEMENT" ||
    d.includes("interest charge") ||
    d.includes("accrued interest") ||
    d.includes("draw fee") ||
    d.includes("inspection fee") ||
    d.includes("loan extension")
  ) {
    if (d.includes("extension")) {
      return {
        spineCategory: "FIN",
        subcategory: "Extension fees",
        costCode: "FIN-450",
        confidence: 0.92,
        isExcluded: false,
        isOffset: false,
        needsReview: false,
        ruleMatched: "LENDER_EXTENSION_FEE",
      };
    }
    if (d.includes("draw inspection") || d.includes("inspector fee") || d.includes("wire fee")) {
      return {
        spineCategory: "FIN",
        subcategory: "Lender legal, appraisal, inspection fees",
        costCode: "FIN-440",
        confidence: 0.92,
        isExcluded: false,
        isOffset: false,
        needsReview: false,
        ruleMatched: "LENDER_INSPECTION_FEE",
      };
    }
    return {
      spineCategory: "FIN",
      subcategory: "Interest — construction",
      costCode: "FIN-420",
      confidence: 0.95,
      isExcluded: false,
      isOffset: false,
      needsReview: false,
      ruleMatched: "LENDER_CONSTRUCTION_INTEREST",
    };
  }

  // =========================================================================
  // 6. PRE-DEVELOPMENT CONSULTANTS (Architecture, Engineering, Permits)
  // =========================================================================
  if (
    d.includes("architect") ||
    d.includes("architectural") ||
    d.includes("structural engineer") ||
    d.includes("civil engineer") ||
    d.includes("mep engineer") ||
    d.includes("drafting") ||
    d.includes("floor plan design") ||
    v.includes("architect") ||
    v.includes("engineering")
  ) {
    return {
      spineCategory: "PRE",
      subcategory: "Architecture and engineering",
      costCode: "PRE-200",
      confidence: 0.94,
      isExcluded: false,
      isOffset: false,
      needsReview: false,
      ruleMatched: "PRE_ARCH_ENG",
    };
  }

  if (
    d.includes("permit fee") ||
    d.includes("plan check fee") ||
    d.includes("building permit") ||
    d.includes("permit runner") ||
    d.includes("expediting fee")
  ) {
    return {
      spineCategory: "PRE",
      subcategory: "Permits and plan review",
      costCode: "PRE-220",
      confidence: 0.95,
      isExcluded: false,
      isOffset: false,
      needsReview: false,
      ruleMatched: "PRE_PERMITS",
    };
  }

  if (
    d.includes("impact fee") ||
    d.includes("school fee") ||
    d.includes("utility connection") ||
    d.includes("water meter") ||
    d.includes("sewer capacity")
  ) {
    return {
      spineCategory: "PRE",
      subcategory: "Impact and utility fees",
      costCode: "PRE-230",
      confidence: 0.93,
      isExcluded: false,
      isOffset: false,
      needsReview: false,
      ruleMatched: "PRE_IMPACT_FEES",
    };
  }

  if (
    d.includes("soil test") ||
    d.includes("geotechnical") ||
    d.includes("compaction test") ||
    d.includes("special inspection") ||
    d.includes("concrete break test")
  ) {
    return {
      spineCategory: "PRE",
      subcategory: "Testing and special inspection",
      costCode: "PRE-250",
      confidence: 0.94,
      isExcluded: false,
      isOffset: false,
      needsReview: false,
      ruleMatched: "PRE_TESTING_INSPECTION",
    };
  }

  // =========================================================================
  // 7. CONSTRUCTION HARD COSTS (CSI Trade Matching)
  // =========================================================================
  // Map standard trades to CSI codes
  const csiMatches: Array<{ keyword: string; code: string; subcategory?: string }> = [
    { keyword: "dumpster", code: "01-1000", subcategory: "General conditions" },
    { keyword: "portable toilet", code: "01-1000", subcategory: "General conditions" },
    { keyword: "demolition", code: "02-4000" },
    { keyword: "concrete", code: "03-3000" },
    { keyword: "foundation", code: "03-3000" },
    { keyword: "rebar", code: "03-3000" },
    { keyword: "masonry", code: "04-2000" },
    { keyword: "block", code: "04-2000" },
    { keyword: "structural steel", code: "05-1000" },
    { keyword: "lumber", code: "06-1000" },
    { keyword: "framing", code: "06-1000" },
    { keyword: "truss", code: "06-1000" },
    { keyword: "roofing", code: "07-2000" },
    { keyword: "shingles", code: "07-2000" },
    { keyword: "insulation", code: "07-2000" },
    { keyword: "waterproof", code: "07-2000" },
    { keyword: "window", code: "08-1000" },
    { keyword: "door", code: "08-1000" },
    { keyword: "glazing", code: "08-1000" },
    { keyword: "drywall", code: "09-2000" },
    { keyword: "sheetrock", code: "09-2000" },
    { keyword: "paint", code: "09-2000" },
    { keyword: "flooring", code: "09-2000" },
    { keyword: "tile", code: "09-2000" },
    { keyword: "cabinet", code: "10-0000" },
    { keyword: "countertop", code: "10-0000" },
    { keyword: "plumbing", code: "22-1000" },
    { keyword: "pipe", code: "22-1000" },
    { keyword: "water heater", code: "22-1000" },
    { keyword: "hvac", code: "23-0000" },
    { keyword: "duct", code: "23-0000" },
    { keyword: "air condition", code: "23-0000" },
    { keyword: "electric", code: "26-0000" },
    { keyword: "panel", code: "26-0000" },
    { keyword: "wiring", code: "26-0000" },
    { keyword: "grading", code: "31-2000" },
    { keyword: "excavation", code: "31-2000" },
    { keyword: "dirt", code: "31-2000" },
    { keyword: "paving", code: "32-1000" },
    { keyword: "driveway", code: "32-1000" },
    { keyword: "landscape", code: "32-1000" },
    { keyword: "irrigation", code: "32-1000" },
  ];

  for (const match of csiMatches) {
    if (d.includes(match.keyword) || v.includes(match.keyword)) {
      return {
        spineCategory: "CON",
        subcategory: match.subcategory || "16-category hard cost structure (existing estimate)",
        costCode: match.code,
        confidence: 0.92,
        isExcluded: false,
        isOffset: false,
        needsReview: false,
        ruleMatched: `CSI_TRADE_${match.code.replace("-", "_")}`,
      };
    }
  }

  // =========================================================================
  // 8. DISPOSITION (Staging, Commission, Warranty)
  // =========================================================================
  if (d.includes("staging") || d.includes("matterport") || d.includes("listing photo")) {
    return {
      spineCategory: "DIS",
      subcategory: "Staging and marketing",
      costCode: "DIS-620",
      confidence: 0.91,
      isExcluded: false,
      isOffset: false,
      needsReview: false,
      ruleMatched: "DIS_STAGING",
    };
  }

  if (d.includes("home warranty") || d.includes("structural warranty")) {
    return {
      spineCategory: "DIS",
      subcategory: "Warranty",
      costCode: "DIS-650",
      confidence: 0.92,
      isExcluded: false,
      isOffset: false,
      needsReview: false,
      ruleMatched: "DIS_WARRANTY",
    };
  }

  // =========================================================================
  // 9. DEFAULT / UNCERTAIN FALLBACK -> Flag for Review Queue
  // =========================================================================
  return {
    spineCategory: "CON",
    subcategory: "16-category hard cost structure (existing estimate)",
    costCode: "01-1000",
    confidence: 0.65,
    isExcluded: false,
    isOffset: false,
    needsReview: true,
    ruleMatched: "DEFAULT_UNRESOLVED",
    auditNote: "Uncertain classification: queued for developer review",
  };
}
