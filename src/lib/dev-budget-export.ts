import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { Underwriting } from "@/lib/underwriting-model";
import {
  PDF_COLORS,
  drawBrandedHeader,
  drawBrandedFooters,
  loadBuildOsLogo,
  downloadAndReturnPdfBlob,
} from "@/lib/pdf-brand-template";

const money = (n: number | null | undefined) =>
  n == null || !Number.isFinite(Number(n))
    ? "—"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 0,
      }).format(Number(n));

const sf = (n: number) => (n > 0 ? `${Math.round(n).toLocaleString("en-US")} SF` : "—");

function slug(s: string) {
  return (s || "development-budget").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
}

export async function exportDevelopmentBudgetPdf(
  uw: Underwriting,
  opts: { propertyLine: string; strategyLabel: string; estimateName?: string | null },
) {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 48;

  const logo = await loadBuildOsLogo();
  let y = drawBrandedHeader(doc, {
    documentType: "Development Budget & Underwriting",
    documentSubtitle: opts.strategyLabel,
    propertyLine: opts.propertyLine,
    margin,
    logoDataUrl: logo,
  });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.setTextColor(...PDF_COLORS.BRAND_DEEP);
  doc.text("Development Budget Summary", margin, y);
  y += 18;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...PDF_COLORS.MUTED);
  const subtitle = [
    `Strategy: ${opts.strategyLabel}`,
    `Buildable envelope: ${sf(uw.envelopeSf)}`,
    `Building: ${sf(uw.builtSf)}${opts.estimateName ? ` (per "${opts.estimateName}")` : ""}`,
    `Timeline: ${uw.months.toFixed(1)} months`,
  ].join("   ·   ");
  const subLines = doc.splitTextToSize(subtitle, pageW - margin * 2);
  doc.text(subLines, margin, y);
  y += subLines.length * 13 + 10;

  const status = (k: keyof typeof uw.sources) =>
    uw.sources[k] === "verified" ? "Verified" : uw.sources[k] === "override" ? "Entered" : "Pending";

  const rows: [string, string, string, string][] = [
    ["Acquisition", "Land cost (land only)", money(uw.land), status("land")],
    ["Acquisition", "Acquisition costs & closing fees", money(uw.acqFee), status("acqFee")],
    ["Construction", "Direct hard construction costs", money(uw.hard), status("hard")],
    ["Construction", "Soft costs (architecture, engineering, permits)", money(uw.soft), status("soft")],
    ["Construction", `Contingency reserve (${uw.contingencyPct.toFixed(1)}%)`, money(uw.contingency), status("contingency")],
    ["Carrying Costs", "Holding costs (property tax, insurance, utilities)", money(uw.holding), status("holding")],
    ["Financing Costs", "Loan interest, origination & lender fees", money(uw.financing), status("financing")],
    ["Disposition", "Broker commissions & closing settlement costs", money(uw.sales), status("sales")],
  ];

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [["Category", "Line Item Description", "Modeled Amount", "Status"]],
    body: rows,
    theme: "grid",
    styles: { font: "helvetica", fontSize: 9, cellPadding: 5, textColor: PDF_COLORS.INK, lineColor: PDF_COLORS.RULE, lineWidth: 0.5 },
    headStyles: { fillColor: PDF_COLORS.BRAND_DEEP, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 8.5 },
    columnStyles: {
      0: { fontStyle: "bold" },
      2: { halign: "right", fontStyle: "bold" },
      3: { halign: "center", textColor: PDF_COLORS.MUTED },
    },
  });
  y = ((doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable?.finalY ?? y) + 16;

  const metrics: [string, string][] = [
    ["Total Development Cost (TDC)", money(uw.totalCost)],
    ["Projected Gross Revenue / ARV", money(uw.arv)],
    ["Projected Net Profit", money(uw.profit)],
    ["Return on Cost (ROC)", `${uw.roi.toFixed(1)}%`],
    ["Profit Margin on ARV", `${uw.margin.toFixed(1)}%`],
  ];

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [["Key Pro-Forma Metric", "Value"]],
    body: metrics,
    theme: "striped",
    styles: { font: "helvetica", fontSize: 9, cellPadding: 5.5, textColor: PDF_COLORS.INK, lineColor: PDF_COLORS.RULE, lineWidth: 0.5 },
    headStyles: { fillColor: PDF_COLORS.BRAND, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 8.5 },
    columnStyles: { 1: { halign: "right", fontStyle: "bold" } },
  });
  y = ((doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable?.finalY ?? y) + 18;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...PDF_COLORS.MUTED);
  const notes = doc.splitTextToSize(
    `Assumptions: holding reflects ${uw.propertyTaxPct.toFixed(2)}% annual property tax on land plus ${money(
      uw.insuranceMonthly + uw.utilitiesMonthly,
    )}/mo insurance and utilities. Financing assumes a ${uw.ltcPct.toFixed(0)}% loan-to-cost facility drawn to an average of ${uw.avgOutstandingPct.toFixed(
      0,
    )}% over the build. Any figure edited on the underwriting calculator overrides the modeled value shown here.`,
    pageW - margin * 2,
  );
  doc.text(notes, margin, y);

  drawBrandedFooters(doc, {
    documentTitle: "Development Budget & Underwriting",
    confidential: true,
    margin,
  });

  downloadAndReturnPdfBlob(doc, `buildos-development-budget-${slug(opts.propertyLine)}.pdf`);
}
