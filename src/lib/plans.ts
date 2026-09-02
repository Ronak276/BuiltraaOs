// Presentation-only plan catalog. No billing logic lives here — Claude Code
// owns pricing, checkout, and entitlements. This module exists so the Plans
// page and UpgradeModal render from a single source of truth.

export type PlanTier = "homeowner" | "lite" | "pro" | "enterprise";

export type Plan = {
  id: PlanTier;
  name: string;
  price: string;
  cadence: string;
  setup?: string;
  tagline: string;
  features: string[];
  cta: string;
  highlight?: boolean;
};

export const PLANS: Plan[] = [
  {
    id: "homeowner",
    name: "Homeowner",
    price: "$49.99",
    cadence: "/mo",
    tagline: "For owners building or renovating a single home.",
    features: [
      "1 active project",
      "Foreman chat guidance",
      "Visual build roadmap",
      "Marketplace ordering",
    ],
    cta: "Get started",
  },
  {
    id: "lite",
    name: "Lite",
    price: "$149",
    cadence: "/mo",
    tagline: "For solo builders and small operators evaluating deals.",
    features: [
      "Limited active deals",
      "Bid-out tools",
      "Lower AI usage caps",
      "Marketplace ordering",
    ],
    cta: "Start with Lite",
  },
  {
    id: "pro",
    name: "Pro",
    price: "$499",
    cadence: "/mo",
    tagline: "For active developers running a full pipeline.",
    features: [
      "Unlimited deals",
      "Full underwriting & pro-forma",
      "Estimates & schedules",
      "Team seats",
      "Priority Foreman AI",
    ],
    cta: "Go Pro",
    highlight: true,
  },
  {
    id: "enterprise",
    name: "Enterprise",
    price: "$1,000",
    cadence: "/mo",
    setup: "+ $5,000 setup",
    tagline: "For teams that need custom tooling and hands-on build-out.",
    features: [
      "Everything in Pro",
      "Custom AI tools",
      "Platform build-out with our team",
      "Dedicated success partner",
      "SSO & advanced controls",
    ],
    cta: "Talk to sales",
  },
];
