import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import {
  PDF_COLORS,
  drawBrandedHeader,
  drawBrandedFooters,
  loadBuildOsLogo,
  downloadAndReturnPdfBlob,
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

const fmtMoney = (n: number | null | undefined) =>
  n == null || !Number.isFinite(Number(n))
    ? "$0"
    : "$" + Math.round(Number(n)).toLocaleString("en-US");

/**
 * Generates the official BuildOS-branded Owner's Representative Agreement PDF.
 */
export async function buildOwnersRepAgreementPdf(
  sections: AgreementSection[],
  quote: AgreementQuoteSummary,
  propertyAddress: string | null,
  signed?: SignedData | null,
): Promise<{
  doc: jsPDF;
  download: (filename?: string) => Blob;
  getBlob: () => Blob;
}> {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 48;
  const contentW = pageW - margin * 2;

  const pctDisplay =
    quote.tier.pct < 1
      ? (quote.tier.pct * 100).toFixed(1)
      : Number(quote.tier.pct).toFixed(1);

  const logo = await loadBuildOsLogo();
  let y = drawBrandedHeader(doc, {
    documentType: "Owner's Representative Services Agreement",
    documentSubtitle: `${quote.tier.tierLabel} — ${quote.tier.name} (${pctDisplay}% of Construction)`,
    propertyLine: propertyAddress ? `Project Location: ${propertyAddress}` : null,
    margin,
    logoDataUrl: logo,
  });

  const checkPageSpace = (needed: number) => {
    if (y + needed > pageH - 64) {
      doc.addPage();
      y = margin + 10;
    }
  };

  // 1. Executive Summary / Fee Schedule Table
  checkPageSpace(120);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...PDF_COLORS.BRAND_DEEP);
  doc.text("ENGAGEMENT & FEE SCHEDULE", margin, y);
  y += 8;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: "grid",
    head: [["Billing Milestone", "Percentage / Basis", "Amount"]],
    body: [
      ["Construction Cost Basis", `Estimated project scope`, fmtMoney(quote.constructionCost)],
      [
        `Total Engagement Fee (${pctDisplay}%)`,
        quote.minimumApplied ? "Subject to $10,000 minimum" : "Calculated off construction cost",
        fmtMoney(quote.fee),
      ],
      ["Mobilization Fee (Due at signing)", "25% of contracted fee", fmtMoney(quote.mobilization)],
      ["Onboarding & Setup Fee (Due at signing)", "One-time onboarding & vendor setup", fmtMoney(quote.onboarding)],
      [
        "Total Due at Signing",
        "Mobilization + Onboarding",
        fmtMoney(quote.mobilization + quote.onboarding),
      ],
      [
        `Monthly Balance Installments (×${quote.installments})`,
        "75% amortized over 10 months",
        `${fmtMoney(quote.monthly)} / mo`,
      ],
    ],
    styles: {
      font: "helvetica",
      fontSize: 8.5,
      cellPadding: 4.5,
      textColor: PDF_COLORS.INK,
      lineColor: PDF_COLORS.RULE,
      lineWidth: 0.5,
    },
    headStyles: {
      fillColor: PDF_COLORS.BRAND_DEEP,
      textColor: PDF_COLORS.WHITE,
      fontSize: 8,
      fontStyle: "bold",
    },
    columnStyles: {
      0: { fontStyle: "bold", cellWidth: 190 },
      1: { cellWidth: 200, textColor: PDF_COLORS.MUTED },
      2: { halign: "right", fontStyle: "bold" },
    },
  });

  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 22;

  // 2. Sections & Terms
  for (let idx = 0; idx < sections.length; idx++) {
    const s = sections[idx];
    checkPageSpace(45);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(...PDF_COLORS.BRAND_DEEP);
    const titleText = /^\d+\.\s*/.test(s.title)
      ? s.title.toUpperCase()
      : `${idx + 1}. ${s.title.toUpperCase()}`;
    doc.text(titleText, margin, y);
    y += 13;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...PDF_COLORS.INK);

    for (const p of s.body) {
      const lines = doc.splitTextToSize(p, contentW) as string[];
      checkPageSpace(lines.length * 12 + 6);
      doc.text(lines, margin, y);
      y += lines.length * 12 + 6;
    }

    if (s.bullets && s.bullets.length > 0) {
      for (const b of s.bullets) {
        const lines = doc.splitTextToSize(`•   ${b}`, contentW - 12) as string[];
        checkPageSpace(lines.length * 12 + 4);
        doc.text(lines, margin + 10, y);
        y += lines.length * 12 + 4;
      }
      y += 4;
    }

    y += 8;
  }

  // 3. Execution & Signature Block
  if (signed) {
    checkPageSpace(150);

    doc.setDrawColor(...PDF_COLORS.RULE);
    doc.setLineWidth(0.75);
    doc.line(margin, y, pageW - margin, y);
    y += 16;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(...PDF_COLORS.BRAND_DEEP);
    doc.text("ELECTRONIC EXECUTION & SIGNATURE", margin, y);
    y += 14;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...PDF_COLORS.MUTED);
    doc.text(
      "The parties agree that this electronic signature is the legally binding equivalent to an ink signature.",
      margin,
      y,
    );
    y += 16;

    try {
      if (signed.signatureDataUrl && signed.signatureDataUrl.startsWith("data:image/")) {
        doc.addImage(signed.signatureDataUrl, "PNG", margin, y, 160, 44);
        y += 48;
      }
    } catch {
      // ignore image render failure
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(...PDF_COLORS.INK);
    doc.text(`Authorized Signer: ${signed.name}`, margin, y);
    doc.text(`Initials: ${signed.initials}`, margin + 260, y);
    y += 14;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...PDF_COLORS.MUTED);
    doc.text(
      `Timestamp: ${new Date(signed.signedAt).toLocaleString("en-US", { dateStyle: "long", timeStyle: "medium" })}`,
      margin,
      y,
    );
    y += 12;
  }

  // Draw standardized running footers across all pages
  drawBrandedFooters(doc, {
    documentTitle: "Owner's Representative Services Agreement",
    generatedAt: signed?.signedAt,
    confidential: true,
    margin,
  });

  return {
    doc,
    download: (filename?: string) => {
      const name =
        filename ||
        `BuildOS-Owners-Rep-Agreement-${(propertyAddress || "services").replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()}.pdf`;
      return downloadAndReturnPdfBlob(doc, name);
    },
    getBlob: () => doc.output("blob"),
  };
}
