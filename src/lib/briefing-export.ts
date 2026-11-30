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

const BRAND_DEEP = PDF_COLORS.BRAND_DEEP;
const INK = PDF_COLORS.INK;
const MUTED = PDF_COLORS.MUTED;
const RULE = PDF_COLORS.RULE;
const ZEBRA = PDF_COLORS.ZEBRA;

type Alert = {
  severity: string;
  entity_kind: string;
  entity_label: string;
  title: string;
  detail: string;
};

type Action = {
  priority: string;
  entity_kind: string;
  entity_label: string;
  action: string;
  why: string;
};

export type BriefingForExport = {
  briefing_date: string;
  greeting?: string | null;
  summary?: string | null;
  alerts?: Alert[] | null;
  actions?: Action[] | null;
  stats?: Record<string, number> | null;
  completed_at?: string | null;
};

const prettyDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });

const lastY = (doc: jsPDF) =>
  (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

export async function exportBriefingToPdf(briefing: BriefingForExport) {
  const doc = await createBrandedPdf({ unit: "pt", format: "letter" });
  const fontName = getActiveBrandFont(doc);
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 48;

  const logo = await loadBuildOsLogo();
  let y = drawBrandedHeader(doc, {
    documentType: "Foreman Portfolio Briefing",
    documentSubtitle: `${(briefing.alerts ?? []).length} alerts  ·  ${(briefing.actions ?? []).length} suggested actions`,
    propertyLine: `Review Date: ${prettyDate(briefing.briefing_date)}`,
    margin,
    logoDataUrl: logo,
  });

  const wrap = (text: string, size: number, color: [number, number, number]) => {
    doc.setFont(fontName, "normal");
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(text, pageW - margin * 2);
    doc.text(lines, margin, y);
    y += lines.length * (size + 4) + 8;
  };

  if (briefing.greeting) wrap(briefing.greeting, 10, INK);
  if (briefing.summary) wrap(briefing.summary, 10, MUTED);

  const stats = briefing.stats ?? {};
  const statRows = [
    ["Deals", String(stats.deals ?? 0)],
    ["Schedules", String(stats.schedules ?? 0)],
    ["Estimates", String(stats.estimates ?? 0)],
    ["Overdue schedule tasks", String(stats.overdue_schedule_tasks ?? 0)],
    [
      "Open items",
      String((stats.open_checklist_items ?? 0) + (stats.open_project_tasks ?? 0)),
    ],
  ];

  autoTable(doc, {
    startY: y,
    head: [[{ content: "PORTFOLIO SNAPSHOT", colSpan: 2, styles: { fontStyle: "bold" } }]],
    body: statRows,
    theme: "striped",
    styles: { font: fontName, fontSize: 9, textColor: INK, lineColor: RULE, lineWidth: 0.25 },
    alternateRowStyles: { fillColor: ZEBRA },
    headStyles: { font: fontName, fillColor: BRAND_DEEP, textColor: [255, 255, 255], fontSize: 9, fontStyle: "bold" },
    columnStyles: { 1: { halign: "right" } },
    margin: { left: margin, right: margin },
  });
  y = lastY(doc) + 24;

  const alerts = briefing.alerts ?? [];
  autoTable(doc, {
    startY: y,
    head: [
      [{ content: `ALERTS (${alerts.length})`, colSpan: 3, styles: { fontStyle: "bold" } }],
      ["Severity", "Item", "Finding"],
    ],
    body: alerts.length
      ? alerts.map((a) => [
          String(a.severity ?? "").toUpperCase(),
          `${a.entity_kind ?? ""}\n${a.entity_label ?? ""}`,
          `${a.title ?? ""}\n${a.detail ?? ""}`,
        ])
      : [["—", "—", "Nothing needed attention on this review."]],
    theme: "striped",
    styles: {
      font: fontName,
      fontSize: 8.5,
      cellPadding: { top: 6, right: 6, bottom: 6, left: 6 },
      textColor: INK,
      lineColor: RULE,
      lineWidth: 0.25,
      valign: "top",
    },
    alternateRowStyles: { fillColor: ZEBRA },
    headStyles: { font: fontName, fillColor: BRAND_DEEP, textColor: [255, 255, 255], fontSize: 8.5, fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 62 }, 1: { cellWidth: 130 } },
    margin: { left: margin, right: margin },
  });
  y = lastY(doc) + 24;

  const actions = briefing.actions ?? [];
  autoTable(doc, {
    startY: y,
    head: [
      [{ content: `SUGGESTED ACTIONS (${actions.length})`, colSpan: 3, styles: { fontStyle: "bold" } }],
      ["Priority", "Item", "Action"],
    ],
    body: actions.length
      ? actions.map((a) => [
          String(a.priority ?? "").toUpperCase(),
          `${a.entity_kind ?? ""}\n${a.entity_label ?? ""}`,
          `${a.action ?? ""}\n${a.why ?? ""}`,
        ])
      : [["—", "—", "No actions recommended."]],
    theme: "striped",
    styles: {
      font: fontName,
      fontSize: 8.5,
      cellPadding: { top: 6, right: 6, bottom: 6, left: 6 },
      textColor: INK,
      lineColor: RULE,
      lineWidth: 0.25,
      valign: "top",
    },
    alternateRowStyles: { fillColor: ZEBRA },
    headStyles: { font: fontName, fillColor: BRAND_DEEP, textColor: [255, 255, 255], fontSize: 8.5, fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 62 }, 1: { cellWidth: 130 } },
    margin: { left: margin, right: margin },
  });

  drawBrandedFooters(doc, {
    documentTitle: "Foreman Portfolio Briefing",
    generatedAt: briefing.completed_at || undefined,
    confidential: true,
    margin,
  });

  downloadAndReturnPdfBlob(doc, `builtraa-portfolio-review-${briefing.briefing_date}.pdf`);
}
