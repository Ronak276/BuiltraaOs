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
const BRAND = PDF_COLORS.BRAND;
const INK = PDF_COLORS.INK;
const MUTED = PDF_COLORS.MUTED;
const RULE = PDF_COLORS.RULE;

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

function slug(s: string) {
  return (s || "document").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
}

/** Triggers a browser download of a generated PDF. */
function download(doc: jsPDF, filename: string) {
  downloadAndReturnPdfBlob(doc, filename);
}

type Ctx = {
  doc: jsPDF;
  pageW: number;
  pageH: number;
  margin: number;
  y: number;
  fontName: string;
};

async function startDoc(kicker: string, propertyLine: string, title: string): Promise<Ctx> {
  const doc = await createBrandedPdf({ unit: "pt", format: "letter" });
  const fontName = getActiveBrandFont(doc);
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 48;

  const logo = await loadBuildOsLogo();
  let y = drawBrandedHeader(doc, {
    documentType: kicker,
    documentSubtitle: "Deal Analysis & Memo",
    propertyLine: propertyLine ? `Project: ${propertyLine}` : null,
    margin,
    logoDataUrl: logo,
  });

  doc.setFont(fontName, "bold");
  doc.setFontSize(16);
  doc.setTextColor(...BRAND_DEEP);
  const titleLines = doc.splitTextToSize(title, pageW - margin * 2);
  doc.text(titleLines, margin, y);
  y += titleLines.length * 19 + 8;

  return { doc, pageW, pageH, margin, y, fontName };
}

function ensureSpace(ctx: Ctx, needed: number) {
  if (ctx.y + needed > ctx.pageH - 64) {
    ctx.doc.addPage();
    ctx.y = ctx.margin + 10;
  }
}

function sectionHeading(ctx: Ctx, label: string) {
  ensureSpace(ctx, 40);
  ctx.doc.setFont(ctx.fontName, "bold");
  ctx.doc.setFontSize(9.5);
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
  const size = opts?.size ?? 9.5;
  ctx.doc.setFont(ctx.fontName, opts?.bold ? "bold" : "normal");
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
  drawBrandedFooters(ctx.doc, {
    documentTitle: "Development Memo",
    generatedAt,
    confidential: true,
    margin: ctx.margin,
  });
}

export async function exportMemoPdf(memo: MemoDoc, propertyLine: string) {
  const ctx = await startDoc("Development Memo", propertyLine, memo.headline || "Development Memo");
  const { doc } = ctx;

  // Recommendation chip
  ensureSpace(ctx, 30);
  doc.setFillColor(...BRAND);
  doc.roundedRect(ctx.margin, ctx.y - 11, 74, 18, 4, 4, "F");
  doc.setFont(ctx.fontName, "bold");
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
    styles: { font: ctx.fontName, fontSize: 9, cellPadding: 5, textColor: INK, lineColor: RULE },
    headStyles: { font: ctx.fontName, fillColor: BRAND_DEEP, textColor: [255, 255, 255], fontSize: 8, fontStyle: "bold" },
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
      styles: { font: ctx.fontName, fontSize: 10, cellPadding: 6, halign: "center", textColor: INK, lineColor: RULE },
      headStyles: { font: ctx.fontName, fillColor: [247, 248, 251], textColor: MUTED, fontSize: 8, fontStyle: "bold" },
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
  download(doc, `builtraa-development-memo-${slug(propertyLine)}.pdf`);
}

export async function exportDeckPdf(deck: DeckDoc, propertyLine: string) {
  const ctx = await startDoc("Capital Partner Pitch Deck", propertyLine, "Pitch Deck Outline");
  const { doc } = ctx;

  deck.slides.forEach((s, i) => {
    sectionHeading(ctx, `Slide ${i + 1} — ${s.title}`);
    for (const b of s.bullets) {
      const lines = doc.splitTextToSize(b, ctx.pageW - ctx.margin * 2 - 14);
      doc.setFont(ctx.fontName, "normal");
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
  download(doc, `builtraa-pitch-deck-${slug(propertyLine)}.pdf`);
}
