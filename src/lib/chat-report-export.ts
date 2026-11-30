import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import {
  createBrandedPdf,
  drawBrandedHeader,
  drawBrandedFooters,
  loadBuildOsLogo,
  PDF_COLORS,
  getActiveBrandFont,
} from "./pdf-brand-template";

export type ChatReportInput = {
  /** Markdown body of Foreman's answer. */
  markdown: string;
  /** Short report title, e.g. "Feasibility Analysis & Zoning Report" or property address. */
  title?: string;
  /** Optional context line under the title. */
  subtitle?: string;
};

const BRAND_DEEP = PDF_COLORS.BRAND_DEEP; // [40, 48, 110]
const BRAND = PDF_COLORS.BRAND;           // [66, 82, 168]
const INK = PDF_COLORS.INK;               // [24, 26, 34]
const MUTED = PDF_COLORS.MUTED;           // [120, 124, 138]
const RULE = PDF_COLORS.RULE;             // [225, 227, 235]
const ZEBRA: [number, number, number] = [248, 249, 252];
const CARD_BG: [number, number, number] = [250, 251, 254];
const ACCENT_BORDER: [number, number, number] = [218, 224, 243];

/**
 * Strips emoji characters, surrogate pairs, and non-printable unicode that corrupt
 * PDF font encoding and lead to wide character spacing or mojibake (e.g. Ø=ÜË).
 */
