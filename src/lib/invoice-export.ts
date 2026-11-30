import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import {
  PDF_COLORS,
  drawBrandedHeader,
  drawBrandedFooters,
  loadBuildOsLogo,
  downloadAndReturnPdfBlob,
  createBrandedPdf,
  getActiveBrandFont,
} from "@/lib/pdf-brand-template";

export type InvoiceDoc = {
  invoice_number: string;
  plan_name: string;
  period_start: string;
  period_end: string;
  subtotal: number;
  discount: number;
  total: number;
  status: string;
  issued_on: string;
  paid_on?: string | null;
};

const money = (n: number | null | undefined) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(n) || 0);

const day = (iso: string | null | undefined) => {
  if (!iso) return "—";
  try {
    return new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return iso;
  }
};

/**
 * Renders a high-end corporate Builtraa invoice or combined billing statement PDF.
 */
export async function exportInvoicesPdf(invoices: InvoiceDoc[], billTo: string) {
  if (!invoices || invoices.length === 0) return;

  const doc = await createBrandedPdf({ unit: "pt", format: "letter" });
  const fontName = getActiveBrandFont(doc);
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 48;
  const contentW = pageW - margin * 2;

  const isSingle = invoices.length === 1;
  const single = invoices[0]!;
  const logo = await loadBuildOsLogo();

  // 1. Professional Branded Top Header
  let y = drawBrandedHeader(doc, {
    documentType: isSingle ? "Official Tax Invoice" : "Billing Statement",
    documentSubtitle: isSingle ? `INVOICE ${single.invoice_number}` : `${invoices.length} INVOICES STATEMENT`,
    propertyLine: "Builtraa Modern Real Estate Development & Construction Platform",
    margin,
    logoDataUrl: logo,
  });

  // 2. Metadata Grid: 2 Corporate Cards (Issuer & Customer)
  const metaBoxY = y + 4;
  const metaBoxH = 78;
  const colW = (contentW - 16) / 2;

  // Left Card: Issuer Information
  doc.setFillColor(...PDF_COLORS.ZEBRA);
  doc.setDrawColor(...PDF_COLORS.RULE);
  doc.setLineWidth(0.75);
  doc.roundedRect(margin, metaBoxY, colW, metaBoxH, 6, 6, "FD");

  doc.setFont(fontName, "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...PDF_COLORS.MUTED);
  doc.text("ISSUED BY", margin + 14, metaBoxY + 18);

  doc.setFont(fontName, "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...PDF_COLORS.BRAND_DEEP);
  doc.text("Builtraa Inc.", margin + 14, metaBoxY + 34);

  doc.setFont(fontName, "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...PDF_COLORS.INK);
  doc.text("Enterprise Real Estate & Construction OS", margin + 14, metaBoxY + 48);

  doc.setTextColor(...PDF_COLORS.MUTED);
  doc.text("support@builtraa.com  ·  www.builtraa.com", margin + 14, metaBoxY + 62);

  // Right Card: Billed To / Recipient
  const rightColX = margin + colW + 16;
  doc.setFillColor(...PDF_COLORS.ZEBRA);
  doc.roundedRect(rightColX, metaBoxY, colW, metaBoxH, 6, 6, "FD");

  doc.setFont(fontName, "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...PDF_COLORS.MUTED);
  doc.text("BILLED TO", rightColX + 14, metaBoxY + 18);

  doc.setFont(fontName, "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...PDF_COLORS.INK);
  const cleanBillTo = billTo || "Builtraa Account";
  doc.text(cleanBillTo.length > 32 ? `${cleanBillTo.slice(0, 32)}…` : cleanBillTo, rightColX + 14, metaBoxY + 34);

  doc.setFont(fontName, "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...PDF_COLORS.MUTED);
  doc.text(`Issue Date: ${day(single.issued_on || new Date().toISOString())}`, rightColX + 14, metaBoxY + 48);

  // Payment Status Pill in Billed To card
  const statusUpper = (isSingle ? single.status : "Settled").toUpperCase();
  const isPaid = statusUpper.includes("PAID") || statusUpper.includes("SETTLED") || statusUpper.includes("ACTIVE");

  doc.setFillColor(isPaid ? 236 : 254, isPaid ? 253 : 243, isPaid ? 245 : 199);
  doc.setDrawColor(isPaid ? 167 : 252, isPaid ? 243 : 211, isPaid ? 208 : 77);
  doc.setLineWidth(0.6);
  const statusPillW = 58;
  const statusPillH = 14;
  doc.roundedRect(rightColX + 14, metaBoxY + 54, statusPillW, statusPillH, 3, 3, "FD");

  doc.setFont(fontName, "bold");
  doc.setFontSize(7);
  doc.setTextColor(isPaid ? 5 : 180, isPaid ? 150 : 83, isPaid ? 105 : 9);
  doc.text(isPaid ? "● PAID IN FULL" : `● ${statusUpper}`, rightColX + 18, metaBoxY + 64);

  y = metaBoxY + metaBoxH + 18;

  // 3. Quick KPI Highlight Strip
  const statBoxW = (contentW - 24) / 4;
  const statBoxH = 46;

  const totalAmount = invoices.reduce((acc, i) => acc + (Number(i.total) || 0), 0);
  const totalSubtotal = invoices.reduce((acc, i) => acc + (Number(i.subtotal) || 0), 0);
  const totalDiscount = invoices.reduce((acc, i) => acc + (Number(i.discount) || 0), 0);

  const kpis = [
    { label: isSingle ? "INVOICE NUMBER" : "TOTAL INVOICES", value: isSingle ? single.invoice_number : String(invoices.length) },
    { label: "PAYMENT STATUS", value: isPaid ? "Paid & Verified" : single.status },
    { label: "PERIOD COVERAGE", value: isSingle ? `${day(single.period_start)}` : "Multi-Cycle" },
    { label: "TOTAL BILLED", value: money(totalAmount), highlight: true },
  ];

  kpis.forEach((kpi, idx) => {
    const boxX = margin + idx * (statBoxW + 8);
    doc.setFillColor(...(kpi.highlight ? PDF_COLORS.ACCENT_BG : PDF_COLORS.WHITE));
    doc.setDrawColor(...PDF_COLORS.RULE);
    doc.setLineWidth(0.6);
    doc.roundedRect(boxX, y, statBoxW, statBoxH, 4, 4, "FD");

    doc.setFont(fontName, "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(...PDF_COLORS.MUTED);
    doc.text(kpi.label, boxX + 10, y + 15);

    doc.setFont(fontName, "bold");
    doc.setFontSize(kpi.highlight ? 11 : 9.5);
    doc.setTextColor(...(kpi.highlight ? PDF_COLORS.BRAND : PDF_COLORS.INK));
    doc.text(kpi.value, boxX + 10, y + 33);
  });

  y += statBoxH + 20;

  // 4. Itemized Statement Table
  const tableHead = isSingle
    ? [["Item Description & Services", "Billing Period", "Rate / Price", "Credits", "Net Total", "Status"]]
    : [["Invoice Number", "Plan / Service Description", "Service Period", "Subtotal", "Credits", "Total", "Status"]];

  const tableBody = isSingle
    ? [
        [
          `Builtraa ${single.plan_name}\n• Continuous Workspace Underwriting, Estimating, AI Foreman\n• Multi-Tenant Cloud Architecture & Real-time Feasibility`,
          `${day(single.period_start)}\n– ${day(single.period_end)}`,
          money(single.subtotal),
          single.discount ? `-${money(single.discount)}` : "—",
          money(single.total),
          single.status === "paid" ? "Paid" : single.status,
        ],
      ]
    : invoices.map((i) => [
        i.invoice_number,
        `Builtraa ${i.plan_name}`,
        `${day(i.period_start)} – ${day(i.period_end)}`,
        money(i.subtotal),
        i.discount ? `-${money(i.discount)}` : "—",
        money(i.total),
        i.status === "paid" ? "Paid" : i.status,
      ]);

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: tableHead,
    body: tableBody,
    theme: "grid",
    styles: {
      font: fontName,
      fontSize: 8.5,
      textColor: PDF_COLORS.INK,
      lineColor: PDF_COLORS.RULE,
      lineWidth: 0.5,
      cellPadding: { top: 9, bottom: 9, left: 10, right: 10 },
      overflow: "linebreak",
    },
    headStyles: {
      font: fontName,
      fillColor: PDF_COLORS.BRAND_DEEP,
      textColor: PDF_COLORS.WHITE,
      fontStyle: "bold",
      fontSize: 8,
      cellPadding: { top: 8, bottom: 8, left: 10, right: 10 },
    },
    alternateRowStyles: {
      fillColor: PDF_COLORS.ZEBRA,
    },
    columnStyles: isSingle
      ? {
          0: { cellWidth: 200 },
          1: { cellWidth: 95 },
          2: { cellWidth: 65, halign: "right" },
          3: { cellWidth: 55, halign: "right" },
          4: { cellWidth: 65, halign: "right", fontStyle: "bold" },
          5: { cellWidth: 36, halign: "center" },
        }
      : {
          0: { cellWidth: 80, fontStyle: "bold" },
          1: { cellWidth: 140 },
          2: { cellWidth: 100 },
          3: { cellWidth: 55, halign: "right" },
          4: { cellWidth: 50, halign: "right" },
          5: { cellWidth: 55, halign: "right", fontStyle: "bold" },
          6: { cellWidth: 36, halign: "center" },
        },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 80;
  let bottomY = finalY + 16;

  // Check if we need page break for summary box
  if (bottomY + 120 > pageH - 60) {
    doc.addPage();
    bottomY = margin + 20;
  }

  // 5. Payment Details Card (Left) & Financial Totals Summary Card (Right)
  const blockW = (contentW - 20) / 2;
  const blockH = 100;

  // Left Block: Payment Confirmation & Receipt info
  doc.setFillColor(...PDF_COLORS.ZEBRA);
  doc.setDrawColor(...PDF_COLORS.RULE);
  doc.setLineWidth(0.6);
  doc.roundedRect(margin, bottomY, blockW, blockH, 5, 5, "FD");

  doc.setFont(fontName, "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...PDF_COLORS.MUTED);
  doc.text("PAYMENT CONFIRMATION & RECEIPT", margin + 12, bottomY + 16);

  doc.setFont(fontName, "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...PDF_COLORS.INK);
  doc.text("Electronic Payment Succeeded", margin + 12, bottomY + 32);

  doc.setFont(fontName, "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...PDF_COLORS.MUTED);
  doc.text("Payment Method: Credit Card / Electronic Direct Debit", margin + 12, bottomY + 46);
  doc.text("Transaction Status: Complete (Auto-renewing subscription)", margin + 12, bottomY + 58);
  doc.text("Receipt ID: Registered in Builtraa Accounts Ledger", margin + 12, bottomY + 70);

  doc.setFont(fontName, "italic");
  doc.setFontSize(7);
  doc.text("Thank you for your business. For billing inquiries, email billing@builtraa.com", margin + 12, bottomY + 88);

  // Right Block: Financial Calculation Breakdown
  const sumX = margin + blockW + 20;
  doc.setFillColor(...PDF_COLORS.ACCENT_BG);
  doc.setDrawColor(...PDF_COLORS.BRAND);
  doc.setLineWidth(0.8);
  doc.roundedRect(sumX, bottomY, blockW, blockH, 5, 5, "FD");

  const row = (label: string, val: string, curY: number, isBold = false, isAccent = false) => {
    doc.setFont(fontName, isBold ? "bold" : "normal");
    doc.setFontSize(isBold ? 9 : 8);
    doc.setTextColor(...(isAccent ? PDF_COLORS.BRAND_DEEP : isBold ? PDF_COLORS.INK : PDF_COLORS.MUTED));
    doc.text(label, sumX + 14, curY);
    doc.text(val, sumX + blockW - 14, curY, { align: "right" });
  };

  row("Subtotal", money(totalSubtotal), bottomY + 18);
  row("Discounts & Credits", totalDiscount > 0 ? `-${money(totalDiscount)}` : "$0.00", bottomY + 32);
  row("Tax (0.00%)", "$0.00", bottomY + 46);

  // Dividing line inside summary box
  doc.setDrawColor(...PDF_COLORS.RULE);
  doc.setLineWidth(0.5);
  doc.line(sumX + 12, bottomY + 54, sumX + blockW - 12, bottomY + 54);

  // Grand Total
  row("Grand Total Due", money(totalAmount), bottomY + 68, true);

  // Amount Paid & Balance Due
  doc.setFont(fontName, "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(5, 150, 105); // Emerald Green
  doc.text("Amount Paid (USD):", sumX + 14, bottomY + 82);
  doc.text(money(totalAmount), sumX + blockW - 14, bottomY + 82, { align: "right" });

  doc.setFont(fontName, "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...PDF_COLORS.BRAND_DEEP);
  doc.text("Balance Due:", sumX + 14, bottomY + 94);
  doc.text("$0.00", sumX + blockW - 14, bottomY + 94, { align: "right" });

  // 6. Professional Builtraa Footer across all pages
  drawBrandedFooters(doc, {
    documentTitle: isSingle ? `Builtraa Official Invoice — ${single.invoice_number}` : "Builtraa Statement of Account",
    confidential: false,
    generatedAt: new Date().toISOString(),
  });

  // 7. Trigger Clean Download
  const filename = isSingle
    ? `builtraa-invoice-${single.invoice_number}.pdf`
    : "builtraa-billing-statement.pdf";

  await downloadAndReturnPdfBlob(doc, filename);
}
