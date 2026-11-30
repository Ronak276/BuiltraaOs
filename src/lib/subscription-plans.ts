/**
 * Subscription catalog for Builtraa accounts.
 *
 * Presentation + math source of truth. Billing is not live yet: nothing here
 * charges a card. When real charging is switched on, `priceId` maps each plan
 * to its provider price and the rest of the module stays unchanged.
 */

export type PlanId = "lite" | "pro" | "enterprise";
export type BillingCycle = "monthly" | "yearly";

export type SubscriptionPlan = {
  id: PlanId;
  name: string;
  monthly: number;
  /** Per-month price when billed annually (2 months free). */
  yearlyMonthly: number;
  setupFee?: number;
  tagline: string;
  seats: string;
  features: string[];
  highlight?: boolean;
  /** Provider price ids, wired when live billing is enabled. */
  priceId: { monthly: string; yearly: string };
};

export const PLAN_CATALOG: SubscriptionPlan[] = [
  {
    id: "lite",
    name: "Lite",
    monthly: 149,
    yearlyMonthly: 124,
    tagline: "For solo builders and small operators evaluating deals.",
    seats: "1 seat",
    features: [
      "Up to 5 active deals",
      "Feasibility and zoning research",
      "Estimates and build schedules",
      "Marketplace ordering",
      "Foreman assistant",
    ],
    priceId: { monthly: "lite_monthly", yearly: "lite_yearly" },
  },
  {
    id: "pro",
    name: "Pro",
    monthly: 499,
    yearlyMonthly: 416,
    tagline: "For active developers running a full pipeline.",
    seats: "Up to 10 seats",
    features: [
      "Unlimited deals and projects",
      "Full underwriting and pro-forma",
      "Development memos and pitch decks",
      "Document vault with contract extraction",
      "Daily portfolio briefing",
      "Priority Foreman AI",
    ],
    highlight: true,
    priceId: { monthly: "pro_monthly", yearly: "pro_yearly" },
  },
  {
    id: "enterprise",
    name: "Enterprise",
    monthly: 1000,
    yearlyMonthly: 833,
    setupFee: 5000,
    tagline: "For teams that need custom tooling and hands-on build-out.",
    seats: "Unlimited seats",
    features: [
      "Everything in Pro",
      "Custom AI tools for your workflow",
      "Platform build-out with our team",
      "Dedicated success partner",
      "SSO and advanced controls",
    ],
    priceId: { monthly: "enterprise_monthly", yearly: "enterprise_yearly" },
  },
];

export const DEFAULT_PLAN: PlanId = "pro";

export function getPlan(id: string | null | undefined): SubscriptionPlan {
  return PLAN_CATALOG.find((p) => p.id === id) ?? PLAN_CATALOG[1]!;
}

export function planRank(id: string | null | undefined): number {
  const i = PLAN_CATALOG.findIndex((p) => p.id === id);
  return i < 0 ? 0 : i;
}

/** Amount billed for one full period on this plan and cycle. */
export function periodPrice(plan: SubscriptionPlan, cycle: BillingCycle): number {
  return cycle === "yearly" ? plan.yearlyMonthly * 12 : plan.monthly;
}

export const SUPPORT = {
  email: "support@builtraadev.com",
  responseWindow: "Replies within 1 hour during business hours",
  hours: "Monday to Friday, 8:00am – 6:00pm ET",
  managerName: "Builtraa Client Success",
  managerRole: "Your success team",
  scheduleUrl: "mailto:support@builtraadev.com?subject=Schedule%20a%20call%20with%20Builtraa",
  disputeWindow: "48 hours",
} as const;

/** The only save offer currently authorized. */
export const SAVE_OFFER = {
  id: "discount_30_3",
  label: "30% off for 3 months",
  pct: 30,
  months: 3,
  blurb: "Stay on your current plan and pay 30% less for the next three billing periods.",
} as const;