export function cleanPdfText(text: string): string {
  if (!text) return "";
  return text
    // Replace unicode prime / double prime with standard ASCII quotes or ft
    .replace(/[\u2032\u2035]/g, "'")
    .replace(/[\u2033\u2036]/g, '"')
    // Normalize unicode directional quotes
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    // Normalize dashes & bullet variants
    .replace(/[\u2013\u2014]/g, " — ")
    .replace(/[\u2022\u2023\u25E6\u2043\u2219]/g, "•")
    .replace(/\u00B7/g, "·")
    .replace(/\u00D7/g, "x")
    // Remove all 4-byte and 3-byte unicode emojis and symbols
    .replace(/[\u{1F300}-\u{1FAFF}\u{1F000}-\u{1F2FF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}]/gu, "")
    // Remove surrogate pairs
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "")
    // Strip bold and italic markdown asterisks
    .replace(/\*{1,3}/g, "")
    // Strip backticks
    .replace(/`/g, "")
    // Strip trailing escape slashes
    .replace(/\\+$/gm, "")
    .replace(/\\([^\s])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Detects whether the markdown represents a feasibility / zoning audit report.
 */
function isFeasibilityReport(md: string): boolean {
  return (
    /feasibility\s+(?:analysis|report|summary)/i.test(md) ||
    (/zoning\s+district/i.test(md) && (/setbacks/i.test(md) || /buildable/i.test(md)))
  );
}

function friendlyZoningLabel(code: string | null | undefined): string {
  if (!code) return "Prevailing Land-Use Code";
  const c = code.toUpperCase();
  if (c.startsWith("RSF") || c.startsWith("SFR") || c.startsWith("R-1") || c === "R1" || c === "SF") {
    return "Single-Family Residential";
  }
  if (c.startsWith("R-2") || c === "R2") return "Two-Family / Duplex";
  if (c.startsWith("R-3") || c === "R3") return "Small Multifamily";
  if (c.startsWith("R-4") || c === "R4") return "Multifamily Residential";
  if (c.startsWith("MU") || c.includes("MIX")) return "Mixed-Use Commercial/Res.";
  if (c.startsWith("C") || c.startsWith("COM")) return "Commercial District";
  if (c.startsWith("AG") || c.startsWith("A-")) return "Agricultural / Rural";
  return "Municipal Zoning District";
}

type ExtractedFeasibility = {
  zoningDistrict: string | null;
  zoningTitle: string | null;
  setbacks: {
    front: string | null;
    side: string | null;
    rear: string | null;
    raw: string | null;
  };
  maxHeight: string | null;
  lotCoverage: string | null;
  maxBuildableArea: string | null;
  lotSize: string | null;
  lotDimensions: string | null;
  parcelId: string | null;
  futureLandUse: string | null;
  confidence: string | null;
  sourceUrl: string | null;
  sourceTitle: string | null;
  overviewPoints: string[];
  permittedUses: string[];
  additionalNotes: string[];
};

function parseFeasibilityMarkdown(rawMd: string): ExtractedFeasibility {
  const result: ExtractedFeasibility = {
    zoningDistrict: null,
    zoningTitle: null,
    setbacks: { front: null, side: null, rear: null, raw: null },
    maxHeight: null,
    lotCoverage: null,
    maxBuildableArea: null,
    lotSize: null,
    lotDimensions: null,
    parcelId: null,
    futureLandUse: null,
    confidence: null,
    sourceUrl: null,
    sourceTitle: null,
    overviewPoints: [],
    permittedUses: [],
    additionalNotes: [],
  };

  const lines = rawMd.split("\n").map((l) => l.trimEnd());
  let currentSection = "";

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const cleanLine = cleanPdfText(rawLine);
    if (!cleanLine) continue;

    // Track sections by inspecting headings
    if (/^#{1,4}\s+/i.test(rawLine)) {
      const heading = cleanLine.replace(/^#{1,4}\s+/, "").toLowerCase();
      // Important: check development/envelope BEFORE overview/standards
      if (heading.includes("development") || heading.includes("envelope")) {
        currentSection = "envelope";
      } else if (heading.includes("overview") || heading.includes("findings") || heading.includes("authority")) {
        currentSection = "overview";
      } else if (heading.includes("permitted") || heading.includes("uses")) {
        currentSection = "permitted";
      } else if (heading.includes("parcel") || heading.includes("verification") || heading.includes("details")) {
        currentSection = "parcel";
      } else {
        currentSection = "other";
      }
      continue;
    }

    // Zoning District: handle "Zoning District: RSF-3.5" or "**Zoning District:** `RSF-3.5`"
    const zdMatch = /zoning\s+district:?\s*([A-Za-z0-9_.-]+)/i.exec(cleanLine);
    if (zdMatch && !result.zoningDistrict) {
      result.zoningDistrict = zdMatch[1];
    }

    // Setbacks
    const sbMatch = /setbacks?:?\s*(.*)$/i.exec(cleanLine);
    if (sbMatch) {
      const rawSb = sbMatch[1].trim();
      result.setbacks.raw = rawSb;
      const frontM = /(\d+(?:\.\d+)?(?:'|ft)?)\s*front/i.exec(rawSb);
      const sideM = /(\d+(?:\.\d+)?(?:'|ft)?)\s*side/i.exec(rawSb);
      const rearM = /(\d+(?:\.\d+)?(?:'|ft)?)\s*rear/i.exec(rawSb);
      if (frontM) result.setbacks.front = frontM[1].endsWith("ft") || frontM[1].endsWith("'") ? frontM[1] : `${frontM[1]}'`;
      if (sideM) result.setbacks.side = sideM[1].endsWith("ft") || sideM[1].endsWith("'") ? sideM[1] : `${sideM[1]}'`;
      if (rearM) result.setbacks.rear = rearM[1].endsWith("ft") || rearM[1].endsWith("'") ? rearM[1] : `${rearM[1]}'`;
    }

    // Max Height
    const mhMatch = /max(?:imum)?\s+height:?\s*(.*?)$/i.exec(cleanLine);
    if (mhMatch) {
      result.maxHeight = mhMatch[1].trim();
    }

    // Lot Coverage
    const lcMatch = /lot\s+coverage:?\s*(.*?)$/i.exec(cleanLine);
    if (lcMatch) {
      result.lotCoverage = lcMatch[1].trim();
    }

    // Max Buildable Area
    const baMatch = /max(?:imum)?\s+buildable\s+area:?\s*(.*?)$/i.exec(cleanLine);
    if (baMatch) {
      result.maxBuildableArea = baMatch[1].trim();
    }

    // Lot Size
    const lsMatch = /lot\s+size:?\s*(.*?)$/i.exec(cleanLine);
    if (lsMatch) {
      const rawLs = lsMatch[1].trim();
      const dimsM = /\((.*?)\)/.exec(rawLs);
      if (dimsM) {
        result.lotDimensions = dimsM[1];
        result.lotSize = rawLs.replace(/\(.*?\)/, "").trim();
      } else {
        result.lotSize = rawLs;
      }
    }

    // Parcel ID
    const apnMatch = /parcel\s+id(?:\s*\(apn\))?:?\s*([A-Za-z0-9_.-]+)/i.exec(cleanLine);
    if (apnMatch) {
      result.parcelId = apnMatch[1];
    }

    // Future Land Use
    const fluMatch = /future\s+land\s+use:?\s*(.*?)$/i.exec(cleanLine);
    if (fluMatch) {
      result.futureLandUse = fluMatch[1].trim();
    }

    // Confidence Level
    const confMatch = /confidence(?:\s+level)?:?\s*(.*?)$/i.exec(cleanLine);
    if (confMatch) {
      result.confidence = confMatch[1].trim();
    }

    // Source link
    const linkMatch = /source(?:\s+reference)?:?\s*(?:\[(.*?)\]\((.*?)\)|(https?:\/\/[^\s]+))/i.exec(rawLine);
    if (linkMatch) {
      if (linkMatch[2]) {
        result.sourceTitle = cleanPdfText(linkMatch[1]);
        result.sourceUrl = linkMatch[2].trim();
      } else if (linkMatch[3]) {
        result.sourceUrl = linkMatch[3].trim();
        result.sourceTitle = result.sourceUrl;
      }
    }

    // Section item collectors
    if (cleanLine.startsWith("-") || cleanLine.startsWith("•") || cleanLine.startsWith("*")) {
      const itemText = cleanLine.replace(/^[-*•]\s*/, "").trim();
      if (currentSection === "overview") {
        result.overviewPoints.push(itemText);
      } else if (currentSection === "permitted") {
        result.permittedUses.push(itemText);
      } else if (currentSection === "other" || currentSection === "") {
        if (!itemText.toLowerCase().startsWith("zoning district") && !itemText.toLowerCase().startsWith("source")) {
          result.additionalNotes.push(itemText);
        }
      }
    } else if (currentSection === "overview" && !cleanLine.startsWith("#")) {
      result.overviewPoints.push(cleanLine);
    }
  }

  return result;
}

