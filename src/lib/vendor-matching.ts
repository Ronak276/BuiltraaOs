/**
 * Smart Vendor Matching Helper
 * Performs fuzzy, suffix-stripped, and similarity matching across company vendors.
 */

export interface VendorMatchResult {
  matchedVendor: any | null;
  confidence: number;
  matchType: "exact" | "fuzzy" | "none";
  cleanExtractedName: string;
}

export function cleanVendorName(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/\.pdf$/i, "")
    .replace(/[,\.]/g, "")
    .replace(/\b(llc|inc|incorporated|corp|corporation|co|company|services|group|contracting|enterprises)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function matchVendorSmart(
  extractedVendorName: string,
  vendors: any[]
): VendorMatchResult {
  if (!extractedVendorName || !vendors || vendors.length === 0) {
    return { matchedVendor: null, confidence: 0, matchType: "none", cleanExtractedName: extractedVendorName || "" };
  }

  const rawLower = extractedVendorName.trim().toLowerCase();
  const cleanExtracted = cleanVendorName(extractedVendorName);

  // 1. Exact match (case insensitive)
  const exact = vendors.find(
    (v) => (v.name || "").trim().toLowerCase() === rawLower
  );
  if (exact) {
    return { matchedVendor: exact, confidence: 1.0, matchType: "exact", cleanExtractedName: cleanExtracted };
  }

  // 2. Normalized suffix-free match
  const normalizedMatch = vendors.find((v) => {
    const vClean = cleanVendorName(v.name || "");
    return vClean.length > 2 && (vClean === cleanExtracted || vClean.includes(cleanExtracted) || cleanExtracted.includes(vClean));
  });

  if (normalizedMatch) {
    return { matchedVendor: normalizedMatch, confidence: 0.88, matchType: "fuzzy", cleanExtractedName: cleanExtracted };
  }

  // 3. Substring word-token overlap match
  const extractedWords = cleanExtracted.split(" ").filter((w) => w.length > 2);
  let bestScore = 0;
  let bestMatch: any = null;

  for (const v of vendors) {
    const vClean = cleanVendorName(v.name || "");
    const vWords = vClean.split(" ").filter((w) => w.length > 2);
    if (vWords.length === 0 || extractedWords.length === 0) continue;

    let matchingWords = 0;
    for (const w of extractedWords) {
      if (vWords.some((vw) => vw.includes(w) || w.includes(vw))) {
        matchingWords++;
      }
    }
    const score = matchingWords / Math.max(vWords.length, extractedWords.length);
    if (score > bestScore && score >= 0.5) {
      bestScore = score;
      bestMatch = v;
    }
  }

  if (bestMatch) {
    return { matchedVendor: bestMatch, confidence: bestScore, matchType: "fuzzy", cleanExtractedName: cleanExtracted };
  }

  return { matchedVendor: null, confidence: 0, matchType: "none", cleanExtractedName: cleanExtracted };
}

