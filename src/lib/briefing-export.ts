import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import logoAsset from "@/assets/buildos-logo.png.asset.json";

const BRAND_DEEP: [number, number, number] = [40, 48, 110];
const INK: [number, number, number] = [24, 26, 34];
const MUTED: [number, number, number] = [120, 124, 138];
const RULE: [number, number, number] = [225, 227, 235];
const ZEBRA: [number, number, number] = [247, 248, 251];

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
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 48;

  const logo = await loadLogo();
  if (logo) {
    try {
      doc.addImage(logo, "PNG", margin, margin - 4, 34, 34);
    } catch {
      // ignore
    }
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(...INK);
  doc.text("BUILDOS", margin + 44, margin + 10);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text("FULL PORTFOLIO REVIEW BY FOREMAN", margin + 44, margin + 23);

  const rightX = pageW - margin;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(...INK);
  doc.text(prettyDate(briefing.briefing_date), rightX, margin + 6, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text(
    `${(briefing.alerts ?? []).length} alerts  ·  ${(briefing.actions ?? []).length} suggested actions`,
    rightX,
    margin + 21,
    { align: "right" },
  );

  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.5);
  doc.line(margin, margin + 38, pageW - margin, margin + 38);

  let y = margin + 60;
  const wrap = (text: string, size: number, color: [number, number, number]) => {
    doc.setFont("helvetica", "normal");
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
    styles: { fontSize: 9, textColor: INK, lineColor: RULE, lineWidth: 0.25 },
    alternateRowStyles: { fillColor: ZEBRA },
    headStyles: { fillColor: BRAND_DEEP, textColor: [255, 255, 255], fontSize: 9 },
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
      fontSize: 8.5,
      cellPadding: { top: 6, right: 6, bottom: 6, left: 6 },
      textColor: INK,
      lineColor: RULE,
      lineWidth: 0.25,
      valign: "top",
    },
    alternateRowStyles: { fillColor: ZEBRA },
    headStyles: { fillColor: BRAND_DEEP, textColor: [255, 255, 255], fontSize: 8.5 },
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
      fontSize: 8.5,
      cellPadding: { top: 6, right: 6, bottom: 6, left: 6 },
      textColor: INK,
      lineColor: RULE,
      lineWidth: 0.25,
      valign: "top",
    },
    alternateRowStyles: { fillColor: ZEBRA },
    headStyles: { fillColor: BRAND_DEEP, textColor: [255, 255, 255], fontSize: 8.5 },
    columnStyles: { 0: { cellWidth: 62 }, 1: { cellWidth: 130 } },
    margin: { left: margin, right: margin },
  });

  // Footer on every page
  const pages = doc.getNumberOfPages();
  const pageH = doc.internal.pageSize.getHeight();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...RULE);
    doc.setLineWidth(0.5);
    doc.line(margin, pageH - 46, pageW - margin, pageH - 46);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text("Underwritten on BuildOS.", margin, pageH - 32);
    doc.text(`Page ${p} of ${pages}`, pageW - margin, pageH - 32, { align: "right" });
  }

  doc.save(`buildos-portfolio-review-${briefing.briefing_date}.pdf`);
}
