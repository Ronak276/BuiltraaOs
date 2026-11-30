import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import type { Underwriting } from "@/lib/underwriting-model";
import {
  PDF_COLORS,
  drawBrandedHeader,
  drawBrandedFooters,
  loadBuildOsLogo,
  downloadAndReturnPdfBlob,
  getPdfBase64,
  createBrandedPdf,
  getActiveBrandFont,
} from "@/lib/pdf-brand-template";
import {
  buildBrandedExcelHeader,
  autoFitColumnWidths,
  getExcelBase64,
  downloadExcelWorkbook,
} from "@/lib/excel-brand-template";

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

export type DevBudgetExportOpts = {
  propertyLine: string;
  strategyLabel: string;
  estimateName?: string | null;
  companyName?: string;
};

/**
 * Builds the branded PDF jsPDF instance and returns doc + base64 string.
 */
export async function generateDevelopmentBudgetPdf(
  uw: Underwriting,
  opts: DevBudgetExportOpts
): Promise<{ doc: jsPDF; base64: string; filename: string }> {
  const doc = await createBrandedPdf({ unit: "pt", format: "letter" });
  const fontName = getActiveBrandFont(doc);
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

  doc.setFont(fontName, "bold");
  doc.setFontSize(15);
  doc.setTextColor(...PDF_COLORS.BRAND_DEEP);
  doc.text("Development Budget Summary", margin, y);
  y += 18;

  doc.setFont(fontName, "normal");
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
    styles: { font: fontName, fontSize: 9, cellPadding: 5, textColor: PDF_COLORS.INK, lineColor: PDF_COLORS.RULE, lineWidth: 0.5 },
    headStyles: { font: fontName, fillColor: PDF_COLORS.BRAND_DEEP, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 8.5 },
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
    styles: { font: fontName, fontSize: 9, cellPadding: 5.5, textColor: PDF_COLORS.INK, lineColor: PDF_COLORS.RULE, lineWidth: 0.5 },
    headStyles: { font: fontName, fillColor: PDF_COLORS.BRAND, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 8.5 },
    columnStyles: { 1: { halign: "right", fontStyle: "bold" } },
  });
  y = ((doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable?.finalY ?? y) + 18;

  doc.setFont(fontName, "normal");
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

  const filename = `builtraa-development-budget-${slug(opts.propertyLine)}.pdf`;
  const base64 = getPdfBase64(doc);
  return { doc, base64, filename };
}

/**
 * Downloads the branded PDF Development Budget.
 */
export async function exportDevelopmentBudgetPdf(
  uw: Underwriting,
  opts: DevBudgetExportOpts
) {
  const { doc, filename } = await generateDevelopmentBudgetPdf(uw, opts);
  downloadAndReturnPdfBlob(doc, filename);
}

/**
 * Generates branded Excel workbook for Development Budget.
 */
export function generateDevelopmentBudgetExcel(
  uw: Underwriting,
  opts: DevBudgetExportOpts
): { wb: XLSX.WorkBook; base64: string; filename: string } {
  const wb = XLSX.utils.book_new();

  const status = (k: keyof typeof uw.sources) =>
    uw.sources[k] === "verified" ? "Verified" : uw.sources[k] === "override" ? "Entered" : "Pending";

  const headerRows = buildBrandedExcelHeader({
    companyName: opts.companyName || "Builtraa",
    reportTitle: "Development Budget & Underwriting Pro-Forma",
    scopeOrProperty: opts.propertyLine,
    subtitle: `Strategy: ${opts.strategyLabel} · Timeline: ${uw.months.toFixed(1)} months`,
    meta: [
      { label: "Building Size", value: `${Math.round(uw.builtSf).toLocaleString()} SF` },
      { label: "Envelope", value: `${Math.round(uw.envelopeSf).toLocaleString()} SF` },
    ],
  });

  const rows: (string | number)[][] = [...headerRows];

  // Section 1: Development Budget Breakdown Table
  rows.push(["SECTION 1: DEVELOPMENT BUDGET BREAKDOWN", "", "", ""]);
  rows.push(["Category", "Line Item Description", "Modeled Amount", "Status"]);
  rows.push(["Acquisition", "Land cost (land only)", money(uw.land), status("land")]);
  rows.push(["Acquisition", "Acquisition costs & closing fees", money(uw.acqFee), status("acqFee")]);
  rows.push(["Construction", "Direct hard construction costs", money(uw.hard), status("hard")]);
  rows.push(["Construction", "Soft costs (architecture, engineering, permits)", money(uw.soft), status("soft")]);
  rows.push(["Construction", `Contingency reserve (${uw.contingencyPct.toFixed(1)}%)`, money(uw.contingency), status("contingency")]);
  rows.push(["Carrying Costs", "Holding costs (property tax, insurance, utilities)", money(uw.holding), status("holding")]);
  rows.push(["Financing Costs", "Loan interest, origination & lender fees", money(uw.financing), status("financing")]);
  rows.push(["Disposition", "Broker commissions & closing settlement costs", money(uw.sales), status("sales")]);
  rows.push(["", "", "", ""]);

  // Section 2: Key Pro-Forma Metrics Table
  rows.push(["SECTION 2: KEY PRO-FORMA FINANCIAL METRICS", "", "", ""]);
  rows.push(["Metric", "Line Item", "Value", "Analysis"]);
  rows.push(["Total Cost", "Total Development Cost (TDC)", money(uw.totalCost), "All-in Cost"]);
  rows.push(["Revenue", "Projected Gross Revenue / ARV", money(uw.arv), "Target Value"]);
  rows.push(["Profit", "Projected Net Profit", money(uw.profit), uw.profit >= 0 ? "Net Profit" : "Net Deficit"]);
  rows.push(["Returns", "Return on Cost (ROC)", `${uw.roi.toFixed(1)}%`, "Pro-forma ROC"]);
  rows.push(["Margin", "Profit Margin on ARV", `${uw.margin.toFixed(1)}%`, "Sales Margin"]);
  rows.push(["", "", "", ""]);

  rows.push(["Underwritten on Builtraa.", "", "", ""]);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [
    { wch: 22 }, // Category
    { wch: 44 }, // Line Item Description
    { wch: 22 }, // Modeled Amount
    { wch: 18 }, // Status / Analysis
  ];

  XLSX.utils.book_append_sheet(wb, ws, "Development Budget");
  const filename = `builtraa-development-budget-${slug(opts.propertyLine)}.xlsx`;
  const base64 = getExcelBase64(wb);
  return { wb, base64, filename };
}

/**
 * Downloads the branded Excel workbook for Development Budget.
 */
export function exportDevelopmentBudgetExcel(
  uw: Underwriting,
  opts: DevBudgetExportOpts
) {
  const { wb, filename } = generateDevelopmentBudgetExcel(uw, opts);
  downloadExcelWorkbook(wb, filename);
}
