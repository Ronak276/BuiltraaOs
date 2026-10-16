import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import logoAsset from "@/assets/buildos-logo.png.asset.json";
import { loadCompanyBranding } from "@/lib/company-branding";
import { ensureBrandFonts, getActiveBrandFont } from "@/lib/brand-fonts";
import {
  SpineCategory,
  SPINE_CATEGORIES,
  getAllSubcategories,
} from "@/lib/cost-categories";

// Brand palette (matches --primary indigo family)
const BRAND_DEEP: [number, number, number] = [40, 48, 110];
const BRAND: [number, number, number] = [66, 82, 168];
const INK: [number, number, number] = [24, 26, 34];
const MUTED: [number, number, number] = [120, 124, 138];
const RULE: [number, number, number] = [225, 227, 235];
const ZEBRA: [number, number, number] = [247, 248, 251];

const SPINE_ORDER: SpineCategory[] = ["ACQ", "PRE", "CON", "FIN", "HOLD", "DIS", "REV"];

function resolveItemSpine(it: Item): SpineCategory {
  const catName = String(it.category_name || "").trim();
  const lineType = String(it.line_type || "").trim();
  const desc = String(it.description || "").trim();
  const combined = `${catName} ${lineType} ${desc}`.toUpperCase();

  for (const code of SPINE_ORDER) {
    if (
      catName.toUpperCase() === code ||
      catName.toUpperCase().startsWith(`${code} `) ||
      catName.toUpperCase().startsWith(`${code}·`) ||
      catName.toUpperCase().startsWith(`${code} -`) ||
      catName.toUpperCase().startsWith(`${code}:`) ||
      catName.toUpperCase().startsWith(`[${code}`) ||
      desc.toUpperCase().startsWith(`[${code}`)
    ) {
      return code;
    }
  }

  if (/ACQUISITION|LAND PURCHASE|TITLE|ESCROW|DEED|COMMISSION.*BUY/i.test(combined)) return "ACQ";
  if (/PRE-DEV|PRE-DEVELOPMENT|ARCHITECT|ENGINEER|PERMIT|IMPACT FEE|ENTITLE|SURVEY|GEOTECH/i.test(combined)) return "PRE";
  if (/FINANCING|LOAN|ORIGINATION|LENDER|INTEREST|APPRAISAL|DRAW/i.test(combined)) return "FIN";
  if (/HOLDING|PROPERTY TAX|TAX.*BILL|INSURANCE|BUILDER.*RISK|UTILITIES|HOA|SECURITY/i.test(combined)) return "HOLD";
  if (/DISPOSITION|SELLER.*CLOSING|LISTING|STAGING|WARRANTY/i.test(combined)) return "DIS";
  if (/REVENUE|CONTRACT PRICE|SALE PRICE|GROSS SALE/i.test(combined)) return "REV";
  if (/CONSTRUCTION|HARD COST|FRAMING|CONCRETE|PLUMBING|ELECTRICAL|HVAC|ROOF|DRYWALL|PAINT|FINISH|MASONRY|SITE WORK|EARTHWORK/i.test(combined)) return "CON";

  const allSubs = getAllSubcategories();
  const found = allSubs.find((s) => s.name.toLowerCase() === catName.toLowerCase() || s.name.toLowerCase() === lineType.toLowerCase());
  if (found) return found.category;

  return "CON";
}

async function loadLogo(): Promise<string | null> {
  const candidates = [
    "/buildos-logo.png",
    "/buildos-logo.jpg",
    logoAsset.url,
  ];

  for (const src of candidates) {
    try {
      const r = await fetch(src);
      if (!r.ok) continue;
      const blob = await r.blob();
      return await new Promise<string>((resolve) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result));
        fr.readAsDataURL(blob);
      });
    } catch {
      // try next candidate
    }
  }
  return null;
}


type Item = {
  description: string | null;
  details?: string | null;
  line_type?: string | null;
  quantity: number | string | null;
  unit: string | null;
  unit_cost: number | string | null;
  markup_pct?: number | string | null;
  category_name?: string | null;
  category?: string | null;
};