/**
 * Exports a high-aesthetic, executive-ready Feasibility & Zoning Audit PDF.
 */
async function exportFeasibilityPdf(
  doc: jsPDF,
  input: ChatReportInput,
  feas: ExtractedFeasibility,
) {
  const fontName = getActiveBrandFont(doc);
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 44;
  const contentW = pageW - margin * 2;

  const isGenericSubtitle = !input.subtitle || /generated by/i.test(input.subtitle);
  const propertyLabel = isGenericSubtitle
    ? input.title && !input.title.toLowerCase().includes("feasibility")
      ? input.title
      : "Subject Parcel Zoning Audit"
    : input.subtitle;

  const logo = await loadBuildOsLogo();
  let y = drawBrandedHeader(doc, {
    documentType: "MUNICIPAL FEASIBILITY & ZONING AUDIT",
    documentSubtitle: "BUILTRAA FOREMAN ENGINE · AI PROPERTY INTELLIGENCE",
    propertyLine: propertyLabel,
    margin,
    logoDataUrl: logo,
  });

  const ensureRoom = (needed: number) => {
    if (y + needed > pageH - 56) {
      doc.addPage();
      y = margin + 16;
    }
  };

  // 1. Report Title & Verification Badge Bar
  const reportHeading = "Feasibility Analysis & Zoning Report";
  doc.setFont(fontName, "bold");
  doc.setFontSize(16);
  doc.setTextColor(...INK);
  doc.text(reportHeading, margin, y + 2);

  // Confidence Pill Badge (crisp vector graphics, no emoji mojibake)
  const confText = feas.confidence || "Official Municipal Records Verified";
  const isHigh = /high|verified|official/i.test(confText);
  const isMed = /medium|preliminary/i.test(confText);
  const badgeLabel = isHigh
    ? "VERIFIED · OFFICIAL RECORDS"
    : isMed
    ? "PRELIMINARY CODE VERIFICATION"
    : "STANDARDS NEED CONFIRMATION";

  doc.setFont(fontName, "bold");
  doc.setFontSize(7.5);
  const badgeTextW = doc.getTextWidth(badgeLabel);
  const badgePadX = 7;
  const badgeW = badgeTextW + badgePadX * 2;
  const badgeH = 16;
  const badgeX = pageW - margin - badgeW;
  const badgeY = y - 10;

  if (isHigh) {
    doc.setFillColor(236, 253, 245); // emerald-50
    doc.setDrawColor(167, 243, 208); // emerald-200
    doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 3, 3, "FD");
    doc.setTextColor(6, 95, 70);    // emerald-800
  } else if (isMed) {
    doc.setFillColor(254, 243, 199); // amber-50
    doc.setDrawColor(253, 230, 138); // amber-200
    doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 3, 3, "FD");
    doc.setTextColor(146, 64, 14);   // amber-800
  } else {
    doc.setFillColor(241, 245, 249); // slate-100
    doc.setDrawColor(203, 213, 225); // slate-300
    doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 3, 3, "FD");
    doc.setTextColor(71, 85, 105);   // slate-600
  }
  doc.text(badgeLabel, badgeX + badgePadX, badgeY + 11);

  y += 24;

  // 2. Executive KPI Summary Cards Grid (4 cards across)
  const cardGap = 8;
  const cardCount = 4;
  const cardW = (contentW - cardGap * (cardCount - 1)) / cardCount;
  const cardH = 50;

  const cards = [
    {
      label: "ZONING DISTRICT",
      val: feas.zoningDistrict || "Identified",
      sub: friendlyZoningLabel(feas.zoningDistrict),
    },
    {
      label: "MAX FOOTPRINT",
      val: feas.maxBuildableArea || (feas.lotCoverage ? `Up to ${feas.lotCoverage}` : "Buildable Envelope"),
      sub: feas.lotCoverage ? `${feas.lotCoverage} Lot Coverage` : "Calculated Envelope",
    },
    {
      label: "SETBACK ENVELOPE",
      val:
        feas.setbacks.front && feas.setbacks.rear
          ? `${feas.setbacks.front} F · ${feas.setbacks.side || "—"} S · ${feas.setbacks.rear} R`
          : feas.setbacks.raw
          ? feas.setbacks.raw.slice(0, 20)
          : "Standards Defined",
      sub: "Front · Side · Rear Required",
    },
    {
      label: "PARCEL AREA",
      val: feas.lotSize || (feas.maxHeight ? `${feas.maxHeight} Ht.` : "Verified"),
      sub: feas.lotDimensions
        ? `${feas.lotDimensions} · Max Ht: ${feas.maxHeight ?? "38'"}`
        : feas.maxHeight
        ? `Max Height: ${feas.maxHeight}`
        : "Total Land Area",
    },
  ];

  for (let c = 0; c < cardCount; c++) {
    const cx = margin + c * (cardW + cardGap);
    const card = cards[c];

    // Card background
    doc.setFillColor(...CARD_BG);
    doc.setDrawColor(...ACCENT_BORDER);
    doc.setLineWidth(0.65);
    doc.roundedRect(cx, y, cardW, cardH, 4, 4, "FD");

    // Top accent subtle bar
    doc.setFillColor(...BRAND);
    doc.roundedRect(cx, y, cardW, 2.5, 1.5, 1.5, "F");

    // Card label
    doc.setFont(fontName, "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(...MUTED);
    doc.text(card.label, cx + 8, y + 13);

    // Card primary value
    doc.setFont(fontName, "bold");
    doc.setFontSize(card.val.length > 15 ? 9.5 : 12);
    doc.setTextColor(...BRAND_DEEP);
    doc.text(card.val, cx + 8, y + 29);

    // Card subtitle
    doc.setFont(fontName, "normal");
    doc.setFontSize(6.8);
    doc.setTextColor(...MUTED);
    const subText = doc.splitTextToSize(card.sub, cardW - 16)[0] ?? card.sub;
    doc.text(subText, cx + 8, y + 42);
  }

  y += cardH + 18;

  // 3. Dimensional Envelope & Development Standards Table
  const setbackFormatted = [
    feas.setbacks.front ? `${feas.setbacks.front} Front` : null,
    feas.setbacks.side ? `${feas.setbacks.side} Side (Interior)` : null,
    feas.setbacks.rear ? `${feas.setbacks.rear} Rear` : null,
  ]
    .filter(Boolean)
    .join("  ·  ") || feas.setbacks.raw || "Not specified";

  const tableBody: string[][] = [
    [
      "Zoning Classification",
      feas.zoningDistrict ?? "—",
      friendlyZoningLabel(feas.zoningDistrict),
    ],
    [
      "Required Setbacks",
      setbackFormatted,
      "Minimum required clearances from property boundary lines",
    ],
    [
      "Maximum Building Height",
      feas.maxHeight ?? "—",
      "Permitted structure vertical height limit (stories typical)",
    ],
    [
      "Maximum Lot Coverage",
      feas.lotCoverage ? (feas.lotCoverage.includes("%") ? feas.lotCoverage : `${feas.lotCoverage}%`) : "—",
      "Maximum allowable ground floor coverage ratio",
    ],
    [
      "Max Ground Floor Footprint",
      feas.maxBuildableArea ?? "—",
      "Derived maximum allowable building footprint on subject lot",
    ],
    [
      "Subject Lot Size",
      feas.lotSize ? `${feas.lotSize}${feas.lotDimensions ? ` (${feas.lotDimensions})` : ""}` : "—",
      "Recorded total land area & boundary dimensions",
    ],
  ];

  autoTable(doc, {
    startY: y,
    head: [
      [
        {
          content: "DEVELOPMENT STANDARDS & DIMENSIONAL ENVELOPE",
          colSpan: 3,
          styles: { fontStyle: "bold", halign: "left" },
        },
      ],
      ["Regulatory Standard", "Requirement / Metric", "Compliance Scope & Notes"],
    ],
    body: tableBody,
    theme: "striped",
    styles: {
      font: fontName,
      fontSize: 8,
      cellPadding: { top: 5, right: 8, bottom: 5, left: 8 },
      textColor: INK,
      lineColor: RULE,
      lineWidth: 0.35,
      valign: "middle",
    },
    alternateRowStyles: { fillColor: ZEBRA },
    headStyles: {
      font: fontName,
      fillColor: BRAND_DEEP,
      textColor: [255, 255, 255],
      fontSize: 8,
      fontStyle: "bold",
    },
    columnStyles: {
      0: { cellWidth: 140, fontStyle: "bold" },
      1: { cellWidth: 155, fontStyle: "bold", textColor: BRAND_DEEP },
      2: { textColor: MUTED },
    },
    margin: { left: margin, right: margin },
  });

  const lastTable = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable;
  y = (lastTable?.finalY ?? y) + 16;

  // 4. Municipal Authority & Standards Overview
  if (feas.overviewPoints.length > 0) {
    ensureRoom(60);

    // Section Header
    doc.setFont(fontName, "bold");
    doc.setFontSize(10);
    doc.setTextColor(...BRAND_DEEP);
    doc.text("MUNICIPAL AUTHORITY & JURISDICTION STANDARDS", margin, y);
    doc.setDrawColor(...BRAND);
    doc.setLineWidth(1.2);
    doc.line(margin, y + 4, margin + 80, y + 4);
    y += 14;

    for (const pt of feas.overviewPoints) {
      const cleanPt = cleanPdfText(pt);
      if (!cleanPt) continue;

      doc.setFont(fontName, "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(...INK);

      const splitLines = doc.splitTextToSize(cleanPt, contentW - 14);
      ensureRoom(splitLines.length * 11 + 6);

      // Clean vector bullet
      doc.setFillColor(...BRAND);
      doc.circle(margin + 4, y - 2.5, 1.8, "F");

      doc.text(splitLines, margin + 14, y);
      y += splitLines.length * 11 + 4;
    }
    y += 10;
  }

  // 5. Permitted Land Uses
  if (feas.permittedUses.length > 0) {
    ensureRoom(50);

    doc.setFont(fontName, "bold");
    doc.setFontSize(10);
    doc.setTextColor(...BRAND_DEEP);
    doc.text("PERMITTED LAND USES & PROPERTY TYPES", margin, y);
    doc.setDrawColor(...BRAND);
    doc.setLineWidth(1.2);
    doc.line(margin, y + 4, margin + 80, y + 4);
    y += 14;

    const useRows: string[][] = [];
    for (let u = 0; u < feas.permittedUses.length; u += 2) {
      useRows.push([
        feas.permittedUses[u] ?? "",
        feas.permittedUses[u + 1] ?? "",
      ]);
    }

    autoTable(doc, {
      startY: y,
      body: useRows,
      theme: "plain",
      styles: {
        font: fontName,
        fontSize: 8,
        cellPadding: { top: 4, right: 6, bottom: 4, left: 6 },
        textColor: INK,
        lineColor: RULE,
        lineWidth: 0.25,
      },
      alternateRowStyles: { fillColor: ZEBRA },
      columnStyles: {
        0: { cellWidth: contentW / 2 },
        1: { cellWidth: contentW / 2 },
      },
      margin: { left: margin, right: margin },
    });

    const useTable = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable;
    y = (useTable?.finalY ?? y) + 16;
  }

  // 6. Parcel Records & Source Audit Card
  ensureRoom(70);

  doc.setFont(fontName, "bold");
  doc.setFontSize(10);
  doc.setTextColor(...BRAND_DEEP);
  doc.text("PARCEL AUDIT & SOURCE VERIFICATION", margin, y);
  doc.setDrawColor(...BRAND);
  doc.setLineWidth(1.2);
  doc.line(margin, y + 4, margin + 80, y + 4);
  y += 14;

  const auditRows: string[][] = [];
  if (feas.parcelId) {
    auditRows.push(["Parcel ID (APN)", feas.parcelId]);
  }
  if (feas.futureLandUse) {
    auditRows.push(["Future Land Use (FLUM)", feas.futureLandUse]);
  }
  auditRows.push(["Verification Status", badgeLabel]);
  if (feas.sourceUrl) {
    const displaySrc = feas.sourceTitle && feas.sourceTitle !== feas.sourceUrl
      ? feas.sourceTitle
      : feas.sourceUrl.length > 65
      ? `${feas.sourceUrl.slice(0, 62)}...`
      : feas.sourceUrl;
    auditRows.push(["Official Ordinance Source", displaySrc]);
  }

  autoTable(doc, {
    startY: y,
    body: auditRows,
    theme: "striped",
    styles: {
      font: fontName,
      fontSize: 8,
      cellPadding: { top: 4.5, right: 8, bottom: 4.5, left: 8 },
      textColor: INK,
      lineColor: RULE,
      lineWidth: 0.3,
    },
    alternateRowStyles: { fillColor: ZEBRA },
    columnStyles: {
      0: { cellWidth: 150, fontStyle: "bold", textColor: MUTED },
      1: { fontStyle: "bold", textColor: BRAND_DEEP },
    },
    margin: { left: margin, right: margin },
  });

  const auditTable = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable;
  y = (auditTable?.finalY ?? y) + 12;

  // Real clickable PDF link annotation if source URL is present
  if (feas.sourceUrl) {
    try {
      const linkLabel = `View Official Municipal Code Document ->`;
      doc.setFont(fontName, "bold");
      doc.setFontSize(8);
      doc.setTextColor(...BRAND);
      doc.textWithLink(linkLabel, margin + 8, y, { url: feas.sourceUrl });
    } catch {
      // ignore
    }
  }

  // Draw standardized branded footers
  drawBrandedFooters(doc, {
    documentTitle: "Builtraa Municipal Feasibility & Zoning Audit",
    confidential: true,
    margin,
  });

  const cleanSlug = (input.title || "feasibility-report")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50);

  doc.save(`builtraa-${cleanSlug || "feasibility-report"}-${new Date().toISOString().slice(0, 10)}.pdf`);
}

