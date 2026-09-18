import { jsPDF } from "jspdf";
import logoAsset from "@/assets/buildos-logo.png.asset.json";
import { ensureBrandFonts } from "./brand-fonts";

export { ensureBrandFonts };

/**
 * Creates a pre-configured jsPDF document instance with BuildOS brand fonts (Manrope) registered.
 */
export async function createBrandedPdf(opts: {
  orientation?: "p" | "portrait" | "l" | "landscape";
  unit?: "pt" | "mm" | "in";
  format?: string | [number, number];
} = {}): Promise<jsPDF> {
  const doc = new jsPDF({
    orientation: opts.orientation ?? "portrait",
    unit: opts.unit ?? "pt",
    format: opts.format ?? "letter",
  });
  await ensureBrandFonts(doc);
  return doc;
}

export function getActiveBrandFont(doc: jsPDF): string {
  try {
    const list = doc.getFontList();
    if (list && list["Manrope"]) return "Manrope";
  } catch {
    // ignore
  }
  return "helvetica";
}

export const PDF_COLORS = {
  BRAND_DEEP: [40, 48, 110] as [number, number, number], // #28306e Deep Navy/Indigo
  BRAND: [66, 82, 168] as [number, number, number],       // #4252a8 Royal Brand Blue
  INK: [24, 26, 34] as [number, number, number],          // #181a22 High-contrast text
  MUTED: [120, 124, 138] as [number, number, number],     // #787c8a Secondary text
  RULE: [225, 227, 235] as [number, number, number],      // #e1e3eb Dividers
  ZEBRA: [247, 248, 251] as [number, number, number],     // #f7f8fb Alternating rows
  WHITE: [255, 255, 255] as [number, number, number],
  ACCENT_BG: [240, 243, 255] as [number, number, number],
};

let cachedLogoDataUrl: string | null = null;

/**
 * Trims leading/trailing whitespace & transparency from image in browser canvas
 */
async function trimImageWhitespace(dataUrl: string): Promise<string> {
  if (typeof window === "undefined" || typeof document === "undefined") return dataUrl;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const data = imgData.data;
        let minX = canvas.width,
          maxX = 0,
          minY = canvas.height,
          maxY = 0;
        let found = false;
        for (let y = 0; y < canvas.height; y++) {
          for (let x = 0; x < canvas.width; x++) {
            const i = (y * canvas.width + x) * 4;
            const r = data[i],
              g = data[i + 1],
              b = data[i + 2],
              a = data[i + 3];
            if (a > 30 && (r < 245 || g < 245 || b < 245)) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
              found = true;
            }
          }
        }
        if (!found || minX >= maxX || minY >= maxY) {
          resolve(dataUrl);
          return;
        }
        const trimW = maxX - minX + 1;
        const trimH = maxY - minY + 1;
        const outCanvas = document.createElement("canvas");
        outCanvas.width = trimW;
        outCanvas.height = trimH;
        const outCtx = outCanvas.getContext("2d");
        if (!outCtx) {
          resolve(dataUrl);
          return;
        }
        outCtx.drawImage(canvas, minX, minY, trimW, trimH, 0, 0, trimW, trimH);
        resolve(outCanvas.toDataURL("image/png"));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/**
 * Loads the BuildOS logo as a data URL, trimmed flush to its visual mark, with in-memory caching.
 */
export async function loadBuildOsLogo(): Promise<string | null> {
  if (cachedLogoDataUrl) return cachedLogoDataUrl;

  // If running in Node test environment
  if (typeof window === "undefined") {
    try {
      const fs = await import("fs");
      const path = await import("path");
      const filePath = path.resolve(process.cwd(), "public/buildos-logo.png");
      if (fs.existsSync(filePath)) {
        const buf = fs.readFileSync(filePath);
        cachedLogoDataUrl = `data:image/png;base64,${buf.toString("base64")}`;
        return cachedLogoDataUrl;
      }
    } catch {
      // continue to web fetch
    }
  }

  const candidateUrls = ["/buildos-logo.png", "/buildos-logo.jpg", "/Media (1).jpg", logoAsset?.url].filter(
    Boolean,
  ) as string[];

  for (const url of candidateUrls) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        const blob = await res.blob();
        const rawDataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.readAsDataURL(blob);
        });
        if (rawDataUrl.startsWith("data:image/")) {
          const trimmed = await trimImageWhitespace(rawDataUrl);
          cachedLogoDataUrl = trimmed;
          return trimmed;
        }
      }
    } catch {
      // try next candidate
    }
  }

  return null;
}

export type BrandedHeaderOpts = {
  documentType: string;
  documentSubtitle?: string | null;
  propertyLine?: string | null;
  margin?: number;
  logoDataUrl?: string | null;
  companyName?: string | null;
  companyContactLines?: string[];
  companyLicense?: string | null;
};

/**
 * Draws the standardized BuildOS branded header on the first page of a document.
 * Returns the starting Y coordinate for subsequent document content.
 */
