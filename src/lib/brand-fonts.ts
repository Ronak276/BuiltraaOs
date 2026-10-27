import type { jsPDF } from "jspdf";

interface FontCache {
  manropeRegular?: string;
  manropeBold?: string;
  manropeSemiBold?: string;
  monoRegular?: string;
}

const fontCache: FontCache = {};

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  let binary = "";
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize) as unknown as number[]);
  }
  return btoa(binary);
}

async function loadFontAsBase64(filename: string): Promise<string | null> {
  // 1. Node environment (SSR, test, script)
  if (typeof window === "undefined") {
    try {
      const fs = await import("fs");
      const path = await import("path");
      const filePath = path.resolve(process.cwd(), `public/fonts/${filename}`);
      if (fs.existsSync(filePath)) {
        return fs.readFileSync(filePath).toString("base64");
      }
    } catch {
      // continue to browser fetch
    }
  }

  // 2. Browser environment
  if (typeof fetch !== "undefined") {
    try {
      const res = await fetch(`/fonts/${filename}`);
      if (res.ok) {
        const buf = await res.arrayBuffer();
        return arrayBufferToBase64(buf);
      }
    } catch (err) {
      console.warn(`[brand-fonts] Failed to fetch /fonts/${filename}:`, err);
    }
  }

  return null;
}

/**
 * Registers brand fonts (Manrope Regular, Bold, SemiBold, and IBM Plex Mono)
 * into a jsPDF document instance.
 * Sets the active font family to "Manrope".
 */
export async function ensureBrandFonts(doc: jsPDF): Promise<boolean> {
  try {
    if (!fontCache.manropeRegular) {
      fontCache.manropeRegular = (await loadFontAsBase64("Manrope-Regular.ttf")) || undefined;
    }
    if (!fontCache.manropeBold) {
      fontCache.manropeBold = (await loadFontAsBase64("Manrope-Bold.ttf")) || undefined;
    }
    if (!fontCache.manropeSemiBold) {
      fontCache.manropeSemiBold = (await loadFontAsBase64("Manrope-SemiBold.ttf")) || undefined;
    }
    if (!fontCache.monoRegular) {
      fontCache.monoRegular = (await loadFontAsBase64("IBMPlexMono-Regular.ttf")) || undefined;
    }

    let registered = false;

    if (fontCache.manropeRegular) {
      doc.addFileToVFS("Manrope-Regular.ttf", fontCache.manropeRegular);
      doc.addFont("Manrope-Regular.ttf", "Manrope", "normal");
      registered = true;
    }
    if (fontCache.manropeBold) {
      doc.addFileToVFS("Manrope-Bold.ttf", fontCache.manropeBold);
      doc.addFont("Manrope-Bold.ttf", "Manrope", "bold");
      registered = true;
    }
    if (fontCache.manropeSemiBold) {
      doc.addFileToVFS("Manrope-SemiBold.ttf", fontCache.manropeSemiBold);
      doc.addFont("Manrope-SemiBold.ttf", "Manrope", "semibold");
      registered = true;
    }
    if (fontCache.monoRegular) {
      doc.addFileToVFS("IBMPlexMono-Regular.ttf", fontCache.monoRegular);
      doc.addFont("IBMPlexMono-Regular.ttf", "IBMPlexMono", "normal");
    }

    if (registered) {
      const origSetFont = doc.setFont.bind(doc);
      doc.setFont = function (family: string, style?: string, weight?: string | number) {
        const target =
          !family || family.toLowerCase() === "helvetica" || family.toLowerCase() === "arial" || family.toLowerCase() === "sans-serif"
            ? "Manrope"
            : family;
        // Manrope has no separate italic font in the bundled assets. jsPDF silently
        // substitutes Times when asked for an unavailable family/style pair.
        const normalizedStyle = style?.toLowerCase() === "italic" ? "normal" : style;
        return origSetFont(target, normalizedStyle, weight);
      } as typeof doc.setFont;

      doc.setFont("Manrope", "normal");
      return true;
    }
  } catch (err) {
    console.warn("[brand-fonts] Could not register Manrope brand font, using fallback:", err);
  }

  return false;
}

/**
 * Helper to get the active brand font name from a jsPDF instance
 */
export function getActiveBrandFont(doc: jsPDF): string {
  try {
    const list = doc.getFontList();
    if (list && list["Manrope"]) return "Manrope";
  } catch {
    // ignore
  }
  return "helvetica";
}

/**
 * Helper to get the default brand font name, or 'helvetica' fallback
 */
export function getBrandFontName(hasBrandFonts: boolean): string {
  return hasBrandFonts ? "Manrope" : "helvetica";
}
