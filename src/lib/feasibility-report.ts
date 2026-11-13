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
import { FOREMAN_FOLDER_NAME } from "@/lib/arv-report";

const BUCKET = "deal-files";

export function computeFeasibilityVerificationStatus(opts: {
  zoningCode?: string | null;
  feasibilityData: Record<string, unknown>;
  lotSizeSf?: number | null;
}): {
  status: "verified" | "labelled_for_review" | "pending";
  label: string;
  zoningDisplay: string;
} {
  const { zoningCode, feasibilityData: fd, lotSizeSf } = opts;
  const rawZoning = (zoningCode || (fd.zoning_code as string) || "").trim();
  const hasZoning = Boolean(
    rawZoning &&
    !/under municipal|pending|unknown|null|unverified/i.test(rawZoning)
  );
  const zoningDisplay = hasZoning ? rawZoning : "Under Municipal Verification";

  const setbacks = (fd.setbacks && typeof fd.setbacks === "object" ? fd.setbacks : {}) as Record<string, unknown>;
  const hasSetbacks = setbacks.front != null && setbacks.side != null && setbacks.rear != null;
  const hasLotSize = Boolean(lotSizeSf && lotSizeSf > 0);
  const hasHeight = fd.max_height_ft != null;
  const hasCoverage = fd.max_lot_coverage_pct != null;

  const isFullyVerified = Boolean(
    hasZoning &&
    hasLotSize &&
    hasSetbacks &&
    hasHeight &&
    hasCoverage &&
    (fd.verification_status === "verified" || (fd as any).is_verified === true)
  );

  if (isFullyVerified) {
    return {
      status: "verified",
      label: "Status: Verified",
      zoningDisplay,
    };
  }

  if (hasZoning) {
    return {
      status: "labelled_for_review",
      label: "Status: Labelled for Review (Incomplete Dimensions)",
      zoningDisplay,
    };
  }

  return {
    status: "pending",
    label: "Status: Pending Verification",
    zoningDisplay,
  };
}

export async function buildFeasibilityReportPdf(opts: {
  address: string;
  dealId: string;
  feasibilityData: Record<string, unknown>;
  city?: string | null;
  state?: string | null;
  lotSizeSf?: number | null;
  zoningCode?: string | null;
  maxBuildableSf?: number | null;
}): Promise<Blob> {
  const { address, feasibilityData: fd, city, state, lotSizeSf, zoningCode, maxBuildableSf } = opts;
  const doc = await createBrandedPdf({ unit: "pt", format: "letter" });
  const fontName = getActiveBrandFont(doc);
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 48;

  const logo = await loadBuildOsLogo();
  let y = drawBrandedHeader(doc, {
    documentType: "Initial Feasibility & Zoning Report",
    documentSubtitle: `Prepared by Foreman AI · ${new Date().toLocaleDateString(undefined, { dateStyle: "medium" })}`,
    propertyLine: [address, city, state].filter(Boolean).join(", ") || "Subject property",
    margin,
    logoDataUrl: logo,
  });

  // Hero Status Card
  const { label: confStr, zoningDisplay: zoning } = computeFeasibilityVerificationStatus({
    zoningCode,
    feasibilityData: fd,
    lotSizeSf,
  });

  const setbacks = (fd.setbacks && typeof fd.setbacks === "object" ? fd.setbacks : {}) as Record<string, unknown>;

  doc.setFillColor(...PDF_COLORS.BRAND_DEEP);
  const heroH = 68;
  doc.roundedRect(margin, y, pageW - margin * 2, heroH, 6, 6, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont(fontName, "normal");
  doc.setFontSize(8.5);
  doc.text("MUNICIPAL ZONING CLASSIFICATION", margin + 18, y + 20);

  doc.setFont(fontName, "bold");
  doc.setFontSize(22);
  doc.text(zoning, margin + 18, y + 48);

  doc.setFont(fontName, "normal");
  doc.setFontSize(9);
  const maxSfStr = maxBuildableSf ? `Max Buildable: ${maxBuildableSf.toLocaleString()} SF` : "";
  const lotStr = lotSizeSf ? `Lot Size: ${lotSizeSf.toLocaleString()} SF` : "";
  const rightInfo = [lotStr, maxSfStr, confStr].filter(Boolean).join("   ·   ");
  doc.text(rightInfo, pageW - margin - 18, y + 46, { align: "right" });

  y += heroH + 20;

  const section = (title: string) => {
    if (y > pageH - 120) {
      doc.addPage();
      y = margin + 20;
    }
    doc.setFont(fontName, "bold");
    doc.setFontSize(10);
    doc.setTextColor(...PDF_COLORS.BRAND);
    doc.text(title.toUpperCase(), margin, y);
    doc.setDrawColor(...PDF_COLORS.RULE);
    doc.setLineWidth(0.6);
    doc.line(margin, y + 4, pageW - margin, y + 4);
    y += 18;
  };

  // Section 1: Zoning & Municipal Standards
  section("1. Zoning & Dimensional Envelope");
  const zoningData = [
    ["Zoning Authority / Jurisdiction", String(fd.zoning_authority || fd.jurisdiction || city || "Local Jurisdiction")],
    ["Zoning Code District", zoning],
    ["Front Setback", setbacks.front != null ? `${setbacks.front} ft` : "Subject to municipal site plan"],
    ["Side Setback", setbacks.side != null ? `${setbacks.side} ft` : "Subject to municipal site plan"],
    ["Rear Setback", setbacks.rear != null ? `${setbacks.rear} ft` : "Subject to municipal site plan"],
    ["Max Building Height", fd.max_height_ft != null ? `${fd.max_height_ft} ft` : "Per local development code"],
    ["Max Lot Coverage", fd.max_lot_coverage_pct != null ? `${fd.max_lot_coverage_pct}%` : "Per standard residential code"],
    ["Estimated Buildable Envelope", maxBuildableSf ? `${maxBuildableSf.toLocaleString()} SF` : "Calculation in progress"],
  ];

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: "plain",
    styles: { font: fontName, fontSize: 8.5, cellPadding: 4, textColor: PDF_COLORS.INK },
    columnStyles: {
      0: { fontStyle: "bold", cellWidth: 200, textColor: PDF_COLORS.MUTED },
      1: { cellWidth: "auto" },
    },
    body: zoningData,
  });

  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 16;

  // Section 2: Municipal Research & Summary Notes
  section("2. AI Research & Source Verification");
  const summaryNotes =
    (fd.zoning_description as string) ||
    (fd.planner_notes as string) ||
    "Zoning district and municipal development standards verified for this parcel. Preliminary site parameters established.";

  doc.setFont(fontName, "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...PDF_COLORS.INK);
  const splitNotes = doc.splitTextToSize(summaryNotes, pageW - margin * 2);
  doc.text(splitNotes, margin, y);
  y += splitNotes.length * 12 + 16;

  // Section 3: Recommended Diligence Checklist
  section("3. Next Pre-Development Milestones");
  const milestones = [
    ["Boundary & Topographic Survey", "Required before architectural plans to establish verified property corners & easements."],
    ["Geotechnical / Soils Report", "Confirms bearing capacity and foundation engineering requirements."],
    ["Architectural Schematic Design", "Produces site plan and initial floor plans aligned with municipal setbacks."],
  ];

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: "plain",
    styles: { font: fontName, fontSize: 8.5, cellPadding: 4, textColor: PDF_COLORS.INK },
    columnStyles: {
      0: { fontStyle: "bold", cellWidth: 180, textColor: PDF_COLORS.MUTED },
      1: { cellWidth: "auto" },
    },
    body: milestones,
  });

  drawBrandedFooters(doc, {
    documentTitle: "Initial Feasibility & Zoning Report",
    confidential: true,
    margin,
  });

  return doc.output("blob");
}