type Estimate = {
  name: string;
  tax_pct: number | string | null;
  margin_pct: number | string | null;
  estimate_type?: string | null;
  terms_and_conditions?: string | null;
};

const num = (v: unknown) => Number(v ?? 0);
const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const lineCost = (i: Item) => num(i.quantity) * num(i.unit_cost);
const lineTotal = (i: Item) => lineCost(i) * (1 + num(i.markup_pct) / 100);

function groupItems(items: Item[], _isConstruction?: boolean) {
  const map = new Map<string, Item[]>();
  for (const it of items) {
    const spine = resolveItemSpine(it);
    const def = SPINE_CATEGORIES[spine];
    const k = `${def.code} · ${def.name.toUpperCase()}`;
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(it);
  }
  return Array.from(map.entries());
}

function totals(items: Item[], estimate: Estimate) {
  const subtotal = items.reduce((s, i) => s + lineCost(i), 0);
  const markedUp = items.reduce((s, i) => s + lineTotal(i), 0);
  const tax = markedUp * (num(estimate.tax_pct) / 100);
  const margin = (markedUp + tax) * (num(estimate.margin_pct) / 100);
  return { subtotal, markedUp, tax, margin, total: markedUp + tax + margin };
}

export async function exportEstimateToPdf(estimate: Estimate, items: Item[]) {
  const isConstruction = estimate.estimate_type === "construction";
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  await ensureBrandFonts(doc);
  const fontName = getActiveBrandFont(doc);
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 48;

  // ===== Branded header =====
  const branding = await loadCompanyBranding();
  const logo = branding?.logoDataUrl || (await loadLogo());
  const companyTitle = branding?.name || "BUILDOS";
  const docSubtitle = isConstruction ? "CONSTRUCTION ESTIMATE" : "PROJECT ESTIMATE";

  // ===== Left block: Logo + Company name + Subtitle / License =====
  let leftBlockRight = margin;
  if (logo) {
    try {
      const maxW = 95;
      const maxH = 28;
      doc.addImage(logo, "PNG", margin, margin - 2, maxW, maxH, undefined, "FAST");
      leftBlockRight = margin + maxW + 12;
    } catch {
      leftBlockRight = margin;
    }
  }

  doc.setFont(fontName, "bold");
  doc.setFontSize(13);
  doc.setTextColor(...INK);
  doc.text(companyTitle, leftBlockRight, margin + 9);

  doc.setFont(fontName, "normal");
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text(
    `${docSubtitle}${branding?.license ? `  ·  ${branding.license}` : ""}`,
    leftBlockRight,
    margin + 22,
  );

  // ===== Right block: estimate title + date =====
  const rightX = pageW - margin;
  doc.setFont(fontName, "bold");
  doc.setFontSize(11);
  doc.setTextColor(...INK);
  // Truncate long estimate title if needed to prevent colliding with company name
  const rawEstTitle = estimate.name || "Estimate";
  const maxTitleW = pageW * 0.48; // max 48% width of page
  const estTitleLines = doc.splitTextToSize(rawEstTitle, maxTitleW);
  doc.text(estTitleLines[0] || rawEstTitle, rightX, margin + 8, { align: "right" });

  doc.setFont(fontName, "normal");
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text(
    `Generated ${new Date().toLocaleDateString("en-US")}  ·  ${items.length} line item${items.length === 1 ? "" : "s"}`,
    rightX,
    margin + 22,
    { align: "right" },
  );

  // ===== Header Divider Line =====
  const lineY = margin + 34;
  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.65);
  doc.line(margin, lineY, pageW - margin, lineY);

  let y = lineY + 14;

  if (branding?.contactLines?.length) {
    doc.setFont(fontName, "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    const contactText = branding.contactLines.join("   ·   ");
    const splitLines = doc.splitTextToSize(contactText, pageW - margin * 2);
    doc.text(splitLines, margin, y);
    y += splitLines.length * 9.5 + 8;
  } else {
    y += 10;
  }
  const groups = groupItems(items, isConstruction);

  for (const [cat, list] of groups) {
    const catSubtotal = list.reduce((s, i) => s + lineCost(i), 0);
    // Section header bar (brand indigo)
    autoTable(doc, {
      startY: y,
      head: [[
        {
          content: cat.toUpperCase(),
          colSpan: 6,
          styles: { halign: "left", fontStyle: "bold" },
        },
      ]],
      body: [],
      theme: "plain",
      headStyles: {
        fillColor: BRAND_DEEP,
        textColor: [255, 255, 255],
        fontSize: 9,
        cellPadding: { top: 6, right: 10, bottom: 6, left: 10 },
      },
      margin: { left: margin, right: margin },
    });
    autoTable(doc, {
      startY: (doc as never as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY,
      head: [["Description", "Qty", "Unit", "Unit Cost", "Markup %", "Total"]],
      body: list.map((i) => [
        (i.description ?? "") + (i.details ? `\n${i.details}` : ""),
        String(num(i.quantity)),
        i.unit ?? "",
        money(num(i.unit_cost)),
        `${num(i.markup_pct)}%`,
        money(lineTotal(i)),
      ]),
      foot: [[
        { content: "Subtotal", colSpan: 5, styles: { halign: "right", fontStyle: "bold" } },
        { content: money(catSubtotal), styles: { halign: "right", fontStyle: "bold" } },
      ]],
      theme: "striped",
      styles: {
        fontSize: 9,
        cellPadding: { top: 5, right: 6, bottom: 5, left: 6 },
        textColor: INK,
        lineColor: RULE,
        lineWidth: 0.25,
      },
      alternateRowStyles: { fillColor: ZEBRA },
      headStyles: {
        fillColor: [255, 255, 255],
        textColor: MUTED,
        fontStyle: "normal",
        fontSize: 7.5,
        cellPadding: { top: 6, right: 6, bottom: 6, left: 6 },
        lineWidth: { top: 0, bottom: 0.5, left: 0, right: 0 },
        lineColor: RULE,
      },
      footStyles: {
        fillColor: [255, 255, 255],
        textColor: INK,
        fontSize: 9,
        cellPadding: { top: 6, right: 6, bottom: 6, left: 6 },
        lineWidth: { top: 0.5, bottom: 0, left: 0, right: 0 },
        lineColor: RULE,
      },
      columnStyles: {
        0: { cellWidth: pageW - margin * 2 - 60 - 50 - 70 - 60 - 70 },
        1: { cellWidth: 50, halign: "right" },
        2: { cellWidth: 50 },
        3: { cellWidth: 70, halign: "right" },
        4: { cellWidth: 60, halign: "right" },
        5: { cellWidth: 70, halign: "right" },
      },
      margin: { left: margin, right: margin },
    });
    y = (doc as never as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;
  }

  // ===== Totals block =====
  const t = totals(items, estimate);
  autoTable(doc, {
    startY: y + 6,
    body: [
      ["Subtotal", money(t.subtotal)],
      ["Markup", money(t.markedUp - t.subtotal)],
      [`Tax (${num(estimate.tax_pct)}%)`, money(t.tax)],
      [`Margin (${num(estimate.margin_pct)}%)`, money(t.margin)],
      [
        { content: "GRAND TOTAL", styles: { fontStyle: "bold", fontSize: 12, textColor: BRAND_DEEP } },
        { content: money(t.total), styles: { fontStyle: "bold", fontSize: 12, halign: "right", textColor: BRAND_DEEP } },
      ],
    ],
    theme: "plain",
    styles: { fontSize: 10, cellPadding: { top: 4, right: 6, bottom: 4, left: 6 }, textColor: INK },
    columnStyles: {
      0: { cellWidth: pageW - margin * 2 - 140 },
      1: { cellWidth: 140, halign: "right", fontStyle: "bold" },
    },
    margin: { left: margin, right: margin },
    didDrawCell: (data) => {
      if (data.section === "body" && data.row.index === 4 && data.column.index === 0) {
        // top rule above grand total
        const { doc: d, cell } = data;
        d.setDrawColor(...BRAND);
        d.setLineWidth(1);
        d.line(cell.x, cell.y, pageW - margin, cell.y);
      }
    },
  });

  if (estimate.terms_and_conditions) {
    const finalY = (doc as never as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 26;
    doc.setFont(fontName, "bold");
    doc.setFontSize(9);
    doc.setTextColor(...BRAND_DEEP);
    doc.text("TERMS & CONDITIONS", margin, finalY);
    doc.setDrawColor(...RULE);
    doc.setLineWidth(0.5);
    doc.line(margin, finalY + 4, pageW - margin, finalY + 4);
    doc.setFont(fontName, "normal");
    doc.setFontSize(9);
    doc.setTextColor(...INK);
    const lines = doc.splitTextToSize(estimate.terms_and_conditions, pageW - margin * 2);
    doc.text(lines, margin, finalY + 18);
  }

  // ===== Branded footer on every page =====
  const pageCount = (doc as unknown as { getNumberOfPages: () => number }).getNumberOfPages();
  const pageH = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(...RULE);
    doc.setLineWidth(0.5);
    doc.line(margin, pageH - 36, pageW - margin, pageH - 36);
    doc.setFont(fontName, "normal");
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text("Underwritten on BuildOS.  ·  Project Estimate", margin, pageH - 20);
    doc.text(`Page ${i} of ${pageCount}`, pageW - margin, pageH - 20, { align: "right" });
  }

  doc.save(`${(estimate.name || "estimate").replace(/[^a-z0-9-_]+/gi, "_")}.pdf`);
}


export function exportEstimateToExcel(estimate: Estimate, items: Item[]) {
  const isConstruction = estimate.estimate_type === "construction";
  const groups = groupItems(items, isConstruction);
  const rows: (string | number)[][] = [];
  rows.push([estimate.name || "Estimate"]);
  rows.push([`Generated ${new Date().toLocaleDateString("en-US")}`]);
  rows.push([]);
  rows.push(["Category", "Description", "Details", "Type", "Qty", "Unit", "Unit Cost", "Cost Total", "Markup %", "Line Total"]);
  for (const [cat, list] of groups) {
    for (const i of list) {
      rows.push([
        cat,
        i.description ?? "",
        i.details ?? "",
        i.line_type ?? "",
        num(i.quantity),
        i.unit ?? "",
        num(i.unit_cost),
        lineCost(i),
        num(i.markup_pct),
        lineTotal(i),
      ]);
    }
    const sub = list.reduce((s, i) => s + lineCost(i), 0);
    const subT = list.reduce((s, i) => s + lineTotal(i), 0);
    rows.push(["", "", "", "", "", "", `${cat} Subtotal`, sub, "", subT]);
    rows.push([]);
  }
  const t = totals(items, estimate);
  rows.push([]);
  rows.push(["", "", "", "", "", "", "", "Subtotal", "", t.subtotal]);
  rows.push(["", "", "", "", "", "", "", "Markup", "", t.markedUp - t.subtotal]);
  rows.push(["", "", "", "", "", "", "", `Tax (${num(estimate.tax_pct)}%)`, "", t.tax]);
  rows.push(["", "", "", "", "", "", "", `Margin (${num(estimate.margin_pct)}%)`, "", t.margin]);
  rows.push(["", "", "", "", "", "", "", "GRAND TOTAL", "", t.total]);
  rows.push([]);
  rows.push(["Underwritten on BuildOS."]);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [
    { wch: 22 }, { wch: 36 }, { wch: 40 }, { wch: 14 }, { wch: 8 }, { wch: 8 }, { wch: 12 }, { wch: 14 }, { wch: 10 }, { wch: 14 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Estimate");

  if (estimate.terms_and_conditions) {
    const termsWs = XLSX.utils.aoa_to_sheet(
      estimate.terms_and_conditions.split("\n").map((l) => [l])
    );
    termsWs["!cols"] = [{ wch: 120 }];
    XLSX.utils.book_append_sheet(wb, termsWs, "Terms");
  }

  XLSX.writeFile(wb, `${(estimate.name || "estimate").replace(/[^a-z0-9-_]+/gi, "_")}.xlsx`);
}
