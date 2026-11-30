import { jsPDF } from "jspdf";
import {
  loadBuildOsLogo,
  downloadAndReturnPdfBlob,
  createBrandedPdf,
} from "@/lib/pdf-brand-template";
import type { AgreementSection } from "@/lib/owners-rep-agreement";

export type SignedData = {
  name: string;
  initials: string;
  signatureDataUrl: string;
  signedAt: string;
};

export type AgreementQuoteSummary = {
  tier: { tierLabel: string; name: string; pct: number };
  fee: number;
  mobilization: number;
  onboarding: number;
  monthly: number;
  installments: number;
  constructionCost: number;
  minimumApplied?: boolean;
};

/**
 * A single row in the Exhibit A — Scope of Work & Project List table.
 * Pass an array of these via options.projects when generating the PDF
 * so each client sees their own projects instead of hardcoded data.
 */
export type ExhibitAProject = {
  /** Row number ("1", "2", etc.) */
  num: string;
  /** Short project name, e.g. first part of address */
  project: string;
  /** Full address + APN if available */
  address: string;
  /** Current stage / lifecycle, e.g. "Framing", "Permitting" */
  stage: string;
  /** Construction cost string, e.g. "$336,178" or "TBD — per audit" */
  cost: string;
  /** Selected tier label, e.g. "Tier 2 (2.0%)" */
  tier: string;
};

// Official Builtraa Colors
const COLOR_NAVY: [number, number, number] = [23, 35, 56];         // #172338 Dark Navy Banner
const COLOR_BLUE: [number, number, number] = [30, 99, 214];        // #1e63d6 Royal Accent Blue
const COLOR_BLUE_LIGHT: [number, number, number] = [175, 195, 225];// #afc3e1 Subtitle Blue
const COLOR_INK: [number, number, number] = [30, 35, 45];          // #1e232d Primary Text
const COLOR_MUTED: [number, number, number] = [105, 115, 130];     // #697382 Secondary Text
const COLOR_RULE: [number, number, number] = [215, 222, 232];      // #d7deea Border / Rules
const COLOR_BOX_BG: [number, number, number] = [246, 248, 252];    // #f6f8fc Callout Background
const COLOR_WHITE: [number, number, number] = [255, 255, 255];

/**
 * Generates the official Builtraa Owner's Representative Proposal & Services Agreement PDF.
 * Formats the exact 5-page document layout:
 * - Page 1: Proposal & Cover Letter
 * - Page 2: Choose Your Engagement (3 Tiers Comparison + Payment Schedule)
 * - Page 3: Agreement Terms (Sections 1-5)
 * - Page 4: Agreement Terms (Sections 5 cont. - 12)
 * - Page 5: Agreement Terms (Sections 13-14) + Execution Signature Block
 */
