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

export type TaskType = "build" | "material_order" | "inspection" | "milestone" | "draw_request";

export type ScheduleTask = {
  phase: string;
  name: string;
  task_type: TaskType;
  start_date: string;
  end_date: string;
  duration_days: number;
  status: string;
};

export type ScheduleInfo = {
  title: string;
  start_date: string;
};

export type ScheduleExportOpts = {
  schedule: ScheduleInfo;
  tasks: ScheduleTask[];
  address: string;
  companyName?: string;
};

const TYPE_LABEL: Record<TaskType, string> = {
  build: "BUILD",
  material_order: "ORDER",
  inspection: "INSPECT",
  milestone: "MILESTONE",
  draw_request: "DRAW",
};

const TYPE_RGB: Record<TaskType, [number, number, number]> = {
  build: [56, 130, 200],
  material_order: [217, 142, 32],
  inspection: [200, 64, 80],
  milestone: [128, 90, 200],
  draw_request: [34, 160, 100],
};

function fmt(iso: string) {
  if (!iso) return "—";
  const dateStr = String(iso).slice(0, 10);
  return new Date(`${dateStr}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function daysBetween(a: string, b: string) {
  return Math.round(
    (new Date(b + "T00:00:00Z").getTime() - new Date(a + "T00:00:00Z").getTime()) / 86400000
  );
}

/**
 * Builds the branded PDF jsPDF instance and returns doc + base64 string.
 */
export async function generateSchedulePdf({
  schedule,
  tasks,
  address,
  companyName = "Builtraa",
}: ScheduleExportOpts): Promise<{ doc: jsPDF; base64: string; filename: string }> {
  const doc = await createBrandedPdf({ unit: "pt", format: "letter" });
  const fontName = getActiveBrandFont(doc);
  const W = doc.internal.pageSize.getWidth();
  const margin = 48;

  const minStart = tasks.reduce(
    (a, b) => (a < b.start_date ? a : b.start_date),
    schedule.start_date || new Date().toISOString().slice(0, 10)
  );
  const maxEnd = tasks.reduce(
    (a, b) => (a > b.end_date ? a : b.end_date),
    schedule.start_date || new Date().toISOString().slice(0, 10)
  );
  const totalDays = tasks.length ? daysBetween(minStart, maxEnd) + 1 : 0;

  const logo = await loadBuildOsLogo();
  let cursorY = drawBrandedHeader(doc, {
    documentType: "Master Construction Schedule",
    documentSubtitle: companyName,
    propertyLine: address || schedule.title,
    margin,
    logoDataUrl: logo,
  });

  // Summary Metrics Banner
  doc.setFont(fontName, "bold").setFontSize(13).setTextColor(...PDF_COLORS.INK);
  doc.text(schedule.title || "Project Schedule", margin, cursorY);
  cursorY += 16;

  doc.setFont(fontName, "normal").setFontSize(8.5).setTextColor(...PDF_COLORS.MUTED);
  const metaText = [
    `Timeline: ${fmt(minStart)} → ${fmt(maxEnd)}`,
    `Total Duration: ${totalDays} calendar days`,
    `Total Tasks: ${tasks.length} items`,
  ].join("   ·   ");
  doc.text(metaText, margin, cursorY);
  cursorY += 14;

  // Legend Bar
  let lx = margin;
  const ly = cursorY + 6;
  doc.setFontSize(7.5);
  (Object.keys(TYPE_LABEL) as TaskType[]).forEach((k) => {
    const [r, g, b] = TYPE_RGB[k];
    doc.setFillColor(r, g, b);
    doc.rect(lx, ly - 6, 8, 8, "F");
    doc.setTextColor(...PDF_COLORS.INK);
    doc.text(TYPE_LABEL[k], lx + 12, ly);
    lx += doc.getTextWidth(TYPE_LABEL[k]) + 24;
  });
  cursorY = ly + 18;

  // Group tasks by Phase
  const phaseMap = new Map<string, ScheduleTask[]>();
  for (const t of tasks) {
    if (!phaseMap.has(t.phase)) phaseMap.set(t.phase, []);
    phaseMap.get(t.phase)!.push(t);
  }

  for (const [phase, items] of phaseMap) {
    if (cursorY > doc.internal.pageSize.getHeight() - 90) {
      doc.addPage();
      cursorY = margin;
    }

    const phaseStart = items.reduce(
      (a, b) => (a < b.start_date ? a : b.start_date),
      items[0].start_date
    );
    const phaseEnd = items.reduce(
      (a, b) => (a > b.end_date ? a : b.end_date),
      items[0].end_date
    );
    const phaseDuration = daysBetween(phaseStart, phaseEnd) + 1;

    autoTable(doc, {
      startY: cursorY,
      margin: { left: margin, right: margin },
      head: [
        [
          { content: phase.toUpperCase(), styles: { halign: "left" } },
          {
            content: `${fmt(phaseStart)} → ${fmt(phaseEnd)}  ·  ${phaseDuration}d  ·  ${items.length} tasks`,
            styles: { halign: "right" },
          },
        ],
      ],
      body: [],
      theme: "plain",
      headStyles: {
        font: fontName,
        fillColor: PDF_COLORS.ZEBRA,
        textColor: PDF_COLORS.BRAND_DEEP,
        fontStyle: "bold",
        fontSize: 9,
        cellPadding: { top: 5, right: 6, bottom: 5, left: 6 },
        lineWidth: { top: 0, bottom: 0.5, left: 0, right: 0 },
        lineColor: PDF_COLORS.RULE,
      },
    });

    cursorY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

    autoTable(doc, {
      startY: cursorY,
      margin: { left: margin, right: margin },
      head: [["Type", "Task", "Start", "End", "Days", "Status"]],
      body: items.map((t) => {
        const label = TYPE_LABEL[t.task_type] || t.task_type;
        const prefix =
          t.task_type === "material_order"
            ? "ORDER: "
            : t.task_type === "inspection"
            ? "INSPECT: "
            : t.task_type === "milestone"
            ? "★ "
            : t.task_type === "draw_request"
            ? "DRAW: "
            : "";
        return [
          label,
          `${prefix}${t.name}`,
          fmt(t.start_date),
          fmt(t.end_date),
          String(t.duration_days),
          t.status,
        ];
      }),
      styles: {
        font: fontName,
        fontSize: 8.5,
        cellPadding: 4,
        lineColor: PDF_COLORS.RULE,
        lineWidth: 0.25,
        textColor: PDF_COLORS.INK,
      },
      headStyles: {
        font: fontName,
        fillColor: [255, 255, 255],
        textColor: PDF_COLORS.MUTED,
        fontStyle: "bold",
        fontSize: 7.5,
      },
      columnStyles: {
        0: { cellWidth: 55 },
        1: { cellWidth: "auto" },
        2: { cellWidth: 65 },
        3: { cellWidth: 65 },
        4: { cellWidth: 35, halign: "right" },
        5: { cellWidth: 55 },
      },
      didParseCell: (data) => {
        if (data.section !== "body" || data.column.index !== 0) return;
        const t = items[data.row.index];
        const [r, g, b] = TYPE_RGB[t.task_type] || [100, 100, 100];
        data.cell.styles.fillColor = [r, g, b];
        data.cell.styles.textColor = [255, 255, 255];
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.halign = "center";
        data.cell.styles.fontSize = 6.5;
      },
    });

    cursorY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 12;
  }

  drawBrandedFooters(doc, {
    documentTitle: `${schedule.title} · Master Schedule`,
    margin,
  });

  const safeName = (address || schedule.title || "schedule").replace(/[^\w\-]+/g, "_");
  const filename = `${safeName}_schedule.pdf`;
  const base64 = getPdfBase64(doc);
  return { doc, base64, filename };
}

/**
 * Downloads the branded PDF Schedule.
 */
export async function exportScheduleToPdf(opts: ScheduleExportOpts) {
  const { doc, filename } = await generateSchedulePdf(opts);
  downloadAndReturnPdfBlob(doc, filename);
}

/**
 * Generates branded Excel workbook for Construction Schedule.
 */
export function generateScheduleExcel({
  schedule,
  tasks,
  address,
  companyName = "Builtraa",
}: ScheduleExportOpts): { wb: XLSX.WorkBook; base64: string; filename: string } {
  const wb = XLSX.utils.book_new();

  const minStart = tasks.reduce(
    (a, b) => (a < b.start_date ? a : b.start_date),
    schedule.start_date || new Date().toISOString().slice(0, 10)
  );
  const maxEnd = tasks.reduce(
    (a, b) => (a > b.end_date ? a : b.end_date),
    schedule.start_date || new Date().toISOString().slice(0, 10)
  );
  const totalDays = tasks.length ? daysBetween(minStart, maxEnd) + 1 : 0;

  const headerRows = buildBrandedExcelHeader({
    companyName,
    reportTitle: "Master Construction Schedule",
    scopeOrProperty: address || schedule.title,
    subtitle: `${schedule.title} · ${fmt(minStart)} to ${fmt(maxEnd)} (${totalDays} calendar days)`,
    meta: [
      { label: "Total Tasks", value: tasks.length },
      { label: "Start Date", value: fmt(minStart) },
      { label: "Completion Date", value: fmt(maxEnd) },
    ],
  });

  const rows: (string | number)[][] = [...headerRows];

  // Group tasks by phase for clean tabular Excel
  const phaseMap = new Map<string, ScheduleTask[]>();
  for (const t of tasks) {
    if (!phaseMap.has(t.phase)) phaseMap.set(t.phase, []);
    phaseMap.get(t.phase)!.push(t);
  }

  for (const [phase, items] of phaseMap) {
    rows.push([`PHASE: ${phase.toUpperCase()}`]);
    rows.push(["Task Type", "Task Name", "Start Date", "End Date", "Duration (Days)", "Status"]);
    for (const item of items) {
      rows.push([
        TYPE_LABEL[item.task_type] || item.task_type,
        item.name,
        fmt(item.start_date),
        fmt(item.end_date),
        item.duration_days,
        item.status,
      ]);
    }
    rows.push([]);
  }

  rows.push(["Underwritten on Builtraa."]);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = autoFitColumnWidths(rows);

  XLSX.utils.book_append_sheet(wb, ws, "Schedule");
  const safeName = (address || schedule.title || "schedule").replace(/[^\w\-]+/g, "_");
  const filename = `${safeName}_schedule.xlsx`;
  const base64 = getExcelBase64(wb);
  return { wb, base64, filename };
}

/**
 * Downloads the branded Excel workbook for Construction Schedule.
 */
export function exportScheduleToExcel(opts: ScheduleExportOpts) {
  const { wb, filename } = generateScheduleExcel(opts);
  downloadExcelWorkbook(wb, filename);
}
