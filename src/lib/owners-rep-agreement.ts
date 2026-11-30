import {
  OWNERS_REP_DISCLOSURES,
  OWNERS_REP_LONG_ENGAGEMENT_MIN,
  OWNERS_REP_MIN_FEE,
  OWNERS_REP_ONBOARDING_FEE,
  OWNERS_REP_TIERS,
  ownersRepFee,
  type OwnersRepTier,
} from "@/components/owners-rep-tiers";

export const OWNERS_REP_INSTALLMENTS = 10;

export type AgreementSection = {
  id: string;
  title: string;
  /** Paragraphs of body copy. */
  body: string[];
  /** Optional bulleted list rendered under the body. */
  bullets?: string[];
};

export type AgreementQuote = {
  tier: OwnersRepTier;
  constructionCost: number;
  fee: number;
  mobilization: number;
  onboarding: number;
  balance: number;
  monthly: number;
  installments: number;
  dueAtSigning: number;
  minimumApplied: boolean;
};

export const money = (n: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(Number.isFinite(n) ? n : 0);

export function ownersRepQuote(tierId: OwnersRepTier["id"], constructionCost: number): AgreementQuote {
  const tier = OWNERS_REP_TIERS.find((t) => t.id === tierId) ?? OWNERS_REP_TIERS[1]!;
  const cost = Math.max(0, Math.round(constructionCost || 0));
  const fee = ownersRepFee(cost, tier.pct);
  const mobilization = Math.round(fee * 0.25);
  const balance = fee - mobilization;
  const monthly = Math.round(balance / OWNERS_REP_INSTALLMENTS);
  return {
    tier,
    constructionCost: cost,
    fee,
    mobilization,
    onboarding: OWNERS_REP_ONBOARDING_FEE,
    balance,
    monthly,
    installments: OWNERS_REP_INSTALLMENTS,
    dueAtSigning: mobilization + OWNERS_REP_ONBOARDING_FEE,
    minimumApplied: cost > 0 && cost * tier.pct < OWNERS_REP_MIN_FEE,
  };
}

/**
 * Builds the full agreement the client reads and initials. Content is derived
 * from the tier catalog + disclosures so pricing stays single-sourced.
 */
export function buildOwnersRepAgreement(opts: {
  quote: AgreementQuote;
  clientName?: string | null;
  companyName?: string | null;
  propertyAddress?: string | null;
}): AgreementSection[] {
  const { quote } = opts;
  const t = quote.tier;
  const pct = `${(t.pct * 100).toFixed(1)}%`;
  const party = opts.companyName || opts.clientName || "Client";
  const property = opts.propertyAddress || "the Project property identified in Builtraa";

  return [
    {
      id: "parties",
      title: "1. Parties, Project & Engagement",
      body: [
        `This Owner's Representative Services Agreement (the "Agreement") is entered into between Builtraa ("Builtraa", "we", "us") and ${party} ("Owner", "you").`,
        `Project: ${property}.`,
        `Engagement: ${t.tierLabel} — ${t.name}. ${t.engagement}`,
        `${t.summary}`,
        "Builtraa acts as your independent owner's representative. Builtraa is not the general contractor, architect, or engineer on the Project.",
      ],
    },
    {
      id: "scope",
      title: `2. Scope of Services — ${t.tierLabel} ${t.name}`,
      body: [
        `The following services are included at the ${t.name} tier. Services outside this list are available by separate written agreement.`,
      ],
      bullets:
        t.id === "oversight"
          ? t.includes
          : [
              ...(OWNERS_REP_TIERS.slice(0, OWNERS_REP_TIERS.findIndex((x) => x.id === t.id)).flatMap(
                (prev) => prev.includes,
              )),
              ...t.includes,
            ],
    },
    {
      id: "fee",
      title: "3. Fee Calculation",
      body: [
        `The fee for this engagement is ${pct} of construction cost (hard + soft costs, excluding land) measured on the cost-to-complete / go-forward scope.`,
        `Construction cost basis at signing: ${money(quote.constructionCost)}. Calculated fee: ${money(quote.fee)}.`,
        quote.minimumApplied
          ? `The ${money(OWNERS_REP_MIN_FEE)} per-project minimum applies to this Project and has been used in place of the calculated percentage fee.`
          : `The ${money(OWNERS_REP_MIN_FEE)} per-project minimum does not apply at this construction cost.`,
        `If construction cost changes materially during the engagement, the fee is trued up on the same ${pct} basis and the remaining installments are adjusted accordingly.`,
      ],
    },
    {
      id: "payment",
      title: "4. Payment Terms",
      body: [
        `Due at signing: ${money(quote.mobilization)} mobilization (25% of the fee) plus a one-time ${money(quote.onboarding)} onboarding/cleanup fee — ${money(quote.dueAtSigning)} total.`,
        `Remaining balance of ${money(quote.balance)} (75% of the fee) is billed in ${quote.installments} equal monthly installments of approximately ${money(quote.monthly)}, beginning the month following mobilization.`,
        "Invoices are due on receipt. Mobilization and onboarding fees are non-refundable.",
      ],
      bullets: [
        `Mobilization (25%) — ${money(quote.mobilization)} at signing`,
        `Onboarding / cleanup (one-time) — ${money(quote.onboarding)} at signing`,
        `Balance (75%) — ${money(quote.balance)}`,
        `Monthly installment × ${quote.installments} — ${money(quote.monthly)}`,
        `Total engagement fee — ${money(quote.fee)} (plus onboarding)`,
      ],
    },
    {
      id: "minimum",
      title: "5. Minimum Fee & Long Engagements",
      body: [
        `A minimum project fee of ${money(OWNERS_REP_MIN_FEE)} applies to every engagement.`,
        `If the active engagement runs beyond ${OWNERS_REP_INSTALLMENTS} months, the minimum project fee increases to ${money(OWNERS_REP_LONG_ENGAGEMENT_MIN)} and monthly billing continues at the then-current installment amount until the Project reaches closeout.`,
        "The fee is earned whether or not your general contractor elects to use our team. The independent tracking and the availability of the team is the service.",
      ],
    },
    {
      id: "standard",
      title: "6. Standard of Care, Independence & Disclosure",
      body: [
        "Builtraa will perform its services with the care and skill ordinarily exercised by owner's representatives on comparable projects.",
        "Builtraa does not direct construction means, methods, sequences, or site safety, and does not guarantee any budget, schedule, sale price, or other outcome.",
        "Where a Builtraa affiliate may bid or perform construction work on the Project, Builtraa will disclose that interest in writing before you commit and will offer independent third-party review.",
      ],
      bullets: OWNERS_REP_DISCLOSURES,
    },
    {
      id: "term",
      title: "7. Term & Termination",
      body: [
        "This Agreement begins on the date of signature and continues through Project closeout unless terminated earlier.",
        "Either party may terminate the engagement on thirty (30) days' written notice.",
        "On termination, fees earned through the termination date remain payable. Mobilization and onboarding fees are non-refundable.",
      ],
    },
    {
      id: "acknowledgement",
      title: "8. Acknowledgements & Signature",
      body: [
        "By initialing each section above and signing below, you acknowledge that you have read the entire Agreement, that you understand the scope of services and the fee and payment terms, and that you are authorized to bind the Owner.",
        `You authorize Builtraa to invoice ${money(quote.dueAtSigning)} at signing and ${money(quote.monthly)} monthly for ${quote.installments} months thereafter, subject to true-up as described in Section 3.`,
        "Your typed name, initials, drawn signature, timestamp and IP address are recorded as your electronic signature and have the same legal effect as a handwritten signature.",
      ],
    },
  ];
}
