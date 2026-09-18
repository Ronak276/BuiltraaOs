import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import logoAsset from "@/assets/buildos-logo.png.asset.json";
import { supabase } from "@/integrations/supabase/client";
import { ensureBrandFonts, getActiveBrandFont } from "./brand-fonts";

const BRAND_DEEP: [number, number, number] = [40, 48, 110];
const BRAND: [number, number, number] = [66, 82, 168];
const INK: [number, number, number] = [24, 26, 34];
const MUTED: [number, number, number] = [120, 124, 138];
const RULE: [number, number, number] = [225, 227, 235];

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

export async function buildArvReportPdf(opts: {
  address: string;
  program: Record<string, unknown>;
  result: ArvResult;
}): Promise<Blob> {
  const { address, program, result } = opts;
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  await ensureBrandFonts(doc);
  const fontName = getActiveBrandFont(doc);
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
  doc.setFont(fontName, "bold");
  doc.setFontSize(16);
  doc.setTextColor(...INK);
  doc.text("BUILDOS", margin + 44, margin + 10);
  doc.setFont(fontName, "normal");
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text("PLATFORM ARV REPORT", margin + 44, margin + 23);

  const rightX = pageW - margin;
  doc.setFont(fontName, "bold");
  doc.setFontSize(11);
  doc.setTextColor(...INK);
  doc.text(address || "Subject property", rightX, margin + 6, { align: "right" });
  doc.setFont(fontName, "normal");
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text(`Prepared by Foreman · ${new Date().toLocaleDateString()}`, rightX, margin + 21, { align: "right" });

  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.5);
  doc.line(margin, margin + 38, pageW - margin, margin + 38);

  let y = margin + 62;

  // Headline value block
  doc.setFillColor(...BRAND_DEEP);
  doc.roundedRect(margin, y - 22, pageW - margin * 2, 62, 6, 6, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont(fontName, "normal");
  doc.setFontSize(8);
  doc.text("ESTIMATED AS-COMPLETED VALUE (ARV)", margin + 16, y - 4);
  doc.setFont(fontName, "bold");
  doc.setFontSize(24);
  doc.text(money(result.arv_estimate), margin + 16, y + 24);
  doc.setFont(fontName, "normal");
  doc.setFontSize(9);
  const rangeText = [
    result.arv_low != null && result.arv_high != null
      ? `Range ${money(result.arv_low)} – ${money(result.arv_high)}`
      : null,
    result.price_per_sf != null ? `${money(result.price_per_sf)} / finished SF` : null,
    `Confidence: ${result.confidence}`,
  ]
    .filter(Boolean)
    .join("   ·   ");
  doc.text(rangeText, pageW - margin - 16, y + 24, { align: "right" });
  y += 62;

  const section = (title: string) => {
    if (y > pageH - 120) {
      doc.addPage();
      y = margin;
    }
    doc.setFont(fontName, "bold");
    doc.setFontSize(10);
    doc.setTextColor(...BRAND);
    doc.text(title.toUpperCase(), margin, y);
    y += 6;
    doc.setDrawColor(...RULE);
    doc.line(margin, y, pageW - margin, y);
    y += 14;
  };

  const body = (text: string) => {
    doc.setFont(fontName, "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(...INK);
    const lines = doc.splitTextToSize(text, pageW - margin * 2);
    for (const line of lines) {
      if (y > pageH - 70) {
        doc.addPage();
        y = margin;
      }
      doc.text(line, margin, y);
      y += 13;
    }
    y += 8;
  };

  section("Subject build program");
  const programRows = Object.entries(program)
    .map(([k, v]) => {
      const val = v && typeof v === "object" ? (v as { value?: unknown }).value : v;
      if (val == null || val === "") return null;
      return [k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()), String(val)];
    })
    .filter(Boolean) as string[][];
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    body: programRows,
    theme: "plain",
    styles: { font: fontName, fontSize: 9, cellPadding: 3, textColor: INK },
    columnStyles: { 0: { fontStyle: "bold", cellWidth: 160, textColor: MUTED } },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 22;

  section("Basis");
  body(result.basis || "—");

  section("Methodology");
  body(result.methodology || "—");

  if (result.comps.length > 0) {
    section("Comparable sales");
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [["Address", "Sold", "Price", "SF", "$/SF", "Bd/Ba"]],
      body: result.comps.map((c) => [
        c.address ?? "—",
        c.sale_date ?? "—",
        money(c.sale_price),
        c.living_sf != null ? String(c.living_sf) : "—",
        c.price_per_sf != null ? money(c.price_per_sf) : "—",
        `${c.beds ?? "—"} / ${c.baths ?? "—"}`,
      ]),
      theme: "striped",
      headStyles: { font: fontName, fillColor: BRAND, textColor: [255, 255, 255], fontSize: 8.5, fontStyle: "bold" },
      styles: { font: fontName, fontSize: 8.5, cellPadding: 4, textColor: INK },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;

    const sourced = result.comps.filter((c) => c.source_url);
    if (sourced.length > 0) {
      section("Sources");
      doc.setFont(fontName, "normal");
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      for (const c of sourced) {
        if (y > pageH - 70) {
          doc.addPage();
          y = margin;
        }
        const lines = doc.splitTextToSize(`${c.address} — ${c.source_url}`, pageW - margin * 2);
        for (const line of lines) {
          doc.text(line, margin, y);
          y += 11;
        }
      }
      y += 10;
    }
  }

  if (result.market_notes) {
    section("Market notes");
    body(result.market_notes);
  }

  if (result.risks.length > 0) {
    section("Watch items");
    body(result.risks.map((r) => `• ${r}`).join("\n"));
  }

  // Footer on every page
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...RULE);
    doc.line(margin, pageH - 46, pageW - margin, pageH - 46);
    doc.setFont(fontName, "normal");
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text("Underwritten on BuildOS.", margin, pageH - 32);
    doc.text(`Page ${i} of ${pages}`, pageW - margin, pageH - 32, { align: "right" });
  }

  return doc.output("blob");
}

