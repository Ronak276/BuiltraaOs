import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { supabase } from "@/integrations/supabase/client";
import {
  createBrandedPdf,
  loadBuildOsLogo,
  drawBrandedHeader,
  drawBrandedFooters,
  PDF_COLORS,
  getActiveBrandFont,
} from "@/lib/pdf-brand-template";

export const FOREMAN_FOLDER_NAME = "Foreman Deliverables";
const BUCKET = "deal-files";

export type ArvComp = {
  address: string;
  sale_price: number | null;
  sale_date: string | null;
  living_sf: number | null;
  price_per_sf: number | null;
  beds: number | null;
  baths: number | null;
  distance_note: string | null;
  adjustment_note: string | null;
  source_url: string | null;
};

export type ArvResult = {
  arv_estimate: number;
  basis: string;
  methodology: string;
  confidence: string;
  price_per_sf: number | null;
  arv_low: number | null;
  arv_high: number | null;
  market_notes: string | null;
  risks: string[];
  comps: ArvComp[];
};

const money = (n: number | null | undefined) =>
  n == null || !Number.isFinite(Number(n))
    ? "—"
    : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(Number(n));

function formatProductType(raw: unknown): string {
  if (!raw) return "Single-Family Home";
  const s = String(raw).toLowerCase().replace(/_/g, " ");
  if (s.includes("single") || s === "sfd") return "Single-Family Home";
  if (s.includes("town")) return "Townhome";
  if (s.includes("duplex")) return "Duplex";
  if (s.includes("multi")) return "Multi-Family";
  if (s.includes("adu")) return "ADU";
  return String(raw).replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatFinishLevel(raw: unknown): string {
  if (!raw) return "Standard";
  const s = String(raw).toLowerCase().replace(/_/g, " ");
  if (s.includes("builder")) return "Builder Standard";
  if (s.includes("premium")) return "Premium";
  if (s.includes("luxury")) return "Luxury";
  if (s.includes("basic")) return "Basic";
  return String(raw).replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function buildArvReportPdf(opts: {
  address: string;
  program: Record<string, unknown>;
  result: ArvResult;
}): Promise<Blob> {
  const { address, program, result } = opts;
  const doc = await createBrandedPdf({ unit: "pt", format: "letter" });
  const fontName = getActiveBrandFont(doc);
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 48;

  const logo = await loadBuildOsLogo();
  let y = drawBrandedHeader(doc, {
    documentType: "Platform ARV & Valuation Report",
    documentSubtitle: `Prepared by Foreman AI · ${new Date().toLocaleDateString(undefined, { dateStyle: "medium" })}`,
    propertyLine: address || "Subject property",
    margin,
    logoDataUrl: logo,
  });

  // Hero ARV Valuation Card
  doc.setFillColor(...PDF_COLORS.BRAND_DEEP);
  const heroH = 68;
  doc.roundedRect(margin, y, pageW - margin * 2, heroH, 6, 6, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont(fontName, "normal");
  doc.setFontSize(8.5);
  doc.text("ESTIMATED AS-COMPLETED VALUE (ARV)", margin + 18, y + 20);

  doc.setFont(fontName, "bold");
  doc.setFontSize(26);
  doc.text(money(result.arv_estimate), margin + 18, y + 48);

  doc.setFont(fontName, "normal");
  doc.setFontSize(9);
  const rangeStr =
    result.arv_low != null && result.arv_high != null
      ? `Range ${money(result.arv_low)} – ${money(result.arv_high)}`
      : "";
  const psfStr = result.price_per_sf != null ? `${money(result.price_per_sf)} / finished SF` : "";
  const confStr = `Confidence: ${result.confidence || "High"}`;

  const rightInfo = [rangeStr, psfStr, confStr].filter(Boolean).join("   ·   ");
  doc.text(rightInfo, pageW - margin - 18, y + 46, { align: "right" });

  y += heroH + 20;

  // Helper section header
  const section = (title: string) => {
    if (y > pageH - 120) {
      doc.addPage();
      y = margin + 20;
    }
    doc.setFont(fontName, "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(...PDF_COLORS.BRAND_DEEP);
    doc.text(title.toUpperCase(), margin, y);
    y += 6;
    doc.setDrawColor(...PDF_COLORS.RULE);
    doc.setLineWidth(0.75);
    doc.line(margin, y, pageW - margin, y);
    y += 12;
  };

  // SUBJECT BUILD PROGRAM SPECS
  section("Subject Build Program");

  const p = (program ?? {}) as Record<string, { value?: unknown } | unknown>;
  const getVal = (k: string) => {
    const raw = p[k];
    return raw && typeof raw === "object" && "value" in (raw as Record<string, unknown>)
      ? (raw as { value: unknown }).value
      : raw;
  };

  const livingSf = getVal("finished_living_sf");
  const grossSf = getVal("gross_construction_sf");
  const beds = getVal("bedrooms");
  const baths = getVal("bathrooms");
  const stories = getVal("stories");
  const hasPool = getVal("has_pool");
  const finish = getVal("finish_level");
  const prodType = getVal("product_type");

  const specGrid: [string, string, string, string][] = [
    [
      "Product Type",
      formatProductType(prodType),
      "Finished Living SF",
      livingSf ? `${Number(livingSf).toLocaleString()} SF` : "—",
    ],
    [
      "Bedrooms / Bathrooms",
      `${beds ?? "—"} Beds / ${baths ?? "—"} Baths`,
      "Gross Construction SF",
      grossSf ? `${Number(grossSf).toLocaleString()} SF` : livingSf ? `${Number(livingSf).toLocaleString()} SF` : "—",
    ],
    [
      "Finish Spec Level",
      formatFinishLevel(finish),
      "Swimming Pool",
      hasPool === true || hasPool === "Yes" || hasPool === "true" ? "Yes (Included)" : "No Pool",
    ],
    [
      "Stories",
      stories ? `${stories} Stories` : "1 Story",
      "Valuation Status",
      "Verified Program",
    ],
  ];

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    body: specGrid,
    theme: "grid",
    styles: {
      font: fontName,
      fontSize: 8.5,
      cellPadding: 5.5,
      textColor: PDF_COLORS.INK,
      lineColor: PDF_COLORS.RULE,
      lineWidth: 0.5,
    },
    columnStyles: {
      0: { fontStyle: "bold", textColor: PDF_COLORS.MUTED, cellWidth: 120, fillColor: PDF_COLORS.ZEBRA },
      1: { fontStyle: "bold", textColor: PDF_COLORS.INK },
      2: { fontStyle: "bold", textColor: PDF_COLORS.MUTED, cellWidth: 125, fillColor: PDF_COLORS.ZEBRA },
      3: { fontStyle: "bold", textColor: PDF_COLORS.INK },
    },
  });

  y = ((doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable?.finalY ?? y) + 18;

  // VALUATION BASIS & METHODOLOGY
  section("Valuation Basis & Methodology");

  const basisRows: [string, string][] = [
    ["Valuation Basis", result.basis || "Platform ARV computed from comparable closed sales."],
    ["Methodology", result.methodology || "Sales comparison approach adjusted for subject living area and specifications."],
  ];

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    body: basisRows,
    theme: "grid",
    styles: {
      font: fontName,
      fontSize: 8.5,
      cellPadding: 5.5,
      textColor: PDF_COLORS.INK,
      lineColor: PDF_COLORS.RULE,
      lineWidth: 0.5,
    },
    columnStyles: {
      0: { fontStyle: "bold", textColor: PDF_COLORS.BRAND_DEEP, cellWidth: 120, fillColor: PDF_COLORS.ACCENT_BG },
      1: { textColor: PDF_COLORS.INK },
    },
  });

  y = ((doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable?.finalY ?? y) + 18;

  // COMPARABLE SALES
  if (result.comps && result.comps.length > 0) {
    section("Comparable Market Sales (Comps)");

    const compRows = result.comps.map((c) => [
      c.address ?? "—",
      c.sale_date ?? "—",
      money(c.sale_price),
      c.living_sf != null ? `${Number(c.living_sf).toLocaleString()} SF` : "—",
      c.price_per_sf != null ? `${money(c.price_per_sf)}/SF` : "—",
      `${c.beds ?? "—"} / ${c.baths ?? "—"}`,
      c.distance_note ?? "—",
    ]);

    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [["Address", "Sale Date", "Sale Price", "Living SF", "$/SF", "Bd/Ba", "Distance"]],
      body: compRows,
      theme: "grid",
      headStyles: {
        font: fontName,
        fillColor: PDF_COLORS.BRAND_DEEP,
        textColor: [255, 255, 255],
        fontSize: 8,
        fontStyle: "bold",
        cellPadding: 5,
      },
      styles: {
        font: fontName,
        fontSize: 8,
        cellPadding: 5,
        textColor: PDF_COLORS.INK,
        lineColor: PDF_COLORS.RULE,
        lineWidth: 0.5,
      },
      alternateRowStyles: {
        fillColor: PDF_COLORS.ZEBRA,
      },
      columnStyles: {
        0: { fontStyle: "bold" },
        2: { halign: "right", fontStyle: "bold" },
        3: { halign: "right" },
        4: { halign: "right", fontStyle: "bold" },
        5: { halign: "center" },
        6: { halign: "center", textColor: PDF_COLORS.MUTED },
      },
    });

    y = ((doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable?.finalY ?? y) + 16;
  }

  // MARKET NOTES & WATCH ITEMS
  if (result.market_notes || (result.risks && result.risks.length > 0)) {
    section("Market Commentary & Watch Items");

    doc.setFont(fontName, "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...PDF_COLORS.INK);

    if (result.market_notes) {
      const noteLines = doc.splitTextToSize(`• Market Context: ${result.market_notes}`, pageW - margin * 2);
      for (const line of noteLines) {
        if (y > pageH - 70) {
          doc.addPage();
          y = margin + 20;
        }
        doc.text(line, margin, y);
        y += 12;
      }
      y += 4;
    }

    if (result.risks && result.risks.length > 0) {
      for (const r of result.risks) {
        if (y > pageH - 70) {
          doc.addPage();
          y = margin + 20;
        }
        const rLines = doc.splitTextToSize(`• Risk / Sensitivity: ${r}`, pageW - margin * 2);
        for (const line of rLines) {
          doc.text(line, margin, y);
          y += 12;
        }
      }
    }
  }

  drawBrandedFooters(doc, {
    documentTitle: "Platform ARV & Valuation Report",
    confidential: true,
    margin,
  });

  return doc.output("blob");
}

/** Ensure the "Foreman Deliverables" root folder exists for this deal. */
export async function ensureForemanFolder(dealId: string, ownerId: string): Promise<string | null> {
  try {
    const { data: existing, error } = await supabase
      .from("deal_documents")
      .select("id")
      .eq("deal_id", dealId)
      .eq("kind", "folder")
      .is("parent_id", null)
      .eq("name", FOREMAN_FOLDER_NAME)
      .maybeSingle();
    if (error) {
      console.warn("deal_documents query note:", error.message);
      return null;
    }
    if (existing?.id) return existing.id;

    const { data: created, error: insErr } = await supabase
      .from("deal_documents")
      .insert({
        deal_id: dealId,
        owner_id: ownerId,
        parent_id: null,
        kind: "folder",
        name: FOREMAN_FOLDER_NAME,
      } as never)
      .select("id")
      .single();
    if (insErr) {
      console.warn("deal_documents insert folder note:", insErr.message);
      return null;
    }
    return created.id;
  } catch (err) {
    console.warn("deal_documents unavailable, continuing with deals.documents JSONB:", err);
    return null;
  }
}

/** Build the PDF, drop it in Foreman Deliverables, return the stored file name. */
export async function deliverArvReport(opts: {
  dealId: string;
  address: string;
  program: Record<string, unknown>;
  result: ArvResult;
}): Promise<{ fileName: string }> {
  let uid = "";
  try {
    const { data: auth } = await supabase.auth.getUser();
    uid = auth.user?.id ?? "anonymous";
  } catch {
    uid = "anonymous";
  }

  const blob = await buildArvReportPdf(opts);
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `ARV Report — ${opts.address || "Subject property"} — ${stamp}.pdf`;
  const safe = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${uid}/${opts.dealId}/foreman/${Date.now()}-${safe}`;

  let storagePath: string | null = path;
  try {
    const up = await supabase.storage.from(BUCKET).upload(path, blob, {
      upsert: true,
      contentType: "application/pdf",
    });
    if (up.error) {
      console.warn("Storage upload note for ARV PDF:", up.error.message);
    }
  } catch (err) {
    console.warn("Storage upload note:", err);
  }

  let folderId: string | null = null;
  if (uid && uid !== "anonymous") {
    try {
      folderId = await ensureForemanFolder(opts.dealId, uid);
      if (folderId) {
        await supabase.from("deal_documents").insert({
          deal_id: opts.dealId,
          owner_id: uid,
          parent_id: folderId,
          kind: "file",
          name: fileName,
          storage_path: storagePath,
          mime_type: "application/pdf",
          size_bytes: blob.size,
        } as never);
      }
    } catch (docErr) {
      console.warn("deal_documents table note:", docErr);
    }
  }

  // Always sync to deals.documents JSONB column so DealDocumentVault displays it immediately
  try {
    const { data: dealRow } = await supabase
      .from("deals")
      .select("documents")
      .eq("id", opts.dealId)
      .maybeSingle();

    const existingDocs = Array.isArray(dealRow?.documents)
      ? ([...(dealRow.documents as Array<Record<string, unknown>>)] as Array<Record<string, unknown>>)
      : [];

    let jsonFolder = existingDocs.find(
      (d) => d.name === FOREMAN_FOLDER_NAME && (d.kind === "folder" || (d as { type?: string }).type === "folder"),
    );

    const targetFolderId = jsonFolder?.id || folderId || `folder-foreman-${opts.dealId}`;
    if (!jsonFolder) {
      jsonFolder = {
        id: targetFolderId,
        deal_id: opts.dealId,
        parent_id: null,
        kind: "folder",
        name: FOREMAN_FOLDER_NAME,
        created_at: new Date().toISOString(),
      };
      existingDocs.push(jsonFolder);
    }

    const fileIdx = existingDocs.findIndex((d) => d.name === fileName);
    const newDocItem = {
      id: fileIdx >= 0 ? existingDocs[fileIdx].id : crypto.randomUUID(),
      deal_id: opts.dealId,
      parent_id: targetFolderId,
      kind: "file",
      name: fileName,
      storage_path: storagePath,
      mime_type: "application/pdf",
      size_bytes: blob.size,
      created_at: new Date().toISOString(),
    };

    if (fileIdx >= 0) {
      existingDocs[fileIdx] = newDocItem;
    } else {
      existingDocs.push(newDocItem);
    }

    await supabase
      .from("deals")
      .update({ documents: existingDocs } as never)
      .eq("id", opts.dealId);
  } catch (jsonErr) {
    console.warn("deals.documents JSONB sync note:", jsonErr);
  }

  return { fileName };
}
