/** Branded PDF and Excel exports for any Finance report (P&L, Portfolio Roll-Up, Project Actuals). */
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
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
import { usd, type FinanceReport, type ReportRow, type ReportSection } from "./types";

const slug = (s: string) =>
  (s || "finance-report").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();

const cellText = (section: ReportSection, row: ReportRow, key: string) => {
  const col = section.columns.find((c) => c.key === key);
  const v = row.cells[key];
  if (v == null || v === "") return "";
  if (col?.money && typeof v === "number") return usd(v);
  return String(v);
};

/**
 * Builds the branded PDF jsPDF instance and returns both the doc and base64 string.
 */
export async function generateReportPdf(
  report: FinanceReport,
  companyHeader: string[] = []
): Promise<{ doc: jsPDF; base64: string; filename: string }> {
  const doc = await createBrandedPdf({ unit: "pt", format: "letter" });
  const fontName = getActiveBrandFont(doc);
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 48;

  const logo = await loadBuildOsLogo();
  const companySubtitle = companyHeader[0] || "Financial Statement";

  let y = drawBrandedHeader(doc, {
    documentType: report.title,
    documentSubtitle: companySubtitle,
    propertyLine: report.subtitle ?? null,
    margin,
    logoDataUrl: logo,
  });

  // Report Title & Meta
  doc.setFont(fontName, "bold").setFontSize(14).setTextColor(...PDF_COLORS.INK);
  doc.text(report.title, margin, y);
  y += 16;

  if (report.meta.length) {
    doc.setFont(fontName, "normal").setFontSize(8.5).setTextColor(...PDF_COLORS.MUTED);
    const metaLine = report.meta.map((m) => `${m.label}: ${m.value}`).join("   ·   ");
    const metaLines = doc.splitTextToSize(metaLine, pageW - margin * 2);
    doc.text(metaLines, margin, y);
    y += metaLines.length * 11 + 6;
  }

  // Summary Cards (KPi metrics)
  if (report.cards.length) {
    autoTable(doc, {
      startY: y,
      head: [report.cards.map((c) => c.label.toUpperCase())],
      body: [report.cards.map((c) => c.value)],
      theme: "grid",
      styles: { fontSize: 8, cellPadding: 6, font: fontName },
      headStyles: {
        font: fontName,
        fillColor: PDF_COLORS.ZEBRA,
        textColor: PDF_COLORS.MUTED,
        fontSize: 7,
        fontStyle: "bold",
      },
      bodyStyles: {
        font: fontName,
        textColor: PDF_COLORS.INK,
        fontStyle: "bold",
        fontSize: 9,
      },
      margin: { left: margin, right: margin },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 16;
  }

  // Report Sections
  for (const section of report.sections) {
    if (y > doc.internal.pageSize.getHeight() - 100) {
      doc.addPage();
      y = margin;
    }

    doc.setFont(fontName, "bold").setFontSize(10.5).setTextColor(...PDF_COLORS.BRAND_DEEP);
    doc.text(section.title, margin, y);
    y += 6;

    if (section.columns.length && section.rows.length) {
      autoTable(doc, {
        startY: y + 2,
        head: [section.columns.map((c) => c.label.toUpperCase())],
        body: section.rows.map((r) => section.columns.map((c) => cellText(section, r, c.key))),
        theme: "plain",
        styles: { font: fontName, fontSize: 8, cellPadding: 5, textColor: PDF_COLORS.INK },
        headStyles: {
          font: fontName,
          fontSize: 7,
          textColor: PDF_COLORS.MUTED,
          fillColor: PDF_COLORS.ZEBRA,
          fontStyle: "bold",
        },
        columnStyles: Object.fromEntries(
          section.columns.map((c, i) => [i, { halign: c.money ? "right" : "left" }])
        ) as Record<number, { halign: "left" | "right" }>,
        didParseCell: (data) => {
          const row = section.rows[data.row.index];
          if (data.section === "body" && row && (row.kind === "subtotal" || row.kind === "total")) {
            data.cell.styles.fontStyle = "bold";
            data.cell.styles.fillColor = PDF_COLORS.ZEBRA;
            data.cell.styles.textColor = PDF_COLORS.BRAND_DEEP;
          }
        },
        margin: { left: margin, right: margin },
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14;
    }

    for (const p of section.paragraphs ?? []) {
      doc.setFont(fontName, "normal").setFontSize(8.5).setTextColor(...PDF_COLORS.MUTED);
      const lines = doc.splitTextToSize(p, pageW - margin * 2);
      if (y > doc.internal.pageSize.getHeight() - 70) {
        doc.addPage();
        y = margin;
      }
      doc.text(lines, margin, y);
      y += lines.length * 11 + 6;
    }
  }

  // Draw corporate branded footers across all pages
  drawBrandedFooters(doc, {
    documentTitle: report.title,
    margin,
  });

  const filename = `${slug(report.title)}.pdf`;
  const base64 = getPdfBase64(doc);
  return { doc, base64, filename };
}

/**
 * Downloads the branded PDF report to the browser.
 */
export async function exportReportPdf(report: FinanceReport, companyHeader: string[] = []) {
  const { doc, filename } = await generateReportPdf(report, companyHeader);
  downloadAndReturnPdfBlob(doc, filename);
}

/**
 * Generates branded Excel workbook and returns the workbook plus base64 string.
 */
export function generateReportExcel(
  report: FinanceReport,
  companyName: string = "Builtraa"
): { wb: XLSX.WorkBook; base64: string; filename: string } {
  const wb = XLSX.utils.book_new();

  const headerRows = buildBrandedExcelHeader({
    companyName,
    reportTitle: report.title,
    subtitle: report.subtitle ?? undefined,
    meta: report.meta,
  });

  const rows: (string | number)[][] = [...headerRows];

  // Summary Metrics
  if (report.cards.length) {
    rows.push(report.cards.map((c) => c.label));
    rows.push(report.cards.map((c) => c.value));
    rows.push([]);
  }

  // Table Sections
  for (const section of report.sections) {
    rows.push([section.title]);
    if (section.columns.length) {
      rows.push(section.columns.map((c) => c.label));
      for (const r of section.rows) {
        rows.push(
          section.columns.map((c) => {
            const v = r.cells[c.key];
            return typeof v === "number" ? v : v == null ? "" : String(v);
          })
        );
      }
    }
    for (const p of section.paragraphs ?? []) rows.push([p]);
    rows.push([]);
  }

  rows.push(["Underwritten on Builtraa."]);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = autoFitColumnWidths(rows);

  XLSX.utils.book_append_sheet(wb, ws, "Report");
  const filename = `${slug(report.title)}.xlsx`;
  const base64 = getExcelBase64(wb);
  return { wb, base64, filename };
}

/**
 * Downloads the branded Excel workbook to the browser.
 */
export function exportReportExcel(report: FinanceReport, companyName: string = "Builtraa") {
  const { wb, filename } = generateReportExcel(report, companyName);
  downloadExcelWorkbook(wb, filename);
}
