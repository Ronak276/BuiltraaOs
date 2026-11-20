/**
 * VM-07 Required Documents Setup
 * Manages document compliance specifications:
 * 1. Global standard documents
 * 2. Per-trade required documents (e.g. Electrical, Plumbing, Roofing)
 * 3. Per-project overrides (e.g. high-risk projects, umbrella COI, lien waiver)
 */

export interface DocumentRequirement {
  id: string;
  name: string;
  code: string; // e.g. "w9", "coi", "license", "umbrella_coi", "workers_comp", "safety_cert", "lien_waiver"
  description?: string;
  isMandatory: boolean;
  requiresExpiration: boolean;
}

export interface TradeRequirementRule {
  trade: string; // trade category name
  requiredDocCodes: string[]; // doc codes that are strictly mandatory for this trade
  minimumCoiCoverage?: number | null; // e.g. $1,000,000 or $2,000,000
  notes?: string;
}

export interface ProjectRequirementOverride {
  projectId: string;
  projectName: string;
  additionalDocCodes: string[];
  minimumCoiCoverage?: number | null;
  requireLienWaiver?: boolean;
  requireSuperintendentSignoff?: boolean;
  notes?: string;
}

export interface VendorRequirementsConfig {
  defaultDocuments: DocumentRequirement[];
  tradeRules: Record<string, TradeRequirementRule>;
  projectOverrides: Record<string, ProjectRequirementOverride>;
}

export const STANDARD_DOCUMENTS_CATALOG: DocumentRequirement[] = [
  {
    id: "doc-w9",
    name: "W-9 Taxpayer Identification",
    code: "w9",
    description: "IRS Form W-9 Request for Taxpayer ID and Certification",
    isMandatory: true,
    requiresExpiration: false,
  },
  {
    id: "doc-coi",
    name: "Certificate of Insurance (COI)",
    code: "coi",
    description: "General Liability coverage naming company as additional insured",
    isMandatory: true,
    requiresExpiration: true,
  },
  {
    id: "doc-license",
    name: "Contractor Trade License",
    code: "license",
    description: "State or municipal trade licensing verification",
    isMandatory: false,
    requiresExpiration: true,
  },
  {
    id: "doc-workers-comp",
    name: "Workers' Compensation Insurance",
    code: "workers_comp",
    description: "Statutory workers comp or valid state exemption waiver",
    isMandatory: false,
    requiresExpiration: true,
  },
  {
    id: "doc-umbrella",
    name: "Umbrella / Excess Liability",
    code: "umbrella_coi",
    description: "Additional commercial umbrella liability policy",
    isMandatory: false,
    requiresExpiration: true,
  },
  {
    id: "doc-safety-cert",
    name: "OSHA Safety / Safety Plan",
    code: "safety_cert",
    description: "OSHA 10/30 or project safety compliance acknowledgement",
    isMandatory: false,
    requiresExpiration: false,
  },
  {
    id: "doc-lien-waiver",
    name: "Master Lien Waiver Agreement",
    code: "lien_waiver",
    description: "Signed master conditional & unconditional lien waiver terms",
    isMandatory: false,
    requiresExpiration: false,
  },
];

export const DEFAULT_VENDOR_REQUIREMENTS: VendorRequirementsConfig = {
  defaultDocuments: STANDARD_DOCUMENTS_CATALOG,
  tradeRules: {
    "Roofing & Waterproofing": {
      trade: "Roofing & Waterproofing",
      requiredDocCodes: ["w9", "coi", "license", "workers_comp"],
      minimumCoiCoverage: 2000000,
      notes: "Strict requirement: Active license and minimum $2M GL coverage mandatory.",
    },
    "Electrical & Low Voltage": {
      trade: "Electrical & Low Voltage",
      requiredDocCodes: ["w9", "coi", "license", "workers_comp"],
      minimumCoiCoverage: 1000000,
      notes: "State electrical master contractor license required.",
    },
    "Plumbing & Piping": {
      trade: "Plumbing & Piping",
      requiredDocCodes: ["w9", "coi", "license"],
      minimumCoiCoverage: 1000000,
      notes: "Master plumber license verification mandatory.",
    },
    "HVAC & Mechanical": {
      trade: "HVAC & Mechanical",
      requiredDocCodes: ["w9", "coi", "license"],
      minimumCoiCoverage: 1000000,
    },
    "Earthwork & Grading": {
      trade: "Earthwork & Grading",
      requiredDocCodes: ["w9", "coi", "umbrella_coi"],
      minimumCoiCoverage: 2000000,
      notes: "Heavy excavation requires umbrella policy.",
    },
    "Supplier & Building Materials": {
      trade: "Supplier & Building Materials",
      requiredDocCodes: ["w9"],
      minimumCoiCoverage: null,
      notes: "Suppliers only require W-9 tax identification.",
    },
  },
  projectOverrides: {},
};

