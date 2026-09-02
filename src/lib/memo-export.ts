import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import logoAsset from "@/assets/buildos-logo.png.asset.json";

const BRAND_DEEP: [number, number, number] = [40, 48, 110];
const BRAND: [number, number, number] = [66, 82, 168];
const INK: [number, number, number] = [24, 26, 34];
const MUTED: [number, number, number] = [120, 124, 138];
const RULE: [number, number, number] = [225, 227, 235];

export type MemoSourceUse = { label: string; amount: number; note?: string };
export type MemoDoc = {
  headline: string;
  deal_summary: string;
  strategy: string;
  sources_and_uses: { sources: MemoSourceUse[]; uses: MemoSourceUse[] };
  returns: { metrics: { label: string; value: string }[]; narrative: string };
  risks: { title: string; description: string; mitigation: string; severity?: string }[];
  recommendation: { call: string; rationale: string };
  generated_at?: string;
};
export type DeckDoc = { slides: { title: string; bullets: string[] }[]; generated_at?: string };

const money = (n: number | null | undefined) =>
  n == null || !Number.isFinite(Number(n))
    ? "—"
    : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(Number(n));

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

function slug(s: string) {
  return (s || "document").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
}

/** Triggers a browser download of a generated PDF. */
function download(doc: jsPDF, filename: string) {
  const blob = doc.output("blob");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

type Ctx = {
  doc: jsPDF;
  pageW: number;
  pageH: number;
  margin: number;
  y: number;
};

async function startDoc(kicker: string, propertyLine: string, title: string): Promise<Ctx> {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 48;

  const logo = await loadLogo();
  if (logo) {
    try {
      doc.addImage(logo, "PNG", margin, margin - 4, 34, 34);
    } catch {
      /* ignore */
    }
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(...INK);
  doc.text("BUILDOS", margin + 44, margin + 10);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text(kicker.toUpperCase(), margin + 44, margin + 23);

  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.8);
  doc.line(margin, margin + 40, pageW - margin, margin + 40);

  let y = margin + 66;
  if (propertyLine) {
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(propertyLine.toUpperCase(), margin, y);
    y += 16;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.setTextColor(...BRAND_DEEP);
  const titleLines = doc.splitTextToSize(title, pageW - margin * 2);
  doc.text(titleLines, margin, y);
  y += titleLines.length * 20 + 8;

  return { doc, pageW, pageH, margin, y };
}

function ensureSpace(ctx: Ctx, needed: number) {
  if (ctx.y + needed > ctx.pageH - 70) {
    ctx.doc.addPage();
    ctx.y = ctx.margin;
  }
}

function sectionHeading(ctx: Ctx, label: string) {
  ensureSpace(ctx, 40);
  ctx.doc.setFont("helvetica", "bold");
  ctx.doc.setFontSize(9);
  ctx.doc.setTextColor(...BRAND);
  ctx.doc.text(label.toUpperCase(), ctx.margin, ctx.y);
  ctx.y += 6;
  ctx.doc.setDrawColor(...RULE);
  ctx.doc.setLineWidth(0.6);
  ctx.doc.line(ctx.margin, ctx.y, ctx.pageW - ctx.margin, ctx.y);
  ctx.y += 14;
}

function paragraph(ctx: Ctx, text: string, opts?: { size?: number; color?: [number, number, number]; bold?: boolean }) {
  if (!text) return;
  const size = opts?.size ?? 10;
  ctx.doc.setFont("helvetica", opts?.bold ? "bold" : "normal");
  ctx.doc.setFontSize(size);
  ctx.doc.setTextColor(...(opts?.color ?? INK));
  const lines = ctx.doc.splitTextToSize(text, ctx.pageW - ctx.margin * 2);
  const lineH = size * 1.45;
  for (const line of lines) {
    ensureSpace(ctx, lineH);
    ctx.doc.text(line, ctx.margin, ctx.y);
    ctx.y += lineH;
  }
  ctx.y += 6;
}

function finish(ctx: Ctx, generatedAt?: string) {
  const total = ctx.doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    ctx.doc.setPage(p);
    ctx.doc.setDrawColor(...RULE);
    ctx.doc.setLineWidth(0.6);
    ctx.doc.line(ctx.margin, ctx.pageH - 52, ctx.pageW - ctx.margin, ctx.pageH - 52);
    ctx.doc.setFont("helvetica", "normal");
    ctx.doc.setFontSize(8);
    ctx.doc.setTextColor(...MUTED);
    const when = generatedAt ? new Date(generatedAt).toLocaleString() : new Date().toLocaleString();
    ctx.doc.text(`Generated ${when}`, ctx.margin, ctx.pageH - 36);
    ctx.doc.text("Underwritten on BuildOS.", ctx.pageW / 2, ctx.pageH - 36, { align: "center" });
    ctx.doc.text(`Page ${p} of ${total}`, ctx.pageW - ctx.margin, ctx.pageH - 36, { align: "right" });
  }
}

export async function exportMemoPdf(memo: MemoDoc, propertyLine: string) {
  const ctx = await startDoc("Development Memo", propertyLine, memo.headline || "Development Memo");
  const { doc } = ctx;

  // Recommendation chip
  ensureSpace(ctx, 30);
  doc.setFillColor(...BRAND);
  doc.roundedRect(ctx.margin, ctx.y - 11, 74, 18, 4, 4, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(255, 255, 255);
  doc.text(String(memo.recommendation?.call ?? "").toUpperCase(), ctx.margin + 37, ctx.y + 1.5, { align: "center" });
  ctx.y += 26;

  sectionHeading(ctx, "Deal Summary");
  paragraph(ctx, memo.deal_summary);

  sectionHeading(ctx, "Strategy");
  paragraph(ctx, memo.strategy);

  sectionHeading(ctx, "Sources & Uses");
  const sources = memo.sources_and_uses?.sources ?? [];
  const uses = memo.sources_and_uses?.uses ?? [];
  const sumSources = sources.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const sumUses = uses.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const suRows = [
    ...sources.map((r) => ["Source", r.note ? `${r.label} — ${r.note}` : r.label, money(r.amount)]),
    ["", "Total sources", money(sumSources)],
    ...uses.map((r) => ["Use", r.note ? `${r.label} — ${r.note}` : r.label, money(r.amount)]),
    ["", "Total uses", money(sumUses)],
  ];
  autoTable(doc, {
    startY: ctx.y,
    margin: { left: ctx.margin, right: ctx.margin },
    head: [["Type", "Line", "Amount"]],
    body: suRows,
    theme: "grid",
    styles: { font: "helvetica", fontSize: 9, cellPadding: 5, textColor: INK, lineColor: RULE },
    headStyles: { fillColor: BRAND_DEEP, textColor: [255, 255, 255], fontSize: 8 },
    columnStyles: { 0: { cellWidth: 60 }, 2: { halign: "right", cellWidth: 90 } },
  });
  ctx.y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 22;

  sectionHeading(ctx, "Returns");
  const metrics = memo.returns?.metrics ?? [];
  if (metrics.length) {
    autoTable(doc, {
      startY: ctx.y,
      margin: { left: ctx.margin, right: ctx.margin },
      head: [metrics.map((m) => m.label)],
      body: [metrics.map((m) => m.value)],
      theme: "grid",
      styles: { font: "helvetica", fontSize: 10, cellPadding: 6, halign: "center", textColor: INK, lineColor: RULE },
      headStyles: { fillColor: [247, 248, 251], textColor: MUTED, fontSize: 8 },
    });
    ctx.y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 16;
  }
  paragraph(ctx, memo.returns?.narrative ?? "");

  sectionHeading(ctx, "Risks & Mitigants");
  for (const r of memo.risks ?? []) {
    paragraph(ctx, `${r.title}${r.severity ? ` (${String(r.severity).toUpperCase()})` : ""}`, { bold: true, size: 10 });
    paragraph(ctx, r.description, { size: 9.5 });
    paragraph(ctx, `Mitigation: ${r.mitigation}`, { size: 9, color: MUTED });
  }

  sectionHeading(ctx, "Recommendation");
  paragraph(ctx, `${memo.recommendation?.call ?? ""} — ${memo.recommendation?.rationale ?? ""}`);

  finish(ctx, memo.generated_at);
  download(doc, `buildos-development-memo-${slug(propertyLine)}.pdf`);
}

export async function exportDeckPdf(deck: DeckDoc, propertyLine: string) {
  const ctx = await startDoc("Capital Partner Pitch Deck", propertyLine, "Pitch Deck Outline");
  const { doc } = ctx;

  deck.slides.forEach((s, i) => {
    sectionHeading(ctx, `Slide ${i + 1} — ${s.title}`);
    for (const b of s.bullets) {
      const lines = doc.splitTextToSize(b, ctx.pageW - ctx.margin * 2 - 14);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.setTextColor(...INK);
      lines.forEach((line: string, idx: number) => {
        ensureSpace(ctx, 15);
        if (idx === 0) {
          doc.setFillColor(...BRAND);
          doc.circle(ctx.margin + 3, ctx.y - 3, 2, "F");
        }
        doc.text(line, ctx.margin + 14, ctx.y);
        ctx.y += 14.5;
      });
      ctx.y += 3;
    }
    ctx.y += 8;
  });

  finish(ctx, deck.generated_at);
  download(doc, `buildos-pitch-deck-${slug(propertyLine)}.pdf`);
}