/** Ensure the "Foreman Deliverables" root folder exists for this deal. */
export async function ensureForemanFolder(dealId: string, ownerId: string): Promise<string> {
  const { data: existing, error } = await supabase
    .from("deal_documents")
    .select("id")
    .eq("deal_id", dealId)
    .eq("kind", "folder")
    .is("parent_id", null)
    .eq("name", FOREMAN_FOLDER_NAME)
    .maybeSingle();
  if (error) throw new Error(error.message);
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
  if (insErr) throw new Error(insErr.message);
  return created.id;
}

/** Build the PDF, drop it in Foreman Deliverables, return the stored file name. */
export async function deliverArvReport(opts: {
  dealId: string;
  address: string;
  program: Record<string, unknown>;
  result: ArvResult;
}): Promise<{ fileName: string }> {
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) throw new Error("You need to be signed in.");

  const blob = await buildArvReportPdf(opts);
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `ARV Report — ${opts.address || "Subject property"} — ${stamp}.pdf`;
  const safe = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${uid}/${opts.dealId}/foreman/${Date.now()}-${safe}`;

  const up = await supabase.storage.from(BUCKET).upload(path, blob, {
    upsert: false,
    contentType: "application/pdf",
  });
  if (up.error) throw up.error;

  const folderId = await ensureForemanFolder(opts.dealId, uid);
  const { error } = await supabase.from("deal_documents").insert({
    deal_id: opts.dealId,
    owner_id: uid,
    parent_id: folderId,
    kind: "file",
    name: fileName,
    storage_path: path,
    mime_type: "application/pdf",
    size_bytes: blob.size,
  } as never);
  if (error) throw new Error(error.message);

  return { fileName };
}