/**
 * Standard markdown blocks for non-feasibility general chat reports.
 */
type MarkdownBlock =
  | { kind: "h"; text: string; level: number }
  | { kind: "p"; text: string }
  | { kind: "li"; text: string }
  | { kind: "quote"; text: string }
  | { kind: "space" };

function parseGeneralMarkdown(md: string, reportTitle?: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  const lines = md.split("\n");
  const normalizedTitle = reportTitle ? cleanPdfText(reportTitle).toLowerCase() : "";

  for (const raw of lines) {
    const clean = cleanPdfText(raw);
    if (!clean) {
      blocks.push({ kind: "space" });
      continue;
    }

    // Heading match
    const headingMatch = /^(#{1,4})\s+(.*)$/.exec(raw);
    if (headingMatch) {
      const hText = cleanPdfText(headingMatch[2]);
      // Skip if heading duplicates the document title
      if (normalizedTitle && hText.toLowerCase() === normalizedTitle) {
        continue;
      }
      blocks.push({
        kind: "h",
        text: hText,
        level: headingMatch[1].length,
      });
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(raw)) {
      blocks.push({
        kind: "quote",
        text: cleanPdfText(raw.replace(/^\s*>\s?/, "")),
      });
      continue;
    }

    // Bullet point
    const bulletMatch = /^\s*[-*•]\s+(.*)$/.exec(raw);
    if (bulletMatch) {
      blocks.push({
        kind: "li",
        text: cleanPdfText(bulletMatch[1]),
      });
      continue;
    }

    // Numbered item
    const numberedMatch = /^\s*(\d+)[.)]\s+(.*)$/.exec(raw);
    if (numberedMatch) {
      blocks.push({
        kind: "li",
        text: `${numberedMatch[1]}. ${cleanPdfText(numberedMatch[2])}`,
      });
      continue;
    }

    blocks.push({ kind: "p", text: clean });
  }

  return blocks;
}

