/**
 * Team access model.
 *
 * Deliberately small: a role sets everything, and only a short list of
 * genuinely restricted areas can be toggled per person. Anything a person can
 * work on, they can work on fully — no split between "see the budget" and
 * "edit the budget", which only creates dead ends.
 */

export type CompanyRole =
  | "developer"
  | "gc"
  | "capital"
  | "owner"
  | "super_admin"
  | "admin"
  | "member"
  | "limited";

export const INDUSTRY_ROLES: CompanyRole[] = ["developer", "gc", "capital", "owner"];

export type PermissionKey =
  | "edit"
  | "deals_create"
  | "documents_send"
  | "deal_financials"
  | "portfolio_reporting"
  | "marketplace_orders"
  | "company_settings"
  | "team_manage"
  | "vendors_manage"
  | "time_management"
  | "billing";

export type PermissionMap = Partial<Record<PermissionKey, boolean>>;

export const ROLE_LABEL: Record<CompanyRole, string> = {
  developer: "Developer (Sponsor)",
  gc: "General Contractor (GC)",
  capital: "Capital Partner / Lender",
  owner: "Property Owner",
  super_admin: "Owner (Platform)",
  admin: "Admin",
  member: "Project team",
  limited: "Limited",
};

export const ROLE_DESC: Record<CompanyRole, string> = {
  developer: "Full access across all projects, underwriting, deals, equity returns and company settings.",
  gc: "Construction management, schedules, daily logs, subcontractor invoices and draw logs.",
  capital: "Financial roll-ups, capital calls, draw logs, and budget verification.",
  owner: "Milestone progress, site inspection photos, and change order approvals.",
  super_admin: "Everything, including the subscription and payment methods.",
  admin: "Everything except the subscription and payment methods.",
  member: "The day-to-day build. No deal financials, portfolio numbers or company settings.",
  limited: "Can look at the same work, but can't change anything.",
};

export const ASSIGNABLE_ROLES: CompanyRole[] = [
  "admin",
  "member",
  "limited",
  "developer",
  "gc",
  "capital",
  "owner",
];

const ALL: PermissionKey[] = [
  "edit",
  "deals_create",
  "documents_send",
  "deal_financials",
  "portfolio_reporting",
  "marketplace_orders",
  "company_settings",
  "team_manage",
  "vendors_manage",
  "time_management",
  "billing",
];

function preset(keys: PermissionKey[]): Record<PermissionKey, boolean> {
  return Object.fromEntries(ALL.map((k) => [k, keys.includes(k)])) as Record<PermissionKey, boolean>;
}

export const ROLE_PRESET: Record<CompanyRole, Record<PermissionKey, boolean>> = {
  developer: preset(ALL),
  super_admin: preset(ALL),
  admin: preset(ALL.filter((k) => k !== "billing")),
  gc: preset(["edit", "vendors_manage", "documents_send", "time_management"]),
  capital: preset(["portfolio_reporting", "deal_financials"]),
  owner: preset([]),
  member: preset(["edit", "deals_create", "documents_send", "vendors_manage"]),
  limited: preset([]),
};

export interface RoleCapabilities {
  can_view_all_entities: boolean;
  can_view_vendor_pricing: boolean; // false for "capital" and "owner"
  can_view_margins: boolean;        // false for "owner"
  can_view_fund_financials: boolean;// true for "developer" and "capital"
  can_manage_team: boolean;         // true for "developer" and "super_admin"
  can_edit_schedule: boolean;       // true for "developer" and "gc"
}

export function getRoleCapabilities(role?: CompanyRole | string | null): RoleCapabilities {
  switch (role) {
    case "capital":
      return {
        can_view_all_entities: false,
        can_view_vendor_pricing: false,
        can_view_margins: true,
        can_view_fund_financials: true,
        can_manage_team: false,
        can_edit_schedule: false,
      };
    case "owner":
      return {
        can_view_all_entities: false,
        can_view_vendor_pricing: false,
        can_view_margins: false,
        can_view_fund_financials: false,
        can_manage_team: false,
        can_edit_schedule: false,
      };
    case "gc":
      return {
        can_view_all_entities: false,
        can_view_vendor_pricing: true,
        can_view_margins: true,
        can_view_fund_financials: false,
        can_manage_team: false,
        can_edit_schedule: true,
      };
    case "developer":
    case "super_admin":
    case "admin":
    default:
      return {
        can_view_all_entities: true,
        can_view_vendor_pricing: true,
        can_view_margins: true,
        can_view_fund_financials: true,
        can_manage_team: true,
        can_edit_schedule: true,
      };
  }
}

export type PermissionDef = { key: PermissionKey; label: string; help: string };
export type PermissionGroup = { label: string; help: string; items: PermissionDef[] };

/** Grouped for the UI. Collapsed by default; expand to fine-tune a person. */
export const PERMISSION_GROUPS: PermissionGroup[] = [
  {
    label: "Money",
    help: "The numbers you may not want everyone seeing.",
    items: [
      {
        key: "deal_financials",
        label: "Deal financials & underwriting",
        help: "Profit, margin, ARV, development budget and the financial report on a deal.",
      },
      {
        key: "portfolio_reporting",
        label: "Portfolio performance",
        help: "Dashboard reporting and totals across every deal in the account.",
      },
      {
        key: "marketplace_orders",
        label: "Order paid services",
        help: "Can buy feasibility, plans, permit runner and other Marketplace services.",
      },
      {
        key: "billing",
        label: "Subscription & payment methods",
        help: "Plan changes, invoices, cards and bank accounts. Owner only.",
      },
    ],
  },
  {
    label: "Company",
    help: "Settings that affect everyone on the account.",
    items: [
      {
        key: "company_settings",
        label: "Company profile, licences & insurance",
        help: "Company details, logos, licences, insurance records and the workday calendar.",
      },
      { key: "team_manage", label: "Team members & access", help: "Invite people and change what they can reach." },
      { key: "vendors_manage", label: "Vendors & rate cards", help: "Add and edit the vendor directory and rates." },
      {
        key: "time_management",
        label: "Time management",
        help: "Activities and rates, logged time and team activity reporting.",
      },
    ],
  },
  {
    label: "Work",
    help: "Day-to-day building. Most people should keep all of these.",
    items: [
      { key: "edit", label: "Make changes", help: "Off means they can look at everything but change nothing." },
      { key: "deals_create", label: "Create & delete deals", help: "As opposed to only working inside existing ones." },
      {
        key: "documents_send",
        label: "Send & sign documents",
        help: "Estimates out for signature, agreements and exported reports.",
      },
    ],
  },
];

/** Effective permissions for a member: role preset with saved overrides on top. */
export function resolvePermissions(role: CompanyRole, saved?: PermissionMap | null): Record<PermissionKey, boolean> {
  const base = { ...ROLE_PRESET[role] };
  if (saved && role !== "limited") for (const k of ALL) if (typeof saved[k] === "boolean") base[k] = saved[k] as boolean;
  return base;
}

export const OWNER_PERMISSIONS = ROLE_PRESET.super_admin;
