/** Branded PDF and Excel exports for any Finance report. */
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import logoAsset from "@/assets/buildos-logo.png.asset.json";
import { usd, type FinanceReport, type ReportRow, type ReportSection } from "./types";

const INK: [number, number, number] = [24, 26, 34];
const MUTED: [number, number, number] = [120, 124, 138];
const RULE: [number, number, number] = [225, 227, 235];
const BAND: [number, number, number] = [244, 245, 250];

const slug = (s: string) =>
  (s || "finance-report").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();

async function loadLogo(): Promise<string | null> {
  try {
    const r = await fetch(logoAsset.url);
    if (!r.ok) return null;
    const blob = await r.blob();
    return await new Promise<string>((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

const cellText = (section: ReportSection, row: ReportRow, key: string) => {
  const col = section.columns.find((c) => c.key === key);
  const v = row.cells[key];
  if (v == null || v === "") return "";
  if (col?.money && typeof v === "number") return usd(v);
  return String(v);
};

export async function exportReportPdf(report: FinanceReport, companyHeader: string[]) {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 44;

  const logo = await loadLogo();
  if (logo) {
    try {
      doc.addImage(logo, "PNG", margin, margin - 4, 32, 32);
    } catch {
      /* ignore */
    }
  }
  doc.setFont("helvetica", "bold").setFontSize(15).setTextColor(...INK);
  doc.text("BUILDOS", margin + 42, margin + 9);
  doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...MUTED);
  doc.text(report.title.toUpperCase(), margin + 42, margin + 22);
  companyHeader.slice(0, 3).forEach((l, i) => {
    doc.text(l, pageW - margin, margin + 2 + i * 11, { align: "right" });
  });

  doc.setDrawColor(...RULE).setLineWidth(0.8);
  doc.line(margin, margin + 38, pageW - margin, margin + 38);

  let y = margin + 58;
  doc.setFont("helvetica", "bold").setFontSize(13).setTextColor(...INK);
  doc.text(report.subtitle ?? report.title, margin, y);
  y += 16;
  doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...MUTED);
  for (const m of report.meta) {
    doc.text(`${m.label}: ${m.value}`, margin, y);
    y += 11;
  }
  y += 6;

  if (report.cards.length) {
    autoTable(doc, {
      startY: y,
      head: [report.cards.map((c) => c.label.toUpperCase())],
      body: [report.cards.map((c) => c.value)],
      theme: "grid",
      styles: { fontSize: 8, cellPadding: 5 },
      headStyles: { fillColor: BAND, textColor: MUTED, fontSize: 6.5 },
      bodyStyles: { textColor: INK, fontStyle: "bold" },
      margin: { left: margin, right: margin },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;
  }

  for (const section of report.sections) {
    doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(...INK);
    doc.text(section.title, margin, y);
    y += 6;
    if (section.columns.length && section.rows.length) {
      autoTable(doc, {
        startY: y + 4,
        head: [section.columns.map((c) => c.label.toUpperCase())],
        body: section.rows.map((r) => section.columns.map((c) => cellText(section, r, c.key))),
        theme: "plain",
        styles: { fontSize: 8, cellPadding: 4, textColor: INK },
        headStyles: { fontSize: 6.5, textColor: MUTED, fillColor: BAND },
        columnStyles: Object.fromEntries(
          section.columns.map((c, i) => [i, { halign: c.money ? "right" : "left" }]),
        ) as Record<number, { halign: "left" | "right" }>,
        didParseCell: (data) => {
          const row = section.rows[data.row.index];
          if (data.section === "body" && row && (row.kind === "subtotal" || row.kind === "total")) {
            data.cell.styles.fontStyle = "bold";
            data.cell.styles.fillColor = BAND;
          }
        },
        margin: { left: margin, right: margin },
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14;
    }
    for (const p of section.paragraphs ?? []) {
      doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...MUTED);
      const lines = doc.splitTextToSize(p, pageW - margin * 2);
      if (y > doc.internal.pageSize.getHeight() - 80) {
        doc.addPage();
        y = margin;
      }
      doc.text(lines, margin, y);
      y += lines.length * 11 + 8;
    }
    if (y > doc.internal.pageSize.getHeight() - 100) {
      doc.addPage();
      y = margin;
    }
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal").setFontSize(7.5).setTextColor(...MUTED);
    doc.text("Underwritten on BuildOS.", margin, doc.internal.pageSize.getHeight() - 28);
    doc.text(`${i} / ${pages}`, pageW - margin, doc.internal.pageSize.getHeight() - 28, { align: "right" });
  }

  doc.save(`${slug(report.title)}.pdf`);
}

export function exportReportExcel(report: FinanceReport, companyName: string) {
  const wb = XLSX.utils.book_new();
  const head: (string | number)[][] = [
    ["BuildOS", report.title],
    [companyName, report.subtitle ?? ""],
    ...report.meta.map((m) => [m.label, m.value] as (string | number)[]),
    [],
    report.cards.map((c) => c.label),
    report.cards.map((c) => c.value),
    [],
  ];
  const rows: (string | number)[][] = [...head];
  for (const section of report.sections) {
    rows.push([section.title]);
    if (section.columns.length) {
      rows.push(section.columns.map((c) => c.label));
      for (const r of section.rows) {
        rows.push(
          section.columns.map((c) => {
            const v = r.cells[c.key];
            return typeof v === "number" ? v : v == null ? "" : String(v);
          }),
        );
      }
    }
    for (const p of section.paragraphs ?? []) rows.push([p]);
    rows.push([]);
  }
  rows.push(["Underwritten on BuildOS."]);
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, "Report");
  XLSX.writeFile(wb, `${slug(report.title)}.xlsx`);
}
