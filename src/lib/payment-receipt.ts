import { jsPDF } from "jspdf";
import type { Tables } from "@/integrations/supabase/types";
import {
  createBrandedPdf,
  drawBrandedHeader,
  drawBrandedFooters,
  loadBuildOsLogo,
  getActiveBrandFont,
  PDF_COLORS,
} from "./pdf-brand-template";

export async function paymentReceipt(
  payment: Tables<"project_payments">,
  projectName: string,
  companyName?: string,
): Promise<jsPDF> {
  const doc = await createBrandedPdf({ orientation: "portrait", unit: "pt", format: "letter" });
  const fontName = getActiveBrandFont(doc);
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 48;
  const contentW = pageW - margin * 2;

  // Load official Builtraa logo image
  const logo = await loadBuildOsLogo();

  // Draw Standard Builtraa Branded Header
  let currentY = drawBrandedHeader(doc, {
    documentType: "Payment Receipt",
    documentSubtitle: "Official Transaction Record",
    companyName: companyName || "Builtraa General Contractor",
    propertyLine: projectName,
    margin,
    logoDataUrl: logo,
    metaFields: [
      { label: "Receipt Date", value: payment.payment_date || new Date().toISOString().slice(0, 10) },
      { label: "Reference", value: payment.reference || (payment.check_number ? `Check #${payment.check_number}` : "N/A") },
      { label: "Payment Method", value: payment.method?.toUpperCase() || "WIRE" },
      { label: "Receipt ID", value: payment.id.slice(0, 8).toUpperCase() },
    ],
    accentColor: PDF_COLORS.BRAND,
  });

  currentY += 12;

  // 1. Hero Amount Banner Card
  doc.setFillColor(...PDF_COLORS.ACCENT_BG);
  doc.setDrawColor(...PDF_COLORS.BRAND);
  doc.setLineWidth(1);
  doc.roundedRect(margin, currentY, contentW, 68, 8, 8, "FD");

  // Left accent line
  doc.setFillColor(...PDF_COLORS.BRAND);
  doc.roundedRect(margin, currentY, 6, 68, 4, 4, "F");

  doc.setFont(fontName, "bold");
  doc.setFontSize(9);
  doc.setTextColor(...PDF_COLORS.BRAND_DEEP);
  doc.text("TOTAL PAYMENT RECEIVED", margin + 20, currentY + 24);

  const formattedAmount = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(payment.amount);

  doc.setFont(fontName, "bold");
  doc.setFontSize(26);
  doc.setTextColor(...PDF_COLORS.INK);
  doc.text(formattedAmount, margin + 20, currentY + 52);

  // Status Pill on top right of hero banner
  const pillW = 86;
  const pillH = 22;
  const pillX = pageW - margin - pillW - 16;
  const pillY = currentY + 23;
  doc.setFillColor(220, 252, 231); // emerald-100
  doc.setDrawColor(134, 239, 172); // emerald-300
  doc.setLineWidth(0.75);
  doc.roundedRect(pillX, pillY, pillW, pillH, 11, 11, "FD");

  doc.setFont(fontName, "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(22, 101, 52); // emerald-800
  doc.text("✓  SETTLED", pillX + pillW / 2, pillY + 14, { align: "center" });

  currentY += 88;

  // 2. Transaction Details Section Table
  doc.setFont(fontName, "bold");
  doc.setFontSize(11);
  doc.setTextColor(...PDF_COLORS.BRAND_DEEP);
  doc.text("Transaction Information", margin, currentY);
  currentY += 8;

  doc.setDrawColor(...PDF_COLORS.RULE);
  doc.setLineWidth(0.75);
  doc.line(margin, currentY, pageW - margin, currentY);
  currentY += 12;

  const detailRows: [string, string][] = [
    ["Project / Property", projectName],
    ["Transaction Date", payment.payment_date || "—"],
    ["Payment Direction", payment.direction === "received" ? "Money Received (Inbound)" : "Paid Out (Disbursement)"],
    ["Payment Channel / Method", payment.method || "Wire Transfer"],
    ["Reference / Memo", payment.reference || "—"],
    ["Check Number", payment.check_number ? `#${payment.check_number}` : "—"],
    ["Payment ID (UUID)", payment.id],
    ["Source / Classification", payment.receipt_source || "Project Account"],
  ];

  doc.setFontSize(9);
  detailRows.forEach(([label, val], idx) => {
    const rowH = 24;
    if (idx % 2 === 0) {
      doc.setFillColor(...PDF_COLORS.ZEBRA);
      doc.rect(margin, currentY - 14, contentW, rowH, "F");
    }

    doc.setFont(fontName, "bold");
    doc.setTextColor(...PDF_COLORS.MUTED);
    doc.text(label, margin + 12, currentY + 1);

    doc.setFont(fontName, "normal");
    doc.setTextColor(...PDF_COLORS.INK);
    const splitVal = doc.splitTextToSize(val, contentW - 200);
    doc.text(splitVal, margin + 190, currentY + 1);

    currentY += rowH;
  });

  currentY += 16;

  // 3. Security & Verification Note Box
  doc.setFillColor(250, 250, 252);
  doc.setDrawColor(...PDF_COLORS.RULE);
  doc.setLineWidth(0.5);
  doc.roundedRect(margin, currentY, contentW, 58, 6, 6, "FD");

  doc.setFont(fontName, "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...PDF_COLORS.INK);
  doc.text("Proof of Funds Verification", margin + 14, currentY + 18);

  doc.setFont(fontName, "normal");
  doc.setFontSize(8);
  doc.setTextColor(...PDF_COLORS.MUTED);
  doc.text(
    "This electronic payment receipt serves as verified proof of settlement within the Builtraa construction financial ledger. All transactions are permanently cryptographically logged in the project audit record.",
    margin + 14,
    currentY + 32,
    { maxWidth: contentW - 28 },
  );

  // Standard Footer
  drawBrandedFooters(doc, {
    confidentialText: "BUILDBUDDY FINANCIAL AUDIT • OFFICIAL PAYMENT VOUCHER",
    exportTimestamp: true,
  });

  return doc;
}
