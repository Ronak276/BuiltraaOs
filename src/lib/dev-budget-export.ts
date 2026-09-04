import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import logoAsset from "@/assets/buildos-logo.png.asset.json";
import type { Underwriting } from "@/lib/underwriting-model";

const BRAND_DEEP: [number, number, number] = [40, 48, 110];
const BRAND: [number, number, number] = [66, 82, 168];
const INK: [number, number, number] = [24, 26, 34];
const MUTED: [number, number, number] = [120, 124, 138];
const RULE: [number, number, number] = [225, 227, 235];

const money = (n: number | null | undefined) =>
  n == null || !Number.isFinite(Number(n))
    ? "—"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 0,
      }).format(Number(n));

const sf = (n: number) => (n > 0 ? `${Math.round(n).toLocaleString("en-US")} SF` : "—");

function slug(s: string) {
  return (s || "development-budget").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
}

async function loadLogo(): Promise<string | null> {
  for (const url of ["/buildos-logo.png", "/Media (1).jpg", logoAsset?.url].filter(Boolean)) {
    try {
      const r = await fetch(url as string);
      if (r.ok) {
        const blob = await r.blob();
        return await new Promise<string>((resolve) => {
          const fr = new FileReader();
          fr.onload = () => resolve(String(fr.result));
          fr.readAsDataURL(blob);
        });
      }
    } catch {
      /* continue */
    }
  }
  return null;
}

export async function exportDevelopmentBudgetPdf(
  uw: Underwriting,
  opts: { propertyLine: string; strategyLabel: string; estimateName?: string | null },
) {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 48;

  const logo = await loadLogo();
  if (logo) {
    try {
      doc.addImage(logo, "JPEG", margin, margin - 6, 130, 22);
    } catch {
      /* ignore */
    }
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(...INK);
    doc.text("BUILDOS", margin, margin + 10);
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...INK);
  doc.text("DEVELOPMENT BUDGET", pageW - margin, margin + 8, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text("UNDERWRITING MODEL", pageW - margin, margin + 20, { align: "right" });

  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.8);
  doc.line(margin, margin + 40, pageW - margin, margin + 40);

  let y = margin + 66;
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text((opts.propertyLine || "").toUpperCase(), margin, y);
  y += 16;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.setTextColor(...BRAND_DEEP);
  doc.text("Development Budget", margin, y);
  y += 22;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...MUTED);
  const subtitle = [
    `Strategy: ${opts.strategyLabel}`,
    `Buildable envelope: ${sf(uw.envelopeSf)}`,
    `Building: ${sf(uw.builtSf)}${opts.estimateName ? ` (per "${opts.estimateName}")` : ""}`,
    `Timeline: ${uw.months.toFixed(1)} months`,
  ].join("   ·   ");
  const subLines = doc.splitTextToSize(subtitle, pageW - margin * 2);
  doc.text(subLines, margin, y);
  y += subLines.length * 13 + 10;

  const status = (k: keyof typeof uw.sources) =>
    uw.sources[k] === "verified" ? "Verified" : uw.sources[k] === "override" ? "Entered" : "Pending";

  const rows: [string, string, string, string][] = [
    ["Acquisition", "Land cost (land only)", money(uw.land), status("land")],
    ["Acquisition", "Acquisition costs (closing)", money(uw.acqFee), status("acqFee")],
    [
      "Construction",
      `Hard cost${uw.hardFromEstimate ? " (from estimate)" : ` (${money(uw.hardPerSf)}/SF)`}`,
      money(uw.hard),
      status("hard"),
    ],
    ["Construction", "Soft cost", money(uw.soft), status("soft")],
    ["Construction", `Contingency (${uw.contingencyPct.toFixed(1)}%)`, money(uw.contingency), status("contingency")],
    ["Carry", `Holding cost (${uw.months.toFixed(1)} mo)`, money(uw.holding), status("holding")],
    [
      "Carry",
      `Financing — ${uw.financingLabel}, ${money(uw.loan)} loan @ ${uw.ratePct.toFixed(2)}% + ${uw.pointsPct.toFixed(1)} pts`,
      money(uw.financing),
      status("financing"),
    ],
    ["Disposition", `Sales cost (${uw.salesPct.toFixed(1)}% of ARV)`, money(uw.sales), status("sales")],
  ];

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [["Bucket", "Line item", "Amount", "Status"]],
    body: rows,
    foot: [["", "Total development cost", money(uw.totalCost), ""]],
    theme: "grid",
    styles: { font: "helvetica", fontSize: 9, cellPadding: 6, textColor: INK, lineColor: RULE },
    headStyles: { fillColor: BRAND, textColor: [255, 255, 255], fontStyle: "bold" },
    footStyles: { fillColor: [244, 245, 250], textColor: INK, fontStyle: "bold" },
    columnStyles: { 2: { halign: "right" }, 3: { halign: "center", cellWidth: 58 } },
  });

  y = ((doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable?.finalY ?? y) + 14;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  const verifyNote = uw.settlementVerified
    ? "Verified lines are backed by an uploaded document (final closing statement, loan agreement, tax, utility or insurance bill). Pending lines are still modeled assumptions."
    : "No final closing statement on file — every line in this budget is a modeled assumption pending verification against real documents.";

  const vLines = doc.splitTextToSize(verifyNote, pageW - margin * 2);
  doc.text(vLines, margin, y);
  y += vLines.length * 11 + 16;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [["Returns", "Value"]],
    body: [
      ["ARV / finished value", money(uw.arv)],
      ["Total development cost", money(uw.totalCost)],
      ["Projected profit", money(uw.profit)],
      ["Return on cost", `${uw.roi.toFixed(1)}%`],
      ["Margin on ARV", `${uw.margin.toFixed(1)}%`],
      ["Hard cost / SF", uw.builtSf > 0 ? `${money(uw.hardPerSfActual)}/SF` : "—"],
      ["All-in cost / SF", uw.builtSf > 0 ? `${money(uw.allInPerSf)}/SF` : "—"],
    ],
    theme: "grid",
    styles: { font: "helvetica", fontSize: 9, cellPadding: 6, textColor: INK, lineColor: RULE },
    headStyles: { fillColor: BRAND_DEEP, textColor: [255, 255, 255], fontStyle: "bold" },
    columnStyles: { 1: { halign: "right" } },
  });
  y = ((doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable?.finalY ?? y) + 22;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  const notes = doc.splitTextToSize(
    `Assumptions: holding reflects ${uw.propertyTaxPct.toFixed(2)}% annual property tax on land plus ${money(
      uw.insuranceMonthly + uw.utilitiesMonthly,
    )}/mo insurance and utilities. Financing assumes a ${uw.ltcPct.toFixed(0)}% loan-to-cost facility drawn to an average of ${uw.avgOutstandingPct.toFixed(
      0,
    )}% over the build. Any figure edited on the underwriting calculator overrides the modeled value shown here.`,
    pageW - margin * 2,
  );
  doc.text(notes, margin, y);

  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.setDrawColor(...RULE);
    doc.setLineWidth(0.6);
    doc.line(margin, pageH - 52, pageW - margin, pageH - 52);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(`Generated ${new Date().toLocaleString()}`, margin, pageH - 36);
    doc.text("Underwritten on BuildOS.", pageW / 2, pageH - 36, { align: "center" });
    doc.text(`Page ${p} of ${total}`, pageW - margin, pageH - 36, { align: "right" });
  }

  const blob = doc.output("blob");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `buildos-development-budget-${slug(opts.propertyLine)}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