const STORAGE_KEY = "buildos_vendor_requirements_v1";

export function getVendorRequirementsConfig(): VendorRequirementsConfig {
  if (typeof window === "undefined") return DEFAULT_VENDOR_REQUIREMENTS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_VENDOR_REQUIREMENTS;
    const parsed = JSON.parse(raw);
    return {
      defaultDocuments: parsed.defaultDocuments || DEFAULT_VENDOR_REQUIREMENTS.defaultDocuments,
      tradeRules: parsed.tradeRules || DEFAULT_VENDOR_REQUIREMENTS.tradeRules,
      projectOverrides: parsed.projectOverrides || DEFAULT_VENDOR_REQUIREMENTS.projectOverrides,
    };
  } catch {
    return DEFAULT_VENDOR_REQUIREMENTS;
  }
}

export function saveVendorRequirementsConfig(config: VendorRequirementsConfig): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    window.dispatchEvent(new Event("vendor_requirements_updated"));
  } catch (err) {
    console.error("Failed to save vendor requirements:", err);
  }
}

/**
 * Resolves the effective mandatory required documents for a vendor
 * factoring in:
 * 1. Default required documents
 * 2. Per-trade rules
 * 3. Per-project overrides (if assigned to a specific project)
 */
export function getEffectiveRequirements(
  tradeCategory?: string | null,
  projectId?: string | null,
  config?: VendorRequirementsConfig
): {
  requiredDocCodes: string[];
  minimumCoiCoverage?: number | null;
  ruleSource: string;
} {
  const cfg = config || getVendorRequirementsConfig();
  const required = new Set<string>();

  // 1. Base defaults (default docs marked mandatory)
  cfg.defaultDocuments.filter((d) => d.isMandatory).forEach((d) => required.add(d.code));

  let ruleSource = "Global Defaults";
  let minCoverage: number | null | undefined = undefined;

  // 2. Trade-specific rules
  if (tradeCategory) {
    const matchedRuleKey = Object.keys(cfg.tradeRules).find((key) =>
      tradeCategory.toLowerCase().includes(key.toLowerCase()) ||
      key.toLowerCase().includes(tradeCategory.toLowerCase())
    );
    if (matchedRuleKey) {
      const rule = cfg.tradeRules[matchedRuleKey];
      // Suppliers or exempted trades might explicitly define only W-9
      if (rule.requiredDocCodes.length > 0) {
        if (rule.trade === "Supplier & Building Materials") {
          required.clear(); // Suppliers exempted from COI/License
        }
        rule.requiredDocCodes.forEach((c) => required.add(c));
        ruleSource = `Trade Rule: ${rule.trade}`;
      }
      if (rule.minimumCoiCoverage) {
        minCoverage = rule.minimumCoiCoverage;
      }
    }
  }

  // 3. Project-specific override
  if (projectId && cfg.projectOverrides[projectId]) {
    const override = cfg.projectOverrides[projectId];
    override.additionalDocCodes.forEach((c) => required.add(c));
    if (override.minimumCoiCoverage) {
      minCoverage = override.minimumCoiCoverage;
    }
    ruleSource = `${ruleSource} + Project Override (${override.projectName})`;
  }

  return {
    requiredDocCodes: Array.from(required),
    minimumCoiCoverage: minCoverage,
    ruleSource,
  };
}
