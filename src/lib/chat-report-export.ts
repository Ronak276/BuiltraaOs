import jsPDF from "jspdf";
import logoAsset from "@/assets/buildos-logo.png.asset.json";
import { ensureBrandFonts, getActiveBrandFont } from "./brand-fonts";

const INK: [number, number, number] = [24, 26, 34];
const MUTED: [number, number, number] = [120, 124, 138];
const RULE: [number, number, number] = [225, 227, 235];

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

type Block =
  | { kind: "h"; text: string; size: number }
  | { kind: "p"; text: string }
  | { kind: "li"; text: string }
  | { kind: "space" };

/** Very small markdown reader — headings, bullets, numbered lists, paragraphs. */
function parseMarkdown(md: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of md.split("\n")) {
    const line = raw.replace(/\*\*(.+?)\*\*/g, "$1").replace(/`(.+?)`/g, "$1").replace(/^\s*>\s?/, "").trimEnd();
    if (!line.trim()) {
      blocks.push({ kind: "space" });
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({ kind: "h", text: heading[2], size: heading[1].length <= 2 ? 13 : 11 });
      continue;
    }
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    if (bullet) {
      blocks.push({ kind: "li", text: bullet[1] });
      continue;
    }
    const numbered = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    if (numbered) {
      blocks.push({ kind: "li", text: `${numbered[1]}. ${numbered[2]}` });
      continue;
    }
    blocks.push({ kind: "p", text: line.trim() });
  }
  return blocks;
}

export type ChatReportInput = {
  /** Markdown body of Foreman's answer. */
  markdown: string;
  /** Short report title, e.g. "Construction Budget — 123 Main St". */
  title?: string;
  /** Optional context line under the title. */
  subtitle?: string;
};

export async function exportChatAnswerToPdf({ markdown, title, subtitle }: ChatReportInput) {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  await ensureBrandFonts(doc);
  const fontName = getActiveBrandFont(doc);
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 48;
  const maxW = pageW - margin * 2;

  const logo = await loadLogo();
  if (logo) {
    try {
      doc.addImage(logo, "PNG", margin, margin - 4, 34, 34);
    } catch {
      // ignore
    }
  }

  doc.setFont(fontName, "bold");
  doc.setFontSize(16);
  doc.setTextColor(...INK);
  doc.text("BUILDOS", margin + 44, margin + 10);
  doc.setFont(fontName, "normal");
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text("FOREMAN REPORT", margin + 44, margin + 23);

  const generated = new Date().toLocaleString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  doc.text(generated, pageW - margin, margin + 10, { align: "right" });

  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.5);
  doc.line(margin, margin + 38, pageW - margin, margin + 38);

  let y = margin + 64;
  const ensureRoom = (needed: number) => {
    if (y + needed > pageH - 70) {
      doc.addPage();
      y = margin + 20;
    }
  };

  if (title) {
    doc.setFont(fontName, "bold");
    doc.setFontSize(15);
    doc.setTextColor(...INK);
    const lines = doc.splitTextToSize(title, maxW);
    doc.text(lines, margin, y);
    y += lines.length * 19 + 4;
  }
  if (subtitle) {
    doc.setFont(fontName, "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(...MUTED);
    const lines = doc.splitTextToSize(subtitle, maxW);
    doc.text(lines, margin, y);
    y += lines.length * 13 + 6;
  }

  for (const block of parseMarkdown(markdown)) {
    if (block.kind === "space") {
      y += 7;
      continue;
    }
    if (block.kind === "h") {
      ensureRoom(30);
      doc.setFont(fontName, "bold");
      doc.setFontSize(block.size);
      doc.setTextColor(...INK);
      const lines = doc.splitTextToSize(block.text, maxW);
      doc.text(lines, margin, y);
      y += lines.length * (block.size + 5) + 4;
      continue;
    }
    const indent = block.kind === "li" ? 16 : 0;
    doc.setFont(fontName, "normal");
    doc.setFontSize(10);
    doc.setTextColor(...INK);
    const text = block.kind === "li" ? `•  ${block.text}` : block.text;
    const lines = doc.splitTextToSize(text, maxW - indent);
    ensureRoom(lines.length * 14 + 6);
    doc.text(lines, margin + indent, y);
    y += lines.length * 14 + 4;
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...RULE);
    doc.setLineWidth(0.5);
    doc.line(margin, pageH - 46, pageW - margin, pageH - 46);
    doc.setFont(fontName, "normal");
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text("Underwritten on BuildOS.", margin, pageH - 32);
    doc.text(`Page ${p} of ${pages}`, pageW - margin, pageH - 32, { align: "right" });
  }

  const slug = (title ?? "foreman-report")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  doc.save(`buildos-${slug || "foreman-report"}-${new Date().toISOString().slice(0, 10)}.pdf`);
}
