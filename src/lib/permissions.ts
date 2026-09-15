/**
 * Team access model.
 *
 * Deliberately small: a role sets everything, and only a short list of
 * genuinely restricted areas can be toggled per person. Anything a person can
 * work on, they can work on fully — no split between "see the budget" and
 * "edit the budget", which only creates dead ends.
 */

export type CompanyRole = "super_admin" | "admin" | "member" | "limited";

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
  super_admin: "Owner",
  admin: "Admin",
  member: "Project team",
  limited: "Limited",
};

export const ROLE_DESC: Record<CompanyRole, string> = {
  super_admin: "Everything, including the subscription and payment methods.",
  admin: "Everything except the subscription and payment methods.",
  member: "The day-to-day build. No deal financials, portfolio numbers or company settings.",
  limited: "Can look at the same work, but can't change anything.",
};

export const ASSIGNABLE_ROLES: CompanyRole[] = ["admin", "member", "limited"];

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
  super_admin: preset(ALL),
  admin: preset(ALL.filter((k) => k !== "billing")),
  member: preset(["edit", "deals_create", "documents_send", "vendors_manage"]),
  limited: preset([]),
};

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
  if (saved) for (const k of ALL) if (typeof saved[k] === "boolean") base[k] = saved[k] as boolean;
  return base;
}

export const OWNER_PERMISSIONS = ROLE_PRESET.super_admin;