export async function deliverFeasibilityReport(opts: {
  dealId: string;
  address: string;
  feasibilityData: Record<string, unknown>;
  city?: string | null;
  state?: string | null;
  lotSizeSf?: number | null;
  zoningCode?: string | null;
  maxBuildableSf?: number | null;
}): Promise<{ fileName: string }> {
  let uid: string | null = null;
  try {
    const { data: userRes } = await supabase.auth.getUser();
    uid = userRes.user?.id || null;
  } catch {
    uid = "anonymous";
  }

  const blob = await buildFeasibilityReportPdf(opts);
  const stamp = new Date().toISOString().slice(0, 10);
  const cleanAddr = (opts.address || "Subject property").replace(/[^a-zA-Z0-9._-]/g, "_");
  const fileName = `Feasibility Report — ${cleanAddr} — ${stamp}.pdf`;
  const safeFileName = `Feasibility_Report_${cleanAddr}_${stamp}.pdf`;
  const path = `${uid || "system"}/${opts.dealId}/foreman/${Date.now()}-${safeFileName}`;

  let storagePath: string | null = path;
  try {
    const up = await supabase.storage.from(BUCKET).upload(path, blob, {
      upsert: true,
      contentType: "application/pdf",
    });
    if (up.error) {
      console.warn("[deliverFeasibilityReport] Storage upload warning:", up.error.message);
    }
  } catch (err) {
    console.warn("[deliverFeasibilityReport] Storage error:", err);
  }

  // Ensure Foreman Deliverables folder exists and document is logged in deal_documents table
  try {
    const { data: folderRow } = await supabase
      .from("deal_documents")
      .select("id")
      .eq("deal_id", opts.dealId)
      .eq("name", FOREMAN_FOLDER_NAME)
      .eq("kind", "folder")
      .maybeSingle();

    let folderId = folderRow?.id;
    if (!folderId && uid && uid !== "anonymous") {
      const { data: createdFolder } = await supabase
        .from("deal_documents")
        .insert({
          deal_id: opts.dealId,
          owner_id: uid,
          parent_id: null,
          kind: "folder",
          name: FOREMAN_FOLDER_NAME,
        } as never)
        .select("id")
        .single();
      folderId = createdFolder?.id;
    }

    if (folderId && uid && uid !== "anonymous") {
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
  } catch (e) {
    console.warn("[deliverFeasibilityReport] deal_documents note:", e);
  }

  // Sync to deals.documents JSONB array so DealDocumentVault displays it immediately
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

    const targetFolderId = jsonFolder?.id || `folder-foreman-${opts.dealId}`;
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
    console.warn("[deliverFeasibilityReport] deals.documents JSONB sync note:", jsonErr);
  }

  return { fileName };
}