export async function buildOwnersRepAgreementPdf(
  _sections?: AgreementSection[],
  _quote?: AgreementQuoteSummary | null,
  propertyAddress?: string | null,
  signed?: SignedData | null,
  options?: {
    clientName?: string | null;
    companyName?: string | null;
    /** Dynamic project rows for Exhibit A. If omitted, a blank placeholder row is shown. */
    projects?: ExhibitAProject[];
  },
): Promise<{
  doc: jsPDF;
  download: (filename?: string) => Blob;
  getBlob: () => Blob;
}> {
  const doc = await createBrandedPdf({ unit: "pt", format: "letter" });
  const pageW = doc.internal.pageSize.getWidth(); // 612
  const margin = 44;
  const contentW = pageW - margin * 2; // 524

  const clientName = options?.clientName || signed?.name || "Kevin";
  const ownerEntity = options?.companyName || "Voyager Investments / Limitless Capital";
  const logo = await loadBuildOsLogo();

  // Helper: Draw Top Navy Banner
  const drawNavyBanner = (title: string, subtitle: string, yPos: number) => {
    doc.setFillColor(...COLOR_NAVY);
    doc.rect(margin, yPos, contentW, 34, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(...COLOR_WHITE);
    doc.text(title, margin + 12, yPos + 15);

    doc.setFont("helvetica", "italic");
    doc.setFontSize(7.5);
    doc.setTextColor(...COLOR_BLUE_LIGHT);
    doc.text(subtitle, margin + 12, yPos + 26.5);
  };

  // Helper: Draw Standard Running Footer
  const drawRunningFooter = () => {
    doc.setDrawColor(...COLOR_RULE);
    doc.setLineWidth(0.5);
    doc.line(margin, 744, pageW - margin, 744);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...COLOR_MUTED);
    doc.text("Builtraa, LLC • Owner's Representative Services Agreement", pageW / 2, 755, { align: "center" });
  };

  // Helper: Wrap and render paragraph
  const renderParagraph = (
    text: string,
    x: number,
    y: number,
    w: number,
    fontSize = 7.4,
    lineHeight = 10.2,
    fontStyle: "normal" | "bold" | "italic" = "normal",
    color: [number, number, number] = COLOR_INK,
  ): number => {
    doc.setFont("helvetica", fontStyle);
    doc.setFontSize(fontSize);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(text, w) as string[];
    for (let i = 0; i < lines.length; i++) {
      doc.text(lines[i], x, y + i * lineHeight);
    }
    return y + lines.length * lineHeight;
  };

  // Helper: Render bullet item with bold prefix
  const renderBullet = (
    boldPrefix: string,
    normalText: string,
    x: number,
    y: number,
    w: number,
    fontSize = 7.3,
    lineHeight = 9.8,
    bulletColor: [number, number, number] = COLOR_BLUE,
  ): number => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(fontSize);
    doc.setTextColor(...bulletColor);
    doc.text("•", x, y);

    const bulletIndent = 8;
    const fullText = boldPrefix ? `${boldPrefix} ${normalText}` : normalText;
    const lines = doc.splitTextToSize(fullText, w - bulletIndent) as string[];

    for (let i = 0; i < lines.length; i++) {
      const lineY = y + i * lineHeight;
      if (i === 0 && boldPrefix) {
        doc.setFont("helvetica", "bold");
        doc.setTextColor(...COLOR_INK);
        doc.text(boldPrefix, x + bulletIndent, lineY);

        const boldW = doc.getTextWidth(boldPrefix + " ");
        const remaining = lines[0].slice(boldPrefix.length).trim();
        doc.setFont("helvetica", "normal");
        doc.setTextColor(...COLOR_INK);
        doc.text(remaining, x + bulletIndent + boldW, lineY);
      } else {
        doc.setFont("helvetica", "normal");
        doc.setTextColor(...COLOR_INK);
        doc.text(lines[i], x + bulletIndent, lineY);
      }
    }
    return y + lines.length * lineHeight;
  };

  /* ==========================================================================
     PAGE 1: OWNER'S REPRESENTATIVE — PROPOSAL & AGREEMENT (Cover / Intro)
     ========================================================================== */

  // 1. Logo Top Left
  if (logo) {
    try {
      doc.addImage(logo, "PNG", margin, 36, 105, 26);
    } catch {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(16);
      doc.setTextColor(...COLOR_NAVY);
      doc.text("Builtraa", margin, 54);
    }
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(...COLOR_NAVY);
    doc.text("Builtraa", margin, 54);
  }

  // Thin separator under logo
  doc.setDrawColor(...COLOR_RULE);
  doc.setLineWidth(0.75);
  doc.line(margin, 68, pageW - margin, 68);

  // Top Navy Banner
  drawNavyBanner("OWNER'S REPRESENTATIVE — PROPOSAL & AGREEMENT", "Choose your engagement level — the agreement follows.", 74);

  // Salutation
  let p1Y = 124;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.setTextColor(...COLOR_NAVY);
  doc.text(`Dear ${clientName},`, margin, p1Y);

  p1Y += 14;
  p1Y = renderParagraph(
    "Thank you for the opportunity to serve as your Owner's Representative across your portfolio. Our role is simple to describe and valuable in practice: we are your independent advocate on every project — expert owner's-rep consultants who track the work, protect your budget and schedule, and give your general contractor a full team to draw on. We've built our own homes for years, and we bring that hands-on experience to overseeing yours.",
    margin,
    p1Y,
    contentW,
    7.8,
    11,
  );

  p1Y += 8;
  p1Y = renderParagraph(
    "This document does two things. First, it lays out three engagement tiers so you can choose the level of support that fits each project — from independent oversight to full delivery management. Second, the pages that follow are the services agreement itself, so once you select a tier we're ready to move.",
    margin,
    p1Y,
    contentW,
    7.8,
    11,
  );

  p1Y += 12;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("HOW THIS WORKS", margin, p1Y);

  p1Y += 12;
  p1Y = renderBullet(
    "Pick a tier —",
    "Oversight, Owner's Rep, or Full Delivery. You can set a different tier per project.",
    margin + 4,
    p1Y,
    contentW - 4,
    7.8,
    11,
  );

  p1Y += 4;
  p1Y = renderBullet(
    "Review the agreement —",
    "the terms that follow apply to whichever tier you select.",
    margin + 4,
    p1Y,
    contentW - 4,
    7.8,
    11,
  );

  p1Y += 4;
  p1Y = renderBullet(
    "Sign & mark your selection",
    "in Exhibit B, and we schedule a short kickoff.",
    margin + 4,
    p1Y,
    contentW - 4,
    7.8,
    11,
  );

  p1Y += 12;
  p1Y = renderParagraph(
    "A detailed, project-specific Scope of Work will be attached as Exhibit A once we complete the audit and delivery playbook for your projects. Until then, the scope of each tier below governs.",
    margin,
    p1Y,
    contentW,
    7.8,
    11,
  );

  p1Y += 8;
  p1Y = renderParagraph(
    "We're glad to be on your team, and we're looking forward to getting your projects to the finish line — built, on budget, and on schedule.",
    margin,
    p1Y,
    contentW,
    7.8,
    11,
  );

  p1Y += 16;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...COLOR_INK);
  doc.text("Warmly,", margin, p1Y);

  p1Y += 18;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...COLOR_NAVY);
  doc.text("Angelica Garzon", margin, p1Y);

  p1Y += 11;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...COLOR_MUTED);
  doc.text("Co-Founder, Builtraa", margin, p1Y);

  p1Y += 10;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.8);
  doc.setTextColor(...COLOR_MUTED);
  doc.text("(689) 254-2553 • angelica@builtraadev.com • 200 S Orange Ave, Suite 1000, Orlando, FL 32801", margin, p1Y);

  drawRunningFooter();

  /* ==========================================================================
     PAGE 2: CHOOSE YOUR ENGAGEMENT (3 Tiers Table & Payment Callout)
     ========================================================================== */
  doc.addPage();

  drawNavyBanner("CHOOSE YOUR ENGAGEMENT", "Three tiers • one platform • pick the level of support each project needs.", 44);

  let p2Y = 94;
  p2Y = renderParagraph(
    "Every tier is delivered on the Builtraa platform with your own access throughout, and every tier gives you an independent read on your projects — separate from your GC's own numbers. The difference is how much your team leans on ours.",
    margin,
    p2Y,
    contentW,
    7.8,
    10.8,
  );

  // 3-Column Tier Grid
  const colGap = 9;
  const colW = (contentW - colGap * 2) / 3; // 168.6
  const gridY = 124;
  const cardH = 302;
  const headerH = 48;

  const tiersData = [
    {
      tierHeader: "TIER 1 • OVERSIGHT",
      pct: "1.5%",
      sub: "of construction cost (cost-to-complete)",
      recommended: false,
      lead: "Your independent read on every project — we track in parallel with your GC and flag problems early. You and your GC keep full control of execution.",
      sectionTitle: "WHAT'S INCLUDED",
      bullets: [
        "Independent budget tracking (committed vs. actual vs. remaining)",
        "Independent schedule & draw tracking",
        "Inspection & milestone monitoring",
        "Early-warning variance escalation — what we see, why, what we'd change",
        "Weekly status updates + Monthly Owner's Report",
        "Builtraa platform access — one source of truth",
      ],
      engagement: "Parallel tracking — we report, you & your GC act",
    },
    {
      tierHeader: "TIER 2 • OWNER'S REP",
      pct: "2.0%",
      sub: "of construction cost (cost-to-complete)",
      recommended: true,
      lead: "Everything in Oversight, plus a full delivery team your GC can tap on demand — permits, scheduling, and draws handled on request.",
      sectionTitle: "OVERSIGHT, PLUS",
      bullets: [
        "Permit & inspection coordination (on request)",
        "Subcontractor & vendor scheduling (on request)",
        "Material-purchase coordination",
        "Draw preparation & requests",
        "Liaison across GC, trades, vendors & owner",
        "Bi-weekly owner meetings",
      ],
      engagement: "On-request execution + parallel tracking",
    },
    {
      tierHeader: "TIER 3 • FULL DELIVERY",
      pct: "3.0%",
      sub: "of construction cost (cost-to-complete)",
      recommended: false,
      lead: "We run the day-to-day owner's-rep function across all three teams — proactively, not just on request — with a dedicated priority team.",
      sectionTitle: "OWNER'S REP, PLUS",
      bullets: [
        "Proactive day-to-day project management",
        "Full construction-finance management (invoice intake, reconciliation, draws)",
        "Document control — RFI / change-order logs, punch list, closeout & warranty",
        "Dedicated priority team & response",
        "Weekly owner meetings + enhanced reporting",
      ],
      engagement: "Active management across all functions",
    },
  ];

  for (let idx = 0; idx < tiersData.length; idx++) {
    const t = tiersData[idx];
    const colX = margin + idx * (colW + colGap);

    // Header Background
    if (t.recommended) {
      doc.setFillColor(...COLOR_BLUE);
    } else {
      doc.setFillColor(...COLOR_NAVY);
    }
    doc.rect(colX, gridY, colW, headerH, "F");

    // Header Content
    let textY = gridY + 11;
    if (t.recommended) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(5.5);
      doc.setTextColor(...COLOR_WHITE);
      doc.text("★ RECOMMENDED", colX + colW / 2, textY, { align: "center" });
      textY += 9;
    } else {
      textY += 3;
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(...COLOR_WHITE);
    doc.text(t.tierHeader, colX + colW / 2, textY, { align: "center" });

    textY += 13;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14.5);
    doc.setTextColor(...COLOR_WHITE);
    doc.text(t.pct, colX + colW / 2, textY, { align: "center" });

    textY += 8.5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.8);
    doc.setTextColor(t.recommended ? 220 : 175, t.recommended ? 235 : 195, 255);
    doc.text(t.sub, colX + colW / 2, textY, { align: "center" });

    // Card Body Border & Fill
    doc.setFillColor(...COLOR_WHITE);
    doc.setDrawColor(...(t.recommended ? COLOR_BLUE : COLOR_RULE));
    doc.setLineWidth(t.recommended ? 1 : 0.75);
    doc.rect(colX, gridY + headerH, colW, cardH - headerH, "FD");

    // Card Body Content
    let bodyY = gridY + headerH + 9;
    const bodyMargin = 8;
    const innerW = colW - bodyMargin * 2;

    bodyY = renderParagraph(t.lead, colX + bodyMargin, bodyY, innerW, 6.5, 8.5, "normal", COLOR_INK);

    bodyY += 7;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.2);
    doc.setTextColor(...(t.recommended ? COLOR_BLUE : COLOR_NAVY));
    doc.text(t.sectionTitle, colX + bodyMargin, bodyY);

    bodyY += 8;
    for (const b of t.bullets) {
      bodyY = renderBullet("", b, colX + bodyMargin, bodyY, innerW, 6.1, 7.8, COLOR_BLUE);
      bodyY += 2;
    }

    // Engagement footer at bottom of card
    const engageY = gridY + cardH - 14;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(5.8);
    doc.setTextColor(...COLOR_NAVY);
    doc.text("Engagement: ", colX + bodyMargin, engageY);
    const engageW = doc.getTextWidth("Engagement: ");
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...COLOR_MUTED);
    const engageLines = doc.splitTextToSize(t.engagement, innerW - engageW) as string[];
    doc.text(engageLines[0] || "", colX + bodyMargin + engageW, engageY);
  }

  // Bottom Payment Callout Box
  const payBoxY = gridY + cardH + 14;
  const payBoxH = 68;
  doc.setFillColor(...COLOR_BOX_BG);
  doc.setDrawColor(...COLOR_RULE);
  doc.setLineWidth(0.75);
  doc.rect(margin, payBoxY, contentW, payBoxH, "FD");

  const payText =
    "Payment — all tiers: 25% mobilization fee, plus a one-time $2,500 onboarding/cleanup fee, due at signing (project audit, records reconstruction, setup & onboarding). The remaining 75% is billed in equal monthly installments amortized over ten (10) months. A project fee minimum of $10,000 applies — $12,000 if a project's active engagement runs beyond ten (10) months. The fee is charged whether or not your GC uses our team — the independent tracking and the team's availability is the service.";

  let payContentY = payBoxY + 12;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(...COLOR_INK);
  doc.text("Payment — all tiers:", margin + 10, payContentY);
  const payPrefixW = doc.getTextWidth("Payment — all tiers: ");

  const remainingPayText = payText.replace(/^Payment — all tiers:\s*/, "");
  const payLines = doc.splitTextToSize(remainingPayText, contentW - 20 - payPrefixW) as string[];
  doc.setFont("helvetica", "normal");
  doc.text(payLines[0], margin + 10 + payPrefixW, payContentY);

  const subsequentPayLines = doc.splitTextToSize(
    remainingPayText.slice(payLines[0].length).trim(),
    contentW - 20,
  ) as string[];
  for (let i = 0; i < subsequentPayLines.length; i++) {
    doc.text(subsequentPayLines[i], margin + 10, payContentY + (i + 1) * 9.8);
  }

  drawRunningFooter();

  /* ==========================================================================
     PAGE 3: OWNER'S REPRESENTATIVE SERVICES AGREEMENT (Terms 1 to 5)
     ========================================================================== */
  doc.addPage();

  drawNavyBanner("OWNER'S REPRESENTATIVE SERVICES AGREEMENT", "The terms below govern the tier you select in Exhibit B.", 44);

  let p3Y = 96;

  // 1. Parties & Effective Date
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("1.  Parties & Effective Date", margin, p3Y);

  p3Y += 12;
  p3Y = renderParagraph(
    `This Owner's Representative Services Agreement (the "Agreement") is entered into as of ___________, 2026 (the "Effective Date") between Builtraa, LLC, a Florida limited liability company ("Owner's Representative," "we," or "Builtraa"), and ${ownerEntity} and their applicable project-owning entities (collectively, "Owner," "you"), acting by and through their authorized representative, ${clientName} ___________.`,
    margin,
    p3Y,
    contentW,
    7.4,
    10.2,
  );

  // 2. Engagement & Independent Role
  p3Y += 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("2.  Engagement & Independent Role", margin, p3Y);

  p3Y += 12;
  p3Y = renderParagraph(
    'Owner engages Builtraa as its independent Owner\'s Representative for the project(s) listed in Exhibit A, as amended from time to time by mutual written agreement. We are independent owner\'s-rep consultants — builders in our own right — not the project\'s general contractor. We do not hold the build, direct means and methods, or replace the general contractor ("GC"). Our loyalty runs to the Owner. Our role is to track the work independently, protect the Owner\'s budget and schedule, and — where the selected tier provides — make a delivery team available to the GC.',
    margin,
    p3Y,
    contentW,
    7.4,
    10.2,
  );

  // 3. Selected Service Tier
  p3Y += 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("3.  Selected Service Tier", margin, p3Y);

  p3Y += 12;
  p3Y = renderParagraph(
    'Owner selects one service tier per project from the three tiers described in the "Choose Your Engagement" schedule of this document and recorded in Exhibit B. The selected tier defines the scope of services and the applicable fee for that project. Different projects may carry different tiers. Absent a project-specific selection, Tier 2 (Owner\'s Rep) applies.',
    margin,
    p3Y,
    contentW,
    7.4,
    10.2,
  );

  // 4. Scope of Services
  p3Y += 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("4.  Scope of Services", margin, p3Y);

  p3Y += 12;
  p3Y = renderParagraph(
    "For each project, Builtraa will provide the services described in the selected tier, delivered by our in-house team across three functions — Permit & Inspection, Project Management & Coordination, and Construction Finance — on the Builtraa platform. A detailed, project-specific Scope of Work will be attached as Exhibit A following Builtraa's audit and delivery-playbook for the Owner's projects; until Exhibit A is attached, the selected tier's scope in this document governs.",
    margin,
    p3Y,
    contentW,
    7.4,
    10.2,
  );

  p3Y += 7;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.8);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("TWO MODES OF ENGAGEMENT (TIERS 2 & 3)", margin, p3Y);

  p3Y += 10;
  p3Y = renderBullet(
    "Utilized (on request).",
    "The GC asks us in advance to perform a service — schedule a sub, call an inspection, coordinate a material order, prepare a draw — and our team executes and logs it in Builtraa. Requests must come in advance; we do not assume authority we weren't given.",
    margin + 4,
    p3Y,
    contentW - 4,
    7.2,
    9.8,
  );

  p3Y += 4;
  p3Y = renderBullet(
    "Parallel.",
    "We track budget, schedule, draws, and progress independently and report gaps to the Owner — what we see, why it's happening, and what we'd change. The Owner decides whether to act.",
    margin + 4,
    p3Y,
    contentW - 4,
    7.2,
    9.8,
  );

  p3Y += 4;
  doc.setFont("helvetica", "italic");
  doc.setFontSize(6.8);
  doc.setTextColor(...COLOR_MUTED);
  p3Y = renderParagraph(
    "Tier 1 (Oversight) is delivered in Parallel mode only. The fee and our independent tracking obligation are identical regardless of how often the team is utilized.",
    margin,
    p3Y,
    contentW,
    6.8,
    9,
    "italic",
    COLOR_MUTED,
  );

  // 5. Fees & Payment
  p3Y += 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("5.  Fees & Payment", margin, p3Y);

  p3Y += 12;
  p3Y = renderParagraph(
    "The fee for each project equals the tier percentage selected for that project applied to the project's construction cost (hard + soft, excluding land), on the cost-to-complete / go-forward scope, as set out in Exhibit B. Fees are billed as follows:",
    margin,
    p3Y,
    contentW,
    7.4,
    10.2,
  );

  p3Y += 5;
  p3Y = renderBullet(
    "Mobilization — 25%.",
    "Due at signing, together with the one-time $2,500 fee below, covering the project audit, Builtraa setup, and onboarding.",
    margin + 4,
    p3Y,
    contentW - 4,
    7.2,
    9.8,
  );

  p3Y += 4;
  p3Y = renderBullet(
    "One-time onboarding / cleanup fee — $2,500.",
    "A single fee across the portfolio, billed once at signing, covering the initial audit, reconciliation, and reconstruction of project records required to bring the projects onto the Builtraa platform.",
    margin + 4,
    p3Y,
    contentW - 4,
    7.2,
    9.8,
  );

  p3Y += 4;
  p3Y = renderBullet(
    "Balance — 75%.",
    "Billed in equal monthly installments amortized over ten (10) months.",
    margin + 4,
    p3Y,
    contentW - 4,
    7.2,
    9.8,
  );

  drawRunningFooter();

  /* ==========================================================================
     PAGE 4: AGREEMENT TERMS CONTINUED (Sections 5 cont. through 12)
     ========================================================================== */
  doc.addPage();

  let p4Y = 46;

  // Section 5 cont.
  p4Y = renderBullet(
    "Minimum project fee.",
    "The fee for any project is subject to a minimum of $10,000. If a project's active engagement runs beyond ten (10) months, the minimum fee for that project is $12,000.",
    margin + 4,
    p4Y,
    contentW - 4,
    7.2,
    9.8,
  );

  p4Y += 5;
  p4Y = renderParagraph(
    "Where the construction cost / cost-to-complete changes materially, the fee is trued up on the same percentage basis, subject to the minimums above. Fees may be funded through a project-management line item in the Owner's project financing. Invoices are due within fifteen (15) days of receipt.",
    margin,
    p4Y,
    contentW,
    7.4,
    10.2,
  );

  // 6. Term & Termination
  p4Y += 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("6.  Term & Termination", margin, p4Y);

  p4Y += 12;
  p4Y = renderParagraph(
    "This Agreement begins on the Effective Date and continues per project until closeout, unless terminated earlier. Either party may terminate a project engagement on thirty (30) days' written notice. On termination, the mobilization fee and the one-time onboarding/cleanup fee are non-refundable and Owner pays for monthly service rendered through the termination date; Builtraa delivers the project record and hands off cleanly.",
    margin,
    p4Y,
    contentW,
    7.4,
    10.2,
  );

  // 7. Builtraa Platform & Access
  p4Y += 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("7.  Builtraa Platform & Access", margin, p4Y);

  p4Y += 12;
  p4Y = renderParagraph(
    "Services are delivered on the Builtraa platform, which is the single source of record for each project — no side spreadsheets serve as the record. Owner receives its own login with access to documents, budgets, schedule, draws, and reporting throughout the engagement. Owner is responsible for granting Builtraa and the GC the portal, information, and permitting access needed to perform.",
    margin,
    p4Y,
    contentW,
    7.4,
    10.2,
  );

  // 8. Reporting & Cadence
  p4Y += 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("8.  Reporting & Cadence", margin, p4Y);

  p4Y += 12;
  p4Y = renderBullet(
    "Weekly status updates —",
    "budget, schedule, and inspection status pushed through Builtraa.",
    margin + 4,
    p4Y,
    contentW - 4,
    7.2,
    9.8,
  );

  p4Y += 3;
  p4Y = renderBullet(
    "Owner meetings —",
    "bi-weekly for Tier 2; weekly for Tier 3 (virtual, 60 minutes or less).",
    margin + 4,
    p4Y,
    contentW - 4,
    7.2,
    9.8,
  );

  p4Y += 3;
  p4Y = renderBullet(
    "Monthly Owner's Report —",
    "budget, schedule, draws, changes, risks, and recommended actions in one place.",
    margin + 4,
    p4Y,
    contentW - 4,
    7.2,
    9.8,
  );

  p4Y += 3;
  p4Y = renderBullet(
    "Escalation —",
    "material risks (overrun trending above 5%, stop-work, lender or inspection issue, safety event) are escalated the same day; we flag budget or schedule risk the week we see it, never in the monthly report first.",
    margin + 4,
    p4Y,
    contentW - 4,
    7.2,
    9.8,
  );

  // 9. Independence & Conflict of Interest
  p4Y += 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("9.  Independence & Conflict of Interest", margin, p4Y);

  p4Y += 12;
  p4Y = renderParagraph(
    "Our owner's-rep loyalty runs to the Owner. Where a Builtraa affiliate — including Hivesta Construction — may bid or perform construction on a project, we will disclose that interest in writing before the Owner commits, allow the Owner to seek independent bids, and disclose the limits on our cost-review of that affiliate's scope, offering independent third-party review. We will never soften a variance flag or change-order review to protect an affiliate's margin — that independence is what makes our owner's-rep role credible.",
    margin,
    p4Y,
    contentW,
    7.4,
    10.2,
  );

  // 10. Standard of Care; Limitations of Role
  p4Y += 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("10.  Standard of Care; Limitations of Role", margin, p4Y);

  p4Y += 12;
  p4Y = renderParagraph(
    "Builtraa will perform its services with the reasonable skill and care customary for owner's representatives. Builtraa is not the GC, architect, or engineer; does not direct construction means, methods, or site safety; and does not guarantee the GC's performance, the accuracy of third-party information, or any particular budget, schedule, or sale/refinance outcome. Final approvals and decisions rest with the Owner; building the project, and contracting with and paying the GC, subs, and vendors, rest with the Owner and its GC.",
    margin,
    p4Y,
    contentW,
    7.4,
    10.2,
  );

  // 11. Insurance
  p4Y += 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("11.  Insurance", margin, p4Y);

  p4Y += 12;
  p4Y = renderParagraph(
    "Builtraa maintains commercial general liability and professional liability (E&O) coverage appropriate to its consulting role and will furnish certificates on request. Construction-related coverage — including builder's risk and the GC's general liability — is carried by the GC, which will name Builtraa as an additional insured where applicable. Builtraa does not carry, and its fee does not price, construction risk.",
    margin,
    p4Y,
    contentW,
    7.4,
    10.2,
  );

  // 12. Confidentiality
  p4Y += 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("12.  Confidentiality", margin, p4Y);

  p4Y += 12;
  p4Y = renderParagraph(
    "Each party will keep the other's non-public information confidential and use it only to perform under this Agreement. Project data belongs to the Owner; Builtraa may retain the project record as needed for its files and use de-identified operational data to improve the Builtraa platform.",
    margin,
    p4Y,
    contentW,
    7.4,
    10.2,
  );

  drawRunningFooter();

  /* ==========================================================================
     PAGE 5: AGREEMENT TERMS (Sections 13-14) & EXECUTION / SIGNATURES
     ========================================================================== */
  doc.addPage();

  let p5Y = 46;

  // 13. Limitation of Liability
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("13.  Limitation of Liability", margin, p5Y);

  p5Y += 12;
  p5Y = renderParagraph(
    "To the maximum extent permitted by law, neither party is liable for indirect, incidental, or consequential damages, and Builtraa's aggregate liability under a project engagement will not exceed the fees paid to Builtraa for that project. Nothing limits liability for fraud, willful misconduct, or gross negligence.",
    margin,
    p5Y,
    contentW,
    7.4,
    10.2,
  );

  // 14. General
  p5Y += 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("14.  General", margin, p5Y);

  p5Y += 12;
  p5Y = renderParagraph(
    "This Agreement is governed by the laws of the State of Florida. It, together with its Exhibits, is the entire agreement between the parties on this subject and supersedes prior proposals and the prior owner's-rep overview. It may be amended only in a writing signed by both parties, may be signed in counterparts (including electronically), and neither party may assign it without the other's consent, except to an affiliate or successor. This Agreement is a template for the parties' review and does not constitute legal advice to the Owner.",
    margin,
    p5Y,
    contentW,
    7.4,
    10.2,
  );

  // Agreed and accepted
  p5Y += 18;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...COLOR_NAVY);
  doc.text("Agreed and accepted:", margin, p5Y);

  // Signature Block Box
  p5Y += 10;
  const sigBoxH = 132;
  const sigBoxW = contentW;
  doc.setFillColor(...COLOR_WHITE);
  doc.setDrawColor(...COLOR_RULE);
  doc.setLineWidth(0.75);
  doc.rect(margin, p5Y, sigBoxW, sigBoxH, "FD");

  // Vertical divider between parties
  const halfW = sigBoxW / 2;
  doc.line(margin + halfW, p5Y, margin + halfW, p5Y + sigBoxH);

  // Left Column: OWNER'S REPRESENTATIVE (Builtraa)
  const leftX = margin + 12;
  let leftY = p5Y + 14;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.8);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("OWNER'S REPRESENTATIVE", leftX, leftY);

  leftY += 11;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...COLOR_NAVY);
  doc.text("Builtraa, LLC", leftX, leftY);

  const sigLineW = halfW - 24;
  // Signature line 1
  leftY += 32;
  doc.setDrawColor(...COLOR_RULE);
  doc.setLineWidth(0.5);
  doc.line(leftX, leftY, leftX + sigLineW, leftY);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  doc.setTextColor(...COLOR_MUTED);
  doc.text("Signature", leftX, leftY + 8);

  // Name / Title line
  leftY += 28;
  doc.line(leftX, leftY, leftX + sigLineW, leftY);
  doc.text("Name / Title", leftX, leftY + 8);

  // Date line
  leftY += 28;
  doc.line(leftX, leftY, leftX + sigLineW, leftY);
  doc.text("Date", leftX, leftY + 8);

  // Right Column: OWNER
  const rightX = margin + halfW + 12;
  let rightY = p5Y + 14;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.8);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("OWNER", rightX, rightY);

  rightY += 11;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...COLOR_NAVY);
  doc.text(ownerEntity, rightX, rightY);

  // Signature line 1
  rightY += 32;
  doc.setDrawColor(...COLOR_RULE);
  doc.setLineWidth(0.5);
  doc.line(rightX, rightY, rightX + sigLineW, rightY);

  // If electronically signed, render signature image
  if (signed?.signatureDataUrl && signed.signatureDataUrl.startsWith("data:image/")) {
    try {
      doc.addImage(signed.signatureDataUrl, "PNG", rightX, rightY - 26, 120, 24);
    } catch {
      // ignore
    }
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  doc.setTextColor(...COLOR_MUTED);
  doc.text("Signature", rightX, rightY + 8);

  // Name / Title line
  rightY += 28;
  doc.line(rightX, rightY, rightX + sigLineW, rightY);
  if (signed?.name) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...COLOR_INK);
    doc.text(signed.name, rightX, rightY - 3);
  }
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  doc.setTextColor(...COLOR_MUTED);
  doc.text(`Name / Title (${clientName} ____________)`, rightX, rightY + 8);

  // Date line
  rightY += 28;
  doc.line(rightX, rightY, rightX + sigLineW, rightY);
  if (signed?.signedAt) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...COLOR_INK);
    const signedDateStr = String(signed.signedAt).slice(0, 10);
    doc.text(
      new Date(`${signedDateStr}T12:00:00Z`).toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }),
      rightX,
      rightY - 3,
    );
  }
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  doc.setTextColor(...COLOR_MUTED);
  doc.text("Date", rightX, rightY + 8);

  drawRunningFooter();

  /* ==========================================================================
     PAGE 6: EXHIBIT A — SCOPE OF WORK & PROJECT LIST
     ========================================================================== */
  doc.addPage();

  drawNavyBanner(
    "EXHIBIT A — SCOPE OF WORK & PROJECT LIST",
    "To be attached following the project audit and delivery playbook.",
    44,
  );

  let p6Y = 94;
  p6Y = renderParagraph(
    "A detailed, project-specific Scope of Work is forthcoming and will be attached as this Exhibit A once Builtraa completes the audit report and delivery playbook for the Owner's projects. It will set out, per project, the specific tasks, deliverables, milestones, and responsibilities within the selected tier.",
    margin,
    p6Y,
    contentW,
    7.5,
    10.5,
  );

  p6Y += 8;
  p6Y = renderParagraph(
    'Until Exhibit A is attached and signed, the scope of the tier selected in Exhibit B — as described in the "Choose Your Engagement" schedule of this Agreement — governs the services for each project.',
    margin,
    p6Y,
    contentW,
    7.5,
    10.5,
  );

  p6Y += 12;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("PROJECTS COVERED (TO BE COMPLETED)", margin, p6Y);

  p6Y += 10;

  // Exhibit A Table Columns
  const cols = [
    { label: "#", w: 24, align: "center" as const },
    { label: "Project", w: 108, align: "left" as const },
    { label: "Address / APN", w: 148, align: "left" as const },
    { label: "Stage", w: 74, align: "left" as const },
    { label: "Construction\nCost (CTC)", w: 86, align: "left" as const },
    { label: "Selected Tier", w: 84, align: "left" as const },
  ];

  // Exhibit A project rows — populated dynamically from the caller (options.projects).
  // Falls back to propertyAddress, quote context, or client company rather than blank TBDs.
  const tierLabel = _quote
    ? `${_quote.tier.tierLabel} (${(_quote.tier.pct < 1 ? (_quote.tier.pct * 100).toFixed(1) : _quote.tier.pct)}%)`
    : "Tier 2 (2.0%)";

  const fallbackCost = _quote?.constructionCost && _quote.constructionCost > 0
    ? `$${Math.round(_quote.constructionCost).toLocaleString("en-US")}`
    : "$500,000 (Target Budget)";

  const fallbackProjectName = propertyAddress
    ? propertyAddress.split(",")[0]?.trim()
    : options?.companyName || options?.clientName || "Primary Project Portfolio";

  const fallbackAddress = propertyAddress || "Address to be scheduled upon engagement";

  const tableRows: ExhibitAProject[] =
    options?.projects && options.projects.length > 0
      ? options.projects
      : [
          {
            num: "1",
            project: fallbackProjectName,
            address: fallbackAddress,
            stage: "Underwriting / In Progress",
            cost: fallbackCost,
            tier: tierLabel,
          },
        ];

  // Draw Table Header
  const tableHeaderH = 22;
  doc.setFillColor(...COLOR_NAVY);
  doc.rect(margin, p6Y, contentW, tableHeaderH, "F");

  let colX = margin;
  for (const c of cols) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(...COLOR_WHITE);
    const lines = c.label.split("\n");
    if (lines.length === 1) {
      if (c.align === "center") {
        doc.text(lines[0], colX + c.w / 2, p6Y + 13, { align: "center" });
      } else {
        doc.text(lines[0], colX + 5, p6Y + 13);
      }
    } else {
      for (let li = 0; li < lines.length; li++) {
        doc.text(lines[li], colX + 5, p6Y + 9 + li * 8);
      }
    }
    colX += c.w;
  }

  p6Y += tableHeaderH;

  // Draw Table Rows
  for (const r of tableRows) {
    const rowH = 24;
    doc.setFillColor(...COLOR_WHITE);
    doc.setDrawColor(...COLOR_RULE);
    doc.setLineWidth(0.5);
    doc.rect(margin, p6Y, contentW, rowH, "FD");

    // vertical borders
    let curX = margin;
    for (const c of cols) {
      doc.line(curX, p6Y, curX, p6Y + rowH);
      curX += c.w;
    }
    doc.line(margin + contentW, p6Y, margin + contentW, p6Y + rowH);

    // cell texts
    // Col 0: #
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.8);
    doc.setTextColor(...COLOR_INK);
    doc.text(r.num, margin + cols[0].w / 2, p6Y + 14, { align: "center" });

    // Col 1: Project
    doc.setFont("helvetica", "bold");
    doc.text(r.project, margin + cols[0].w + 5, p6Y + 14);

    // Col 2: Address
    doc.setFont("helvetica", "normal");
    const addrLines = doc.splitTextToSize(r.address, cols[2].w - 8) as string[];
    for (let i = 0; i < Math.min(addrLines.length, 2); i++) {
      doc.text(addrLines[i], margin + cols[0].w + cols[1].w + 5, p6Y + (addrLines.length > 1 ? 10 + i * 8.5 : 14));
    }

    // Col 3: Stage
    const stageLines = doc.splitTextToSize(r.stage, cols[3].w - 8) as string[];
    for (let i = 0; i < Math.min(stageLines.length, 2); i++) {
      doc.text(stageLines[i], margin + cols[0].w + cols[1].w + cols[2].w + 5, p6Y + (stageLines.length > 1 ? 10 + i * 8.5 : 14));
    }

    // Col 4: Construction Cost
    doc.text(r.cost, margin + cols[0].w + cols[1].w + cols[2].w + cols[3].w + 5, p6Y + 14);

    // Col 5: Selected Tier
    doc.text(r.tier, margin + cols[0].w + cols[1].w + cols[2].w + cols[3].w + cols[4].w + 5, p6Y + 14);

    p6Y += rowH;
  }

  drawRunningFooter();

  /* ==========================================================================
     PAGE 7: EXHIBIT B — SELECTED TIER & FEE
     ========================================================================== */
  doc.addPage();

  drawNavyBanner(
    "EXHIBIT B — SELECTED TIER & FEE",
    "Mark your selection; this sets the scope and fee for the project.",
    44,
  );

  let p7Y = 96;

  // Project and Cost line
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...COLOR_NAVY);
  doc.text("Project: ", margin, p7Y);
  const projLabelW = doc.getTextWidth("Project: ");

  const projVal = propertyAddress || "_________________________________________";
  doc.setFont("helvetica", propertyAddress ? "bold" : "normal");
  doc.setTextColor(...COLOR_INK);
  doc.text(projVal, margin + projLabelW, p7Y);

  const costLabelX = margin + 270;
  doc.setFont("helvetica", "bold");
  doc.setTextColor(...COLOR_NAVY);
  doc.text("Construction cost (cost-to-complete): $ ", costLabelX, p7Y);
  const costLabelW = doc.getTextWidth("Construction cost (cost-to-complete): $ ");

  const costVal = _quote?.constructionCost
    ? Math.round(_quote.constructionCost).toLocaleString("en-US")
    : "______________";
  doc.setFont("helvetica", _quote?.constructionCost ? "bold" : "normal");
  doc.setTextColor(...COLOR_INK);
  doc.text(costVal, costLabelX + costLabelW, p7Y);

  // Subhead
  p7Y += 20;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(...COLOR_BLUE);
  doc.text("SELECT ONE TIER", margin, p7Y);

  // Helper to draw tier checkbox line
  // tierLabel is the canonical UI selection (e.g. "Tier 1 — Oversight"); name
  // can be a generic display name and previously left every Exhibit B box empty.
  const selectedTierId = `${_quote?.tier?.tierLabel ?? ""} ${_quote?.tier?.name ?? ""}`.toLowerCase();

  const drawTierOption = (
    title: string,
    tierKey: string,
    subtext: string,
    yPos: number,
  ) => {
    // Bullet dot
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(...COLOR_BLUE);
    doc.text("•", margin + 4, yPos);

    // Checkbox box
    const boxX = margin + 14;
    const boxY = yPos - 6.5;
    const boxS = 7.5;
    doc.setDrawColor(...COLOR_INK);
    doc.setLineWidth(0.6);
    doc.setFillColor(...COLOR_WHITE);
    doc.rect(boxX, boxY, boxS, boxS, "FD");

    const isChecked = selectedTierId
      ? selectedTierId.includes(tierKey)
      : tierKey === "owner"; // default to Tier 2 recommended

    if (isChecked) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      doc.setTextColor(...COLOR_BLUE);
      doc.text("✓", boxX + 1.2, yPos - 0.5);
    }

    // Title
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(...COLOR_INK);
    doc.text(title, boxX + boxS + 5, yPos);

    const titleW = doc.getTextWidth(title + " ");
    // Subtext
    doc.setFont("helvetica", "italic");
    doc.setFontSize(6.8);
    doc.setTextColor(...COLOR_MUTED);
    doc.text(subtext, boxX + boxS + 5 + titleW, yPos);
  };

  p7Y += 14;
  drawTierOption(
    "Tier 1 — Oversight — 1.5% of construction cost (cost-to-complete)",
    "oversight",
    "(independent tracking & reporting; parallel mode)",
    p7Y,
  );

  p7Y += 18;
  drawTierOption(
    "Tier 2 — Owner's Rep — 2.0% of construction cost (cost-to-complete)",
    "owner",
    "(recommended · full team on request + tracking)",
    p7Y,
  );

  p7Y += 18;
  drawTierOption(
    "Tier 3 — Full Delivery — 3.0% of construction cost (cost-to-complete)",
    "full",
    "(active day-to-day management across all functions)",
    p7Y,
  );

  // Fee calculation Box
  p7Y += 24;
  const calcBoxH = 34;
  doc.setFillColor(...COLOR_BOX_BG);
  doc.setDrawColor(...COLOR_RULE);
  doc.setLineWidth(0.75);
  doc.rect(margin, p7Y, contentW, calcBoxH, "FD");

  let feeCalcLine =
    "Fee calculation: Construction cost (CTC) $__________ × selected tier % ______ = fee $__________ (minimum $10,000 per project; $12,000 if the engagement runs beyond 10 months).";
  if (_quote?.constructionCost && _quote?.fee) {
    const cStr = Math.round(_quote.constructionCost).toLocaleString("en-US");
    const pStr = (_quote.tier.pct < 1 ? (_quote.tier.pct * 100).toFixed(1) : _quote.tier.pct) + "%";
    const fStr = Math.round(_quote.fee).toLocaleString("en-US");
    feeCalcLine = `Fee calculation: Construction cost (CTC) $${cStr} × selected tier % ${pStr} = fee $${fStr} (minimum $10,000 per project; $12,000 if the engagement runs beyond 10 months).`;
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7);
  doc.setTextColor(...COLOR_INK);
  doc.text("Fee calculation:", margin + 8, p7Y + 14);
  const fcPrefixW = doc.getTextWidth("Fee calculation: ");
  doc.setFont("helvetica", "normal");
  const fcLines = doc.splitTextToSize(
    feeCalcLine.slice("Fee calculation: ".length),
    contentW - 16 - fcPrefixW,
  ) as string[];
  doc.text(fcLines[0] || "", margin + 8 + fcPrefixW, p7Y + 14);

  const subFcLines = doc.splitTextToSize(
    feeCalcLine.slice("Fee calculation: ".length + (fcLines[0]?.length || 0)).trim(),
    contentW - 16,
  ) as string[];
  for (let i = 0; i < subFcLines.length; i++) {
    doc.text(subFcLines[i], margin + 8, p7Y + 14 + (i + 1) * 9);
  }

  // Billing line
  p7Y += calcBoxH + 14;
  let mobStr = "__________";
  let balStr = "__________";
  if (_quote?.mobilization) {
    mobStr = Math.round(_quote.mobilization).toLocaleString("en-US");
  }
  if (_quote?.monthly && _quote?.installments) {
    balStr = Math.round(_quote.monthly * _quote.installments).toLocaleString("en-US");
  } else if (_quote?.fee && _quote?.mobilization) {
    balStr = Math.round(_quote.fee - _quote.mobilization).toLocaleString("en-US");
  }

  const billingText = `Billing: 25% ($${mobStr}) + a one-time $2,500 onboarding/cleanup fee due at signing; the remaining 75% ($${balStr}) billed in equal monthly installments amortized over ten (10) months.`;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.3);
  doc.setTextColor(...COLOR_INK);
  doc.text("Billing:", margin, p7Y);
  const billPrefixW = doc.getTextWidth("Billing: ");
  doc.setFont("helvetica", "normal");
  const billLines = doc.splitTextToSize(
    billingText.slice("Billing: ".length),
    contentW - billPrefixW,
  ) as string[];
  doc.text(billLines[0] || "", margin + billPrefixW, p7Y);

  const subBillLines = doc.splitTextToSize(
    billingText.slice("Billing: ".length + (billLines[0]?.length || 0)).trim(),
    contentW,
  ) as string[];
  for (let i = 0; i < subBillLines.length; i++) {
    doc.text(subBillLines[i], margin, p7Y + (i + 1) * 9.5);
  }

  // Owner selection confirmed by
  p7Y += 34;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...COLOR_NAVY);
  doc.text("Owner selection confirmed by:", margin, p7Y);

  p7Y += 24;
  doc.setDrawColor(...COLOR_RULE);
  doc.setLineWidth(0.5);
  doc.line(margin, p7Y, pageW - margin, p7Y);

  const sigNameText = signed?.name ? `${signed.name}, authorized representative — Owner` : `${clientName} _______________________, authorized representative — Owner`;
  const sigDateText = signed?.signedAt
    ? `Date: ${new Date(`${String(signed.signedAt).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}`
    : "Date: ______________";

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(...COLOR_MUTED);
  doc.text(sigNameText, margin, p7Y + 9);
  doc.text(sigDateText, margin + 330, p7Y + 9);

  drawRunningFooter();

  return {
    doc,
    download: (filename?: string) => {
      const name =
        filename ||
        `Builtraa-Owners-Rep-Agreement-${(propertyAddress || "services").replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()}.pdf`;
      return downloadAndReturnPdfBlob(doc, name);
    },
    getBlob: () => doc.output("blob"),
  };
}