export function drawBrandedHeader(doc: jsPDF, opts: BrandedHeaderOpts): number {
  const margin = opts.margin ?? 48;
  const pageW = doc.internal.pageSize.getWidth();
  const logo = opts.logoDataUrl;

  if (logo) {
    try {
      const logoH = 28;
      const logoW = Math.round(logoH * 3.44); // ~96pt
      doc.addImage(logo, "PNG", margin, margin - 4, logoW, logoH);
    } catch {
      // fallback vector badge if format mismatch
      drawFallbackLogo(doc, margin);
    }
  } else {
    drawFallbackLogo(doc, margin);
  }

  // Right-aligned Document Classification
  const fontName = getActiveBrandFont(doc);
  const rightX = pageW - margin;
  doc.setFont(fontName, "bold");
  doc.setFontSize(10);
  doc.setTextColor(...PDF_COLORS.INK);
  doc.text(opts.documentType.toUpperCase(), rightX, margin + 4, { align: "right" });

  const subtitle = opts.documentSubtitle || opts.companyName;
  if (subtitle) {
    doc.setFont(fontName, "normal");
    doc.setFontSize(8);
    doc.setTextColor(...PDF_COLORS.MUTED);
    doc.text(subtitle.toUpperCase(), rightX, margin + 17, { align: "right" });
  }

  // Header Divider
  doc.setDrawColor(...PDF_COLORS.RULE);
  doc.setLineWidth(0.65);
  doc.line(margin, margin + 30, pageW - margin, margin + 30);

  let startY = margin + 46;

  if (opts.companyName || opts.companyContactLines?.length || opts.companyLicense) {
    doc.setFont(fontName, "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...PDF_COLORS.INK);
    if (opts.companyName) {
      doc.text(opts.companyName, margin, startY);
      startY += 11;
    }

    if (opts.companyContactLines?.length) {
      doc.setFont(fontName, "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(...PDF_COLORS.MUTED);
      const contactText = opts.companyContactLines.join("   ·   ");
      const splitLines = doc.splitTextToSize(contactText, pageW - margin * 2);
      doc.text(splitLines, margin, startY);
      startY += splitLines.length * 9.5;
    }

    if (opts.companyLicense) {
      doc.setFont(fontName, "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(...PDF_COLORS.BRAND);
      doc.text(opts.companyLicense, margin, startY);
      startY += 10;
    }

    startY += 6;
  }

  if (opts.propertyLine) {
    doc.setFont(fontName, "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...PDF_COLORS.MUTED);
    doc.text(opts.propertyLine.toUpperCase(), margin, startY);
    startY += 16;
  }

  return startY;
}

function drawFallbackLogo(doc: jsPDF, margin: number) {
  const fontName = getActiveBrandFont(doc);
  // Sleek vector mark with "B" monogram + wordmark
  doc.setFillColor(...PDF_COLORS.BRAND_DEEP);
  doc.roundedRect(margin, margin - 4, 22, 22, 3, 3, "F");
  doc.setTextColor(...PDF_COLORS.WHITE);
  doc.setFont(fontName, "bold");
  doc.setFontSize(14);
  doc.text("B", margin + 6.5, margin + 12.5);

  doc.setFont(fontName, "bold");
  doc.setFontSize(15);
  doc.setTextColor(...PDF_COLORS.INK);
  doc.text("BUILDOS", margin + 28, margin + 11);
}

export type BrandedFooterOpts = {
  documentTitle?: string;
  generatedAt?: string;
  confidential?: boolean;
  margin?: number;
};

/**
 * Iterates through all pages in the jsPDF document and draws the standardized BuildOS footer.
 */
export function drawBrandedFooters(doc: jsPDF, opts?: BrandedFooterOpts) {
  const fontName = getActiveBrandFont(doc);
  const margin = opts?.margin ?? 48;
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const total = doc.getNumberOfPages();
  const dateStr = opts?.generatedAt
    ? new Date(opts.generatedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })
    : new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });

  const isConfidential = opts?.confidential !== false;

  for (let p = 1; p <= total; p++) {
    doc.setPage(p);

    // Subtle divider rule
    doc.setDrawColor(...PDF_COLORS.RULE);
    doc.setLineWidth(0.6);
    doc.line(margin, pageH - 46, pageW - margin, pageH - 46);

    // Left info
    doc.setFont(fontName, "normal");
    doc.setFontSize(8);
    doc.setTextColor(...PDF_COLORS.MUTED);
    const leftText = opts?.documentTitle
      ? `${opts.documentTitle}${isConfidential ? " · Confidential" : ""}`
      : `Generated ${dateStr}${isConfidential ? " · Confidential" : ""}`;
    doc.text(leftText, margin, pageH - 32);

    // Center signature
    doc.setFont(fontName, "normal");
    doc.setFontSize(8);
    doc.setTextColor(...PDF_COLORS.MUTED);
    doc.text("Underwritten on BuildOS.", pageW / 2, pageH - 32, { align: "center" });

    // Right pagination
    doc.text(`Page ${p} of ${total}`, pageW - margin, pageH - 32, { align: "right" });
  }
}

/**
 * Triggers a browser download of a generated PDF and returns the Blob for persistence.
 */
export function downloadAndReturnPdfBlob(doc: jsPDF, filename: string): Blob {
  const blob = doc.output("blob");
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    try {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch {
      // browser download fallback
    }
  }
  return blob;
}

/**
 * Extracts raw base64 string from a jsPDF document for direct email attachments.
 */
export function getPdfBase64(doc: jsPDF): string {
  const dataUri = doc.output("datauristring");
  const commaIdx = dataUri.indexOf(",");
  return commaIdx !== -1 ? dataUri.slice(commaIdx + 1) : dataUri;
}

