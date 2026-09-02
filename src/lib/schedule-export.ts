import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import logoAsset from "@/assets/buildos-logo.png.asset.json";

type TaskType = "build" | "material_order" | "inspection" | "milestone" | "draw_request";

type Task = {
  phase: string;
  name: string;
  task_type: TaskType;
  start_date: string;
  end_date: string;
  duration_days: number;
  status: string;
};

type Schedule = {
  title: string;
  start_date: string;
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
  return new Date(iso + "T00:00:00Z").toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function daysBetween(a: string, b: string) {
  return Math.round(
    (new Date(b + "T00:00:00Z").getTime() - new Date(a + "T00:00:00Z").getTime()) / 86400000,
  );
}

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

export async function exportScheduleToPdf({
  schedule,
  tasks,
  address,
}: {
  schedule: Schedule;
  tasks: Task[];
  address: string;
}) {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const W = doc.internal.pageSize.getWidth();
  const margin = 40;

  const minStart = tasks.reduce(
    (a, b) => (a < b.start_date ? a : b.start_date),
    schedule.start_date,
  );
  const maxEnd = tasks.reduce((a, b) => (a > b.end_date ? a : b.end_date), schedule.start_date);
  const totalDays = tasks.length ? daysBetween(minStart, maxEnd) + 1 : 0;

  // ===== Header =====
  const logo = await loadLogo();
  if (logo) {
    try {
      doc.addImage(logo, "PNG", margin, margin - 4, 36, 36);
    } catch {
      // ignore
    }
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(20, 20, 20);
  doc.text("BUILDOS", margin + 48, margin + 12);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(110, 110, 110);
  doc.text("CONSTRUCTION SCHEDULE", margin + 48, margin + 26);

  // Right-aligned project metadata
  const rightX = W - margin;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(20, 20, 20);
  doc.text(address || schedule.title, rightX, margin + 6, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(110, 110, 110);
  doc.text(
    `${fmt(minStart)} → ${fmt(maxEnd)}  ·  ${totalDays} days  ·  ${tasks.length} tasks`,
    rightX,
    margin + 22,
    { align: "right" },
  );
  doc.text(`Generated ${new Date().toLocaleDateString()}`, rightX, margin + 36, {
    align: "right",
  });

  // Divider
  doc.setDrawColor(220, 220, 220);
  doc.setLineWidth(0.5);
  doc.line(margin, margin + 48, W - margin, margin + 48);

  // ===== Legend =====
  let lx = margin;
  const ly = margin + 64;
  doc.setFontSize(8);
  (Object.keys(TYPE_LABEL) as TaskType[]).forEach((k) => {
    const [r, g, b] = TYPE_RGB[k];
    doc.setFillColor(r, g, b);
    doc.rect(lx, ly - 6, 8, 8, "F");
    doc.setTextColor(60, 60, 60);
    doc.text(TYPE_LABEL[k], lx + 12, ly);
    lx += doc.getTextWidth(TYPE_LABEL[k]) + 28;
  });

  // ===== Group by phase =====
  const phaseMap = new Map<string, Task[]>();
  for (const t of tasks) {
    if (!phaseMap.has(t.phase)) phaseMap.set(t.phase, []);
    phaseMap.get(t.phase)!.push(t);
  }

  let cursorY = ly + 18;

  for (const [phase, items] of phaseMap) {
    const phaseStart = items.reduce((a, b) => (a < b.start_date ? a : b.start_date), items[0].start_date);
    const phaseEnd = items.reduce((a, b) => (a > b.end_date ? a : b.end_date), items[0].end_date);
    const phaseDuration = daysBetween(phaseStart, phaseEnd) + 1;

    autoTable(doc, {
      startY: cursorY,
      margin: { left: margin, right: margin },
      head: [[
        { content: phase.toUpperCase(), styles: { halign: "left" } },
        { content: `${fmt(phaseStart)} → ${fmt(phaseEnd)}  ·  ${phaseDuration}d  ·  ${items.length} tasks`, styles: { halign: "right" } },
      ]],
      body: [],
      theme: "plain",
      headStyles: {
        fillColor: [245, 245, 245],
        textColor: [20, 20, 20],
        fontStyle: "bold",
        fontSize: 10,
        cellPadding: { top: 6, right: 8, bottom: 6, left: 8 },
        lineWidth: { top: 0, bottom: 0.5, left: 0, right: 0 },
        lineColor: [200, 200, 200],
      },
    });

    cursorY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

    autoTable(doc, {
      startY: cursorY,
      margin: { left: margin, right: margin },
      head: [["Type", "Task", "Start", "End", "Days", "Status"]],
      body: items.map((t) => {
        const label = TYPE_LABEL[t.task_type];
        const prefix =
          t.task_type === "material_order" ? "ORDER: "
          : t.task_type === "inspection" ? "INSPECTION: "
          : t.task_type === "milestone" ? "★ "
          : t.task_type === "draw_request" ? "DRAW: "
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
        font: "helvetica",
        fontSize: 9,
        cellPadding: 5,
        lineColor: [230, 230, 230],
        lineWidth: 0.25,
      },
      headStyles: {
        fillColor: [255, 255, 255],
        textColor: [120, 120, 120],
        fontStyle: "normal",
        fontSize: 8,
      },
      columnStyles: {
        0: { cellWidth: 60 },
        1: { cellWidth: "auto" },
        2: { cellWidth: 70 },
        3: { cellWidth: 70 },
        4: { cellWidth: 36, halign: "right" },
        5: { cellWidth: 60 },
      },
      didParseCell: (data) => {
        if (data.section !== "body" || data.column.index !== 0) return;
        const t = items[data.row.index];
        const [r, g, b] = TYPE_RGB[t.task_type];
        data.cell.styles.fillColor = [r, g, b];
        data.cell.styles.textColor = [255, 255, 255];
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.halign = "center";
        data.cell.styles.fontSize = 7;
      },
    });

    cursorY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14;
  }

  // ===== Footer on every page =====
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    const H = doc.internal.pageSize.getHeight();
    doc.setDrawColor(230, 230, 230);
    doc.line(margin, H - 32, W - margin, H - 32);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(140, 140, 140);
    doc.text("Underwritten on BuildOS. · Construction Schedule", margin, H - 18);
    doc.text(`Page ${i} of ${pageCount}`, W - margin, H - 18, { align: "right" });
  }

  const safeName = (address || schedule.title || "schedule").replace(/[^\w\-]+/g, "_");
  doc.save(`${safeName}_schedule.pdf`);
}