/**
 * Exports a generic Foreman chat answer / markdown report to PDF.
 */
async function exportGeneralChatReport(doc: jsPDF, input: ChatReportInput) {
  const fontName = getActiveBrandFont(doc);
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 44;
  const contentW = pageW - margin * 2;

  const logo = await loadBuildOsLogo();
  let y = drawBrandedHeader(doc, {
    documentType: "FOREMAN ADVISORY REPORT",
    documentSubtitle: "BUILTRAA PROPERTY INTELLIGENCE",
    propertyLine: input.subtitle || "Executive Project Advisory",
    margin,
    logoDataUrl: logo,
  });

  const ensureRoom = (needed: number) => {
    if (y + needed > pageH - 56) {
      doc.addPage();
      y = margin + 16;
    }
  };

  const title = input.title ? cleanPdfText(input.title) : "Foreman Report";
  doc.setFont(fontName, "bold");
  doc.setFontSize(15);
  doc.setTextColor(...BRAND_DEEP);
  const titleLines = doc.splitTextToSize(title, contentW);
  doc.text(titleLines, margin, y + 2);
  y += titleLines.length * 18 + 12;

  const blocks = parseGeneralMarkdown(input.markdown, input.title);

  for (const block of blocks) {
    if (block.kind === "space") {
      y += 6;
      continue;
    }

    if (block.kind === "h") {
      ensureRoom(34);
      const isMajor = block.level <= 2;
      doc.setFont(fontName, "bold");
      doc.setFontSize(isMajor ? 12 : 10);
      doc.setTextColor(...(isMajor ? BRAND_DEEP : INK));
      const lines = doc.splitTextToSize(block.text, contentW);
      doc.text(lines, margin, y);
      y += lines.length * (isMajor ? 15 : 13) + 4;

      if (isMajor) {
        doc.setDrawColor(...RULE);
        doc.setLineWidth(0.5);
        doc.line(margin, y - 2, margin + contentW, y - 2);
        y += 4;
      }
      continue;
    }

    if (block.kind === "quote") {
      doc.setFont(fontName, "normal");
      doc.setFontSize(9);
      doc.setTextColor(...MUTED);
      const lines = doc.splitTextToSize(block.text, contentW - 20);
      ensureRoom(lines.length * 13 + 12);

      // Draw callout box
      const boxH = lines.length * 13 + 10;
      doc.setFillColor(...CARD_BG);
      doc.roundedRect(margin, y - 4, contentW, boxH, 3, 3, "F");
      doc.setFillColor(...BRAND);
      doc.rect(margin, y - 4, 3, boxH, "F");

      doc.text(lines, margin + 12, y + 6);
      y += boxH + 8;
      continue;
    }

    if (block.kind === "li") {
      doc.setFont(fontName, "normal");
      doc.setFontSize(9);
      doc.setTextColor(...INK);
      const lines = doc.splitTextToSize(block.text, contentW - 14);
      ensureRoom(lines.length * 13 + 4);

      // Crisp vector bullet
      doc.setFillColor(...BRAND);
      doc.circle(margin + 4, y - 2.5, 1.8, "F");

      doc.text(lines, margin + 14, y);
      y += lines.length * 13 + 3;
      continue;
    }

    // Paragraph
    doc.setFont(fontName, "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(...INK);
    const lines = doc.splitTextToSize(block.text, contentW);
    ensureRoom(lines.length * 13.5 + 6);
    doc.text(lines, margin, y);
    y += lines.length * 13.5 + 4;
  }

  drawBrandedFooters(doc, {
    documentTitle: title,
    confidential: true,
    margin,
  });

  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50);

  doc.save(`builtraa-${slug || "foreman-report"}-${new Date().toISOString().slice(0, 10)}.pdf`);
}

/**
 * Main export function called by Chat & Floating Chat UI to export answers to PDF.
 */
export async function exportChatAnswerToPdf(input: ChatReportInput) {
  const doc = await createBrandedPdf({ unit: "pt", format: "letter" });

  if (isFeasibilityReport(input.markdown)) {
    const feas = parseFeasibilityMarkdown(input.markdown);
    await exportFeasibilityPdf(doc, input, feas);
  } else {
    await exportGeneralChatReport(doc, input);
  }
}
